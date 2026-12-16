import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';

export function liveTag(version: string) {
  assert.match(version, /^\d+\.\d+\.\d+$/u);
  return 'live-v' + version;
}

// An interrupted upload can leave an empty draft. Never replace an asset or
// send a build for a different commit, version or checksum to that draft.
export function draftInput(remote: unknown, tag: string, head: string, notes: string, dll: Buffer) {
  assert.deepEqual(
    remote,
    { tagName: tag, targetCommitish: head, isDraft: true, isPrerelease: false, body: notes, assets: [] },
    'Expected an empty Live draft for the same commit and package. Inspect the release before retrying.',
  );
  const input = { assembly: gzipSync(dll).toString('base64') };
  assert.ok(JSON.stringify(input).length <= 65_535, 'GitHub Actions input limit exceeded. Use the direct upload.');
  return input;
}
