import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

function objects(value: unknown): Record<string, unknown>[] {
  assert.ok(
    Array.isArray(value) && value.every((row: unknown) => row && typeof row === 'object' && !Array.isArray(row)),
  );
  return value;
}

const metadata: unknown = JSON.parse(
  execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], { encoding: 'utf8' }),
);
assert.ok(metadata && typeof metadata === 'object' && 'packages' in metadata && 'workspace_members' in metadata);
assert.ok('resolve' in metadata && metadata.resolve && typeof metadata.resolve === 'object');
assert.ok('nodes' in metadata.resolve);
const packages = objects(metadata.packages);
const nodes = objects(metadata.resolve.nodes);
const members = metadata.workspace_members;
assert.ok(Array.isArray(members) && members.every((id: unknown) => typeof id === 'string'));
const expected = new Map([
  ['atlas-render', ['num-traits']],
  ['atlas-wasm', ['atlas-render']],
]);
const workspace = members.map((id) => {
  const pkg = packages.find((item) => item.id === id);
  assert.ok(pkg && typeof pkg.name === 'string');
  return { id, name: pkg.name, publish: pkg.publish, rust_version: pkg.rust_version };
});
assert.deepEqual(workspace.map((pkg) => pkg.name).sort(), [...expected.keys()]);
const version = execFileSync('rustc', ['--version'], { encoding: 'utf8' }).split(' ')[1];
assert.ok(version);
for (const pkg of workspace) {
  const node = nodes.find((item) => item.id === pkg.id);
  assert.ok(node);
  const direct = objects(node.deps)
    .filter((dep) => objects(dep.dep_kinds).some(({ kind }) => kind !== 'dev'))
    .map((dep) => {
      const other = packages.find((item) => item.id === dep.pkg);
      assert.ok(other && typeof other.name === 'string');
      return other.name;
    });
  assert.deepEqual(direct.sort(), expected.get(pkg.name), pkg.name);
  assert.deepEqual(pkg.publish, []);
  assert.equal(pkg.rust_version, version);
}
