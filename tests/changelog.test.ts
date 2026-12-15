import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test, vi } from 'vitest';
import { initChangelog } from '#atlas/changelog';

const scope = new URL('../web/', import.meta.url);
const key = 'dargroth:' + scope.pathname + ':seenVersion';

function site(version = '1.2.3') {
  const storage = new Map<string, string>();
  const location = new URL('https://example.org/atlas/');
  const showModal = vi.fn();
  const notes = { scrollTop: 80 };
  const dialog = { showModal, querySelector: () => notes } as unknown as HTMLDialogElement;
  class VersionButton {
    onclick?: () => void;
    querySelector() {
      return { textContent: version };
    }
    cloneNode() {
      return new VersionButton();
    }
    removeAttribute() {}
  }
  const button = new VersionButton();
  const busy = vi.fn(() => false);
  const names: string[] = [];
  vi.stubGlobal('HTMLButtonElement', VersionButton);
  vi.stubGlobal('document', { getElementById: () => null, querySelector: busy });
  vi.stubGlobal('location', location);
  vi.stubGlobal('caches', { keys: async () => names });
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  });
  return {
    button,
    location,
    busy,
    storage,
    showModal,
    notes,
    names,
    load: (standalone = true) => initChangelog(button as unknown as HTMLButtonElement, dialog, standalone),
  };
}

afterEach(() => vi.unstubAllGlobals());

test('a first visit stays on the map, updates open once across languages and the button always works', () => {
  const app = site();
  app.names.push('dargroth:https://example.org/another-map/:49', 'dargroth:' + scope.href + ':50');
  app.load();
  assert.equal(app.storage.get(key), '1.2.3');
  assert.equal(app.showModal.mock.calls.length, 0);
  app.storage.set(key, '1.2.2');
  app.load();
  app.location.search = '?lang=ru';
  app.load();
  assert.equal(app.storage.get(key), '1.2.3');
  assert.equal(app.showModal.mock.calls.length, 1);
  assert.equal(app.notes.scrollTop, 0);
  app.button.onclick?.();
  assert.equal(app.showModal.mock.calls.length, 2);
});

test('a saved version triggers one update even when the cache has been replaced', () => {
  const app = site();
  app.storage.set(key, '1.2.2');
  app.names.push('dargroth:' + scope.href + ':64');
  app.load();
  app.load();
  assert.equal(app.showModal.mock.calls.length, 1);
  assert.equal(app.storage.get(key), '1.2.3');
});

test('leftover cached files do not trigger a first-visit dialog', () => {
  const app = site();
  app.names.push('dargroth:' + scope.href + ':49');
  app.load();
  assert.equal(app.showModal.mock.calls.length, 0);
  assert.equal(app.storage.get(key), '1.2.3');
  app.button.onclick?.();
  assert.equal(app.showModal.mock.calls.length, 1);
});

test('a shared plan, Live and an existing dialog leave the update for the next visit', () => {
  const app = site();
  app.storage.set(key, '1.2.2');
  app.location.hash = '#plan=abc';
  app.load();
  app.location.hash = '';
  app.load(false);
  app.location.search = '?live=1';
  app.load();
  app.location.search = '';
  app.busy.mockReturnValueOnce(true);
  app.load();
  assert.equal(app.showModal.mock.calls.length, 0);
  assert.equal(app.storage.get(key), '1.2.2');
  app.load();
  assert.equal(app.showModal.mock.calls.length, 1);
});

test('a blocked cache lookup leaves the map open and records the first visit', () => {
  const app = site();
  vi.stubGlobal('caches', {
    keys: async () => {
      throw new DOMException('Blocked', 'SecurityError');
    },
  });
  app.load();
  assert.equal(app.showModal.mock.calls.length, 0);
  assert.equal(app.storage.get(key), '1.2.3');
  app.button.onclick?.();
  assert.equal(app.showModal.mock.calls.length, 1);
});

test('an unversioned button opens notes manually without changing the stored version', () => {
  const app = site('');
  app.storage.set(key, '1.2.2');
  app.load();
  assert.equal(app.showModal.mock.calls.length, 0);
  app.button.onclick?.();
  assert.equal(app.showModal.mock.calls.length, 1);
  assert.equal(app.storage.get(key), '1.2.2');
});

test('manual reading still works if browser storage is blocked', () => {
  const app = site();
  vi.stubGlobal('localStorage', {
    getItem() {
      throw Error('blocked');
    },
  });
  app.load();
  assert.equal(app.showModal.mock.calls.length, 0);
  app.button.onclick?.();
  assert.equal(app.showModal.mock.calls.length, 1);
});

test('the newest entry matches the shipped version and every note has a Russian translation', () => {
  const html = readFileSync('web/index.html', 'utf8');
  const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
  const ru: unknown = JSON.parse(readFileSync('web/data/v0.4/ru.json', 'utf8'));
  assert.ok(pkg && typeof pkg === 'object' && 'version' in pkg);
  assert.ok(ru && typeof ru === 'object');
  const dialog = html.match(/<dialog id="changelog"[^>]*>([\s\S]*?)<\/dialog>/)?.[1];
  assert.ok(dialog);
  assert.equal(dialog.match(/<h3>Atlas ([^<]+)<\/h3>/)?.[1], pkg.version);
  assert.equal(html.match(/class="atlasVersion">([^<]+)/)?.[1], pkg.version);
  const entries = [...dialog.matchAll(/<article>([\s\S]*?)<\/article>/g)];
  assert.ok(entries.length > 0);
  for (const [, release] of entries) {
    assert.ok(release);
    assert.match(release, /<time datetime="\d{4}-\d{2}-\d{2}">/);
    assert.match(release, /<li>/);
    for (const [, text] of release.matchAll(/<(?:li|time)[^>]*>([^<]+)</g)) {
      assert.ok(text);
      const label = text.trim().replace(/\s+/g, ' ');
      assert.ok(Object.hasOwn(ru, label), label);
    }
  }
});
