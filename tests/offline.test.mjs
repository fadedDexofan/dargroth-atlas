import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('all resources in the offline install exist inside the project', async () => {
  const scope = 'https://example.org/dargroth-atlas/';
  const root = new URL('../docs/', import.meta.url);
  const handlers = new Map();
  let installed;
  const cache = {
    addAll(requests) {
      installed = requests.map((r) => r.url);
    },
  };
  runInNewContext(readFileSync(new URL('sw.js', root), 'utf8'), {
    URL,
    Request,
    caches: { open: () => cache },
    self: {
      registration: { scope },
      addEventListener: (type, handler) => handlers.set(type, handler),
      skipWaiting() {},
    },
  });
  await handlers.get('install')({ waitUntil: (promise) => promise });
  assert.ok(installed.includes(scope + 'src/core.js'));
  for (const url of installed) {
    assert.ok(url.startsWith(scope), url);
    const file = new URL(url.slice(scope.length) || 'index.html', root);
    assert.ok(statSync(file, { throwIfNoEntry: false })?.isFile(), url);
  }
});
