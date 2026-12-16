import { test } from 'vitest';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { draftInput, liveTag } from '#tools/live-draft';

const tag = 'live-v1.2.3';
const sha = '1b'.repeat(20);
const body = 'The release notes and exact package digest';
const draft = { tagName: tag, targetCommitish: sha, body, isDraft: true, isPrerelease: false, assets: [] };
const bytes = Buffer.from('standalone assembly fixture');

test('Live publication uses its own release tag namespace', () => {
  assert.equal(liveTag('1.0.0'), 'live-v1.0.0');
  assert.throws(() => liveTag('v1.0.0'), /match/);
});

test('only an empty unpublished draft at the verified commit can receive a new package', () => {
  for (const other of [
    { ...draft, isDraft: false },
    { ...draft, isPrerelease: true },
    { ...draft, tagName: 'v1.2.3' },
    { ...draft, targetCommitish: 'main' },
    { ...draft, body: 'A different package' },
    { ...draft, assets: [{ name: 'old.zip' }] },
    {},
    null,
  ]) {
    assert.throws(() => draftInput(other, tag, sha, body, bytes), /draft/);
  }
});

test('GitHub receives just the verified assembly and never a truncated dispatch', () => {
  const event = draftInput(draft, tag, sha, body, bytes);
  assert.deepEqual(Object.keys(event), ['assembly']);
  assert.deepEqual(gunzipSync(Buffer.from(event.assembly, 'base64')), bytes);
  assert.throws(() => draftInput(draft, tag, sha, body, randomBytes(52_000)), /limit/);
});
