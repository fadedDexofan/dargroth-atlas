import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { checkedFiles } from './checked-files.ts';

const tracked = execFileSync('git', ['ls-files', '-z', '--', '*.js', '*.mjs', '*.cjs', '*.ts', '*.mts', '*.cts'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);
assert.deepEqual(
  tracked.filter((name) => /\.[cm]?js$/.test(name)),
  ['web/src/three.js'],
  'Keep first-party code in TypeScript',
);
const sources = new Set(tracked.filter((name) => /\.[cm]?ts$/.test(name)).map((name) => resolve(name)));
for (const project of ['tsconfig.json', 'tools/tsconfig.json', 'worker/tsconfig.json']) {
  for (const file of checkedFiles(project)) sources.delete(file);
}

assert.deepEqual([...sources], [], 'Include each source in a strict TypeScript project');
console.log('Strict TypeScript covers all', tracked.length - 1, 'tracked sources and declarations');
