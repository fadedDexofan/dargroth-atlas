import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'vitest';

// Ask Node's module parser for static imports and re-exports without executing
// browser code.
test('browser modules have no circular initialization dependencies', () => {
  const graph: unknown = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--experimental-vm-modules',
        '--input-type=module',
        '-e',
        `import { readdirSync, readFileSync } from 'node:fs';
         import { SourceTextModule } from 'node:vm';
         const files = readdirSync('.').filter(name => name.endsWith('.js'));
         const graph = files.map(name => {
           const source = new SourceTextModule(readFileSync(name, 'utf8'));
           return ['./' + name, source.dependencySpecifiers];
         });
         process.stdout.write(JSON.stringify(graph));`,
      ],
      { cwd: new URL('../web/src/', import.meta.url), encoding: 'utf8', stdio: 'pipe' },
    ),
  );
  assert.ok(Array.isArray(graph));
  const imports = new Map<string, string[]>();
  for (const entry of graph as unknown[]) {
    assert.ok(Array.isArray(entry) && typeof entry[0] === 'string');
    assert.ok(Array.isArray(entry[1]) && entry[1].every((dep: unknown) => typeof dep === 'string'));
    imports.set(entry[0], entry[1]);
  }
  assert.ok(imports.has('./main.js'));
  const complete = new Set<string>();

  function visit(name: string, path: string[]) {
    if (complete.has(name)) return;
    assert.ok(!path.includes(name), [...path, name].join(' → '));
    const deps = imports.get(name);
    assert.ok(deps, 'Missing dependency ' + name);
    for (const next of deps) {
      if (next.startsWith('./')) visit(next, [...path, name]);
    }

    complete.add(name);
  }

  for (const name of imports.keys()) visit(name, []);
});

test('the TypeScript projects cover each browser source and the service worker', () => {
  const report: unknown = JSON.parse(execFileSync(process.execPath, ['tools/web-inventory.mjs'], { encoding: 'utf8' }));
  assert.ok(report && typeof report === 'object' && 'count' in report && 'types' in report);
  const { count, types } = report;
  assert.ok(typeof count === 'number' && count > 0);
  assert.ok(
    types && typeof types === 'object' && 'outsideProject' in types && 'listed' in types && 'serviceWorker' in types,
  );
  assert.deepEqual(types.outsideProject, []);
  assert.equal(types.listed, count);
  assert.equal(types.serviceWorker, true);
});
