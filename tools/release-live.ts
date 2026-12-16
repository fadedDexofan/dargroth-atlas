// Prepare a standalone mod from a clean main checkout. Never glob dist/ or upload a map.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { draftInput } from '#tools/live-draft';

const { values } = parseArgs({
  options: { managed: { type: 'string' }, draft: { type: 'boolean' }, github: { type: 'boolean' } },
});
assert.ok(values.managed, 'Specify --managed with the path to the game Managed folder.');
assert.ok(!values.github || values.draft, '--github requires --draft.');
const repo = 'fadedDexofan/dargroth-atlas';
const output = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { stdio: 'inherit' });
const read = (path: string) => readFileSync(path, 'utf8');
const project = read('companion/Dargroth.Live.csproj');
const version = project.match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
const game = read('web/index.html').match(/class="gameVersion">([\d.]+)</)?.[1];
assert.ok(version && game);
const tag = 'v' + version;
const head = output('git', 'rev-parse', 'HEAD');
const clean = () => assert.equal(output('git', 'status', '--porcelain'), '', 'Commit your changes before a release.');
if (values.draft) {
  clean();
  assert.equal(output('gh', 'api', 'repos/' + repo + '/commits/main', '--jq', '.sha'), head, 'Check out current main.');
  assert.equal(output('git', 'ls-remote', 'origin', 'refs/tags/' + tag), '', 'This tag already exists.');
}

const zip = 'Dargroth-Live-' + version + '.zip';
const checksum = zip + '.sha256';
const root = mkdtempSync(join(tmpdir(), 'atlas-live-'));
try {
  const path = join(root, zip);
  run('uv', 'run', '--locked', 'python', 'tools/package_live.py', '--managed', values.managed, '--output', root);
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  assert.equal(read(join(root, checksum)), digest + '  ' + zip + '\n');
  const links = 'https://github.com/' + repo + '/blob/' + tag + '/';
  const notes = [
    'Dargroth Live shows your hero, trail and observed loot on the [web map](https://fadeddexofan.github.io/dargroth-atlas/) or a local Atlas. Use the same computer for the game and browser.',
    '**Spark in the Dark ' +
      game +
      '** (Unity Mono) · [Installation and troubleshooting](' +
      links +
      'companion/INSTALL.md) · [Russian instructions](' +
      links +
      'README.ru.md)',
    '1. Close the game and install [MelonLoader](https://github.com/LavaGang/MelonLoader/releases) for the architecture of the game process. See the installation guide for the Apple silicon setup.\n' +
      '2. Download `' +
      zip +
      '` below. Extract `Mods/Dargroth.Live.dll` to the game’s `Mods` folder. The web map needs no separate download.\n' +
      '3. Load a character. On the map choose **Layers → Connect to Live**. Check the address and choose **Connect and open the map**. Leave the connection tab open.',
    'In-game testing on Apple silicon used a diagnostic build with ARM64 MelonLoader 0.7.4-ci.2606. Windows, Intel Mac, CrossOver and the offline package have not been verified in-game for this game build. The mod ZIP contains no game files or offline map.',
    'SHA-256 of `' + zip + '`\n\n`' + digest + '`',
  ].join('\n\n');
  console.log(notes);
  if (values.draft) {
    clean();
    assert.equal(output('git', 'rev-parse', 'HEAD'), head);
    const create = [
      'release',
      'create',
      tag,
      '--repo',
      repo,
      '--draft',
      '--target',
      head,
      '--title',
      'Dargroth Live ' + version + ' · Spark in the Dark ' + game,
      '--notes',
      notes,
    ];
    if (values.github) {
      const tags = output('gh', 'release', 'list', '--repo', repo, '--json', 'tagName', '--jq', '.[].tagName');
      if (!tags.split('\n').includes(tag)) run('gh', ...create);
      const remote: unknown = JSON.parse(
        output(
          'gh',
          'release',
          'view',
          tag,
          '--repo',
          repo,
          '--json',
          'tagName,targetCommitish,assets,isDraft,isPrerelease,body',
        ),
      );
      run('uv', 'run', '--locked', 'python', '-m', 'zipfile', '-e', path, root);
      const input = draftInput(remote, tag, head, notes, readFileSync(join(root, 'Mods/Dargroth.Live.dll')));
      execFileSync('gh', ['workflow', 'run', 'live.yml', '--repo', repo, '--ref', 'main', '--json'], {
        input: JSON.stringify(input),
        stdio: ['pipe', 'inherit', 'inherit'],
      });
      console.log('Check the manual Live packaging run before publishing the draft.');
    } else {
      run('gh', ...create, path, join(root, checksum));
      const remote = output(
        'gh',
        'release',
        'view',
        tag,
        '--repo',
        repo,
        '--json',
        'assets,isDraft,isPrerelease,targetCommitish',
        '--jq',
        'select(.isDraft and (.isPrerelease == false)) | .targetCommitish, (.assets[].name)',
      );
      assert.deepEqual(remote.split('\n').sort(), [head, zip, checksum].sort(), 'Check the draft and its assets.');
      const download = join(root, 'remote');
      run('gh', 'release', 'download', tag, '--repo', repo, '--dir', download);
      for (const name of [zip, checksum]) {
        assert.ok(readFileSync(join(root, name)).equals(readFileSync(join(download, name))), 'Draft differs: ' + name);
      }
      console.log('Verified draft ' + tag + ' at ' + head + '. The release is still private.');
    }
  } else console.log('Preview only. No files uploaded.');
} finally {
  rmSync(root, { recursive: true, force: true });
}
