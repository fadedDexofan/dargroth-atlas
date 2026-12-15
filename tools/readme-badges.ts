import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeBadge } from 'badge-maker';
import { siDotnet, siTypescript, siRust, siWebassembly, siWebgl } from 'simple-icons';

const read = (path: string) => readFileSync(path, 'utf8');
const site = read('web/index.html');
const project = read('companion/Dargroth.Live.csproj');
const manifest: unknown = JSON.parse(read('package.json'));
assert.ok(manifest && typeof manifest === 'object' && 'version' in manifest && typeof manifest.version === 'string');
const atlas = manifest.version;
const game = site.match(/class="gameVersion">([\d.]+)</)?.[1];
const loader = project.match(/Include="LavaGang.MelonLoader" Version="([\d.]+)"/)?.[1];
const target = project.match(/<TargetFramework>(\w+)</)?.[1];
const rust = read('rust-toolchain.toml').match(/channel = "([\d.]+)"/)?.[1];
assert.ok(game && loader && target && rust);
assert.ok(site.includes('class="atlasVersion">' + atlas + '<'));
const live = project.match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
assert.ok(live && read('companion/Atlas.cs').includes('"Dargroth Live Atlas", "' + live + '"'));
assert.ok(read('companion/INSTALL.md').startsWith('# Dargroth Live ' + live + '\n'));

function logo(icon: { svg: string }, fill = 'white') {
  const svg = icon.svg.replace('<svg ', '<svg fill="' + fill + '" ');

  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

const badges = {
  atlas: { label: 'Atlas', message: atlas, color: '007ec6' },
  game: { label: 'Game', message: game, color: 'b57924' },
  code: { label: 'Code', message: 'MIT', color: '22863a' },
  rust: { label: 'Rust', message: rust, color: 'b7410e', logoBase64: logo(siRust) },
  wasm: { message: 'WebAssembly', color: siWebassembly.hex, logoBase64: logo(siWebassembly) },
  ts: { message: 'TypeScript', color: siTypescript.hex, logoBase64: logo(siTypescript) },
  webgl: { message: 'WebGL 2', color: siWebgl.hex, logoBase64: logo(siWebgl) },
  live: { label: 'C#', message: target, color: siDotnet.hex, logoBase64: logo(siDotnet) },
  loader: { label: 'MelonLoader', message: loader, color: 'd95775' },
};
const dir = '.github/images/badges';
const check = process.argv.includes('--check');
if (!check) mkdirSync(dir, { recursive: true });
for (const [key, badge] of Object.entries(badges)) {
  const path = dir + '/' + key + '.svg';
  const content = makeBadge(badge) + '\n';
  if (!check) {
    writeFileSync(path, content);
    continue;
  }

  assert.equal(read(path), content, 'Run npm run badges');
  for (const file of ['README.md', 'README.ru.md']) {
    const alt = read(file)
      .split('src="' + path + '" alt="')[1]
      ?.split('"')[0];
    assert.ok(alt?.endsWith(badge.message), 'Update ' + key + ' in ' + file);
  }
}
