import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, vi } from 'vitest';

// Run both production endpoints of the channel. Only the browser windows,
// translations and the slow HTTP listener are substitutes.
test(
  'Live releases pending requests on replacement, timeout and shutdown without mixing responses',
  { timeout: 5000 },
  async (t) => {
    const local = new URL('http://127.0.0.1:19747/connect.html');
    const site = new URL('https://fadeddexofan.github.io/dargroth-atlas/?live=1&lang=en');
    const remote = new URL('src/bridge.js', site);
    const connect = import.meta.resolve('#atlas/connect');
    const bridge = import.meta.resolve('#atlas/bridge');
    const language = import.meta.resolve('#tests/fixtures/language');
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL === connect && specifier === './bridge.js')
          return { shortCircuit: true, url: bridge + '?launcher' };
        if (context.parentURL === connect && specifier === './language.js')
          return { shortCircuit: true, url: language };
        return next(specifier, context);
      },
    });
    class Page extends EventTarget {
      readonly top = this;
    }
    const prompt = new Page();
    const map = Object.assign(new Page(), { opener: prompt });
    const launcher = Object.assign(prompt, {
      open: () => map,
      postMessage(data: unknown, origin: string, ports: MessagePort[]) {
        assert.equal(origin, local.origin);
        prompt.dispatchEvent(Object.assign(new Event('message'), { data, origin: site.origin, ports, source: map }));
      },
    });

    type Control = EventTarget & { onclick?: () => void };
    const controls = new Map<string, Control>();
    function click(key: string) {
      const button = controls.get(key);
      assert.ok(button?.onclick, key);
      button.onclick();
    }
    t.onTestFinished(async () => {
      map.dispatchEvent(new Event('pagehide'));
      prompt.dispatchEvent(new Event('pagehide'));
      // Flush close messages before restoring the browser globals, even on failure.
      await new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
      hooks.deregister();
      vi.unstubAllGlobals();
    });
    vi.stubGlobal('window', prompt);
    vi.stubGlobal('location', local);
    vi.stubGlobal('document', {
      getElementById(key: string) {
        if (!controls.has(key)) controls.set(key, Object.assign(new EventTarget(), { after: vi.fn() }));
        return controls.get(key);
      },
    });
    await import('#atlas/connect');
    click('launchWeb');
    vi.stubGlobal('window', map);
    vi.stubGlobal('location', site);
    // Resolve the map root in its browser context. Keep the module's file URL
    // for V8 and leave the launcher and every other URL untouched.
    const nativeURL = URL;
    vi.stubGlobal(
      'URL',
      class extends URL {
        constructor(input: string | URL, base?: string | URL) {
          super(input, base === bridge ? remote : base);
        }
      },
    );
    const { readLive, webLive, handshake, mapRoot } = await import('#atlas/bridge');
    vi.stubGlobal('URL', nativeURL);
    assert.ok(webLive);
    assert.equal(mapRoot, new URL('.', site).href);

    type Pending = {
      path: Parameters<typeof fetch>[0];
      signal: AbortSignal;
      finish: (data: unknown, status?: number) => void;
    };
    let announce: ((pending: Pending) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => {
      const signal = options?.signal;
      assert.ok(signal);
      return new Promise<Response>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        assert.ok(announce);
        announce({ path, signal, finish: (data, status = 200) => resolve(Response.json(data, { status })) });
      });
    });

    function nextFetch() {
      return new Promise<Pending>((resolve) => {
        announce = resolve;
      });
    }

    async function request(kind: Parameters<typeof readLive>[0], mask = 0, query = '') {
      const next = nextFetch();
      const controller = new AbortController();
      const reply = readLive(kind, mask, controller.signal);
      const http = await next;
      assert.equal(http.path, './' + kind + query);

      return { controller, reply, ...http };
    }

    // Reloading the selected tab creates a new channel. Even when both
    // documents start at request 1, only the current one may keep reading.
    const previous = new MessageChannel();
    t.onTestFinished(() => previous.port1.close());
    const closed = new Promise<unknown>((resolve) => {
      previous.port1.onmessage = ({ data }: MessageEvent<unknown>) => resolve(data);
    });
    launcher.postMessage(handshake, local.origin, [previous.port2]);
    const started = nextFetch();
    previous.port1.postMessage({ id: 1, kind: 'loot' });
    const abandoned = await started;
    assert.equal(abandoned.signal.aborted, false);
    const fresh = await request('state', 5, '?loot=1&creatures=1');
    assert.equal(abandoned.signal.aborted, true);
    assert.deepEqual(await closed, { closed: true });
    fresh.finish({ tier: 2 });
    assert.deepEqual(await fresh.reply, { tier: 2 });

    // A listener error must not disclose its body or end the consent.
    const unavailable = await request('loot');
    unavailable.finish({ reason: 'private detail' }, 503);
    await assert.rejects(unavailable.reply, { message: 'Live unavailable' });

    for (const kind of ['state', 'loot'] as const) {
      const slow = await request(kind);
      const other = await request(kind === 'state' ? 'loot' : 'state');
      const rejected = assert.rejects(slow.reply, /Live unavailable/);
      setTimeout(() => slow.controller.abort(), 1);
      await rejected;
      // MessagePort is FIFO. A subsequent fetch proves the cancellation
      // message, if sent, has already reached the local tab.
      const retry = await request(kind);
      assert.equal(other.signal.aborted, false);
      retry.finish(3);
      other.finish(2);
      assert.deepEqual(await Promise.all([other.reply, retry.reply]), [2, 3]);
      assert.equal(slow.signal.aborted, true, kind + ' remained in flight');
    }

    const pending = await request('state');
    const released = new Promise((resolve) => pending.signal.addEventListener('abort', resolve));
    map.dispatchEvent(new Event('pagehide'));
    await assert.rejects(pending.reply, /Live unavailable/);
    await released;

    // A restored page gets a new port. Disconnect from the mod while both
    // requests are pending, then reject further polling without reconnecting.
    const state = await request('state');
    const loot = await request('loot');
    click('stopWeb');
    await Promise.all([state, loot].map(({ reply }) => assert.rejects(reply, /Live unavailable/)));
    assert.ok(state.signal.aborted && loot.signal.aborted);
    await assert.rejects(readLive('state', 0, new AbortController().signal), /Disconnected/);
  },
);
