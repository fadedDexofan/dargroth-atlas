import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const {
  packages,
  workspace_members: members,
  resolve,
} = JSON.parse(
  execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], { encoding: 'utf8' }),
);
const expected = new Map([
  ['atlas-render', ['num-traits']],
  ['atlas-wasm', ['atlas-render']],
]);
const workspace = packages.filter((pkg) => members.includes(pkg.id));
assert.deepEqual(workspace.map((pkg) => pkg.name).sort(), [...expected.keys()]);
for (const pkg of workspace) {
  const node = resolve.nodes.find((item) => item.id === pkg.id);
  const direct = node.deps
    .filter((dep) => dep.dep_kinds.some(({ kind }) => kind !== 'dev'))
    .map((dep) => packages.find((other) => other.id === dep.pkg).name);
  assert.deepEqual(direct.sort(), expected.get(pkg.name), pkg.name);
  assert.deepEqual(pkg.publish, []);
  assert.equal(
    pkg.rust_version,
    execFileSync('rustc', ['--version'], { encoding: 'utf8' }).split(' ')[1],
  );
}
