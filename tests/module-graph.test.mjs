import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

// Ask Node's module parser for static imports and re-exports without executing
// browser code. The site tests also run without npm dependencies.
test('browser modules have no circular initialization dependencies', () => {
  const graph = JSON.parse(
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
  const imports = new Map(graph);
  assert.ok(imports.has('./main.js'));
  const complete = new Set();

  function visit(name, path) {
    if (complete.has(name)) return;
    assert.ok(!path.includes(name), [...path, name].join(' → '));
    for (const next of imports.get(name)) {
      if (next.startsWith('./')) visit(next, [...path, name]);
    }

    complete.add(name);
  }

  for (const name of imports.keys()) visit(name, []);
});
