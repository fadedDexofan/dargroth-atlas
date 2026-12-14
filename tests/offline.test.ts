import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'vitest';
import { runInNewContext } from 'node:vm';

test('all resources in the offline install exist inside the project', async () => {
  const scope = 'https://example.org/dargroth-atlas/';
  const root = new URL('../web/', import.meta.url);
  type InstallHandler = (event: { waitUntil(promise: Promise<unknown>): void }) => void;
  const handlers = new Map<string, InstallHandler>();
  let installed: string[] = [];
  const cache = {
    addAll(requests: Request[]) {
      installed = requests.map((r) => r.url);
    },
  };
  runInNewContext(readFileSync(new URL('sw.js', root), 'utf8'), {
    URL,
    Request,
    caches: { open: () => cache },
    self: {
      registration: { scope },
      addEventListener: (type: string, handler: InstallHandler) => handlers.set(type, handler),
      skipWaiting() {},
    },
  });
  const install = handlers.get('install');
  assert.ok(install);
  const pending: Promise<unknown>[] = [];
  install({
    waitUntil: (promise) => {
      pending.push(promise);
    },
  });
  assert.ok(pending.length);
  await Promise.all(pending);
  assert.ok(installed.includes(scope + 'src/core.js'));
  for (const url of installed) {
    assert.ok(url.startsWith(scope), url);
    const file = new URL(url.slice(scope.length) || 'index.html', root);
    assert.ok(statSync(file, { throwIfNoEntry: false })?.isFile(), url);
  }
});
