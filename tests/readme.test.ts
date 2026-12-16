import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const read = (path: string) => readFileSync(path, 'utf8');
const manifest: unknown = JSON.parse(read('package.json'));
assert.ok(manifest && typeof manifest === 'object' && 'version' in manifest && typeof manifest.version === 'string');
const { version: atlas } = manifest;
const version = read('companion/Dargroth.Live.csproj').match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
assert.ok(version);
const readmes = ['README.md', 'README.ru.md'];
const main = 'https://github.com/fadedDexofan/dargroth-atlas/blob/main/';
const badgeRoot = '.github/images/badges';

test('both READMEs put languages above the logo and every badge in one block below it', () => {
  const expected = readdirSync(badgeRoot)
    .filter((file) => file.endsWith('.svg'))
    .sort();
  assert.ok(expected.length);
  for (const path of readmes) {
    const body = read(path);
    const [top, rest] = body.split('.github/images/atlas.svg');
    assert.ok(top && rest, path);
    const russian = '\u0420\u0443\u0441\u0441\u043a\u0438\u0439';
    const active = path === 'README.md' ? 'English' : russian;
    const alternate = path === 'README.md' ? 'README.ru.md' : 'README.md';
    assert.ok(top.includes('<strong>' + active + '</strong>'), path);
    assert.ok(top.includes('href="' + alternate + '"'), path);
    assert.equal(
      top
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .replace(/\[!.*/, '')
        .trim(),
      'English · ' + russian,
    );
    const block = rest.match(/<p align="center">([\s\S]*?)<\/p>/)?.[1];
    assert.ok(block, path);
    const badges = Array.from(block.matchAll(/src="\.github\/images\/badges\/([^"]+\.svg)"/g), ([, file]) => {
      assert.ok(file, path);
      return file;
    });
    assert.deepEqual(badges.sort(), expected);
    assert.equal(body.split('src="' + badgeRoot + '/').length - 1, expected.length);
  }
});

test('the map header, title and both README badges use the site version', () => {
  const html = read('web/index.html');
  assert.ok(html.includes('<title>Dargroth Atlas ' + atlas + '</title>'));
  assert.ok(html.includes('class="atlasVersion">' + atlas + '<'));
  for (const path of readmes) assert.ok(read(path).includes('atlas.svg" alt="Atlas ' + atlas + '"'), path);
});

test('the player guides point to the current Live version', () => {
  assert.equal(read('companion/Atlas.cs').match(/MelonInfo\(.*?"Dargroth Live Atlas", "(.*?)"/)?.[1], version);
  assert.ok(read('companion/INSTALL.md').startsWith('# Dargroth Live ' + version + '\n'));
  for (const path of [...readmes, 'companion/INSTALL.md', 'docs/GUIDE.md']) {
    const body = read(path);
    assert.ok(body.includes(version), path);
    assert.ok(!body.includes('--web-only'), path);
  }
});

function links(path: string) {
  return Array.from(read(path).matchAll(/(?:\]\(|(?:src|href)=")([^")]+)[")]/g), ([, url]) => {
    assert.ok(url, path);
    return url;
  });
}

test('map previews use the public README screenshot without replacing shared URLs', () => {
  const html = read('web/index.html');
  const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1];
  assert.ok(head);
  const fields = new Map<string, string>();
  for (const [, key, value] of head.matchAll(/<meta\s+property="og:([^"]+)"\s+content="([^"]+)"/g)) {
    assert.ok(key && value && !fields.has(key));
    fields.set(key, value);
  }
  const image = '.github/images/map-en.png';
  assert.ok(links('README.md').includes(image));
  assert.match(fields.get('title') ?? '', /Spark in the Dark/);
  assert.ok(fields.get('description')?.trim());
  assert.equal(fields.get('image'), 'https://raw.githubusercontent.com/fadedDexofan/dargroth-atlas/main/' + image);
  assert.doesNotMatch(html, /(?:href|src)="https:\/\/raw\.githubusercontent\.com\//);
  assert.doesNotMatch(head, /property="og:url"|rel="canonical"/);
});

test('Markdown links resolve in the checkout, including repository links and section headings', () => {
  const files = [...readmes, 'CONTRIBUTING.md', 'AGENTS.md', badgeRoot + '/NOTICES.md'];
  for (const dir of ['bench', 'companion', 'crates', 'docs', 'tests', 'tools']) {
    for (const file of readdirSync(dir)) if (file.endsWith('.md')) files.push(join(dir, file));
  }

  for (const path of files) {
    for (const url of links(path)) {
      const repo = url.startsWith(main);
      if (!repo && /^https?:/.test(url)) continue;
      const [file, anchor] = (repo ? url.slice(main.length) : url).split('#');
      const target = file ? join(repo ? '.' : dirname(path), file) : path;
      assert.ok(statSync(target).size > 0, target);
      if (anchor) {
        const headings = Array.from(read(target).matchAll(/^#+ (.+)$/gm), ([, text]) => {
          assert.ok(text, path);
          return text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}_ -]/gu, '')
            .replaceAll(' ', '-');
        });
        assert.ok(headings.includes(anchor), path + ' ' + url);
      }
    }
  }
});

test('player guides also work at the root of a Live archive without the source tree', () => {
  const guides = ['companion/INSTALL.md', 'docs/GUIDE.md', 'docs/MECHANICS.md'];
  const packaged = ['README.md', 'GUIDE.md', 'MECHANICS.md', 'LICENSE', 'NOTICE.txt', 'SHA256.txt'];
  for (const path of guides) {
    for (const url of links(path)) {
      if (!/^https?:|^#/.test(url)) assert.ok(packaged.includes(url.replace(/#.*$/, '')), path + ' ' + url);
    }
  }
});

test('the project guide points to each maintained reference and technical guide', () => {
  const paths = links('AGENTS.md').map((url) => url.replace(/#.*$/, ''));
  const guides = [
    ...readdirSync('docs')
      .filter((file) => file.endsWith('.md'))
      .map((file) => 'docs/' + file),
    'bench/README.md',
    'companion/TESTING.md',
    'crates/README.md',
    'tests/README.md',
    'tools/README.md',
  ];
  for (const path of guides) assert.ok(paths.includes(path), 'Missing AGENTS.md link to ' + path);
});

test('players can reach the matching Live release from the map and both installation guides', () => {
  const release = 'https://github.com/fadedDexofan/dargroth-atlas/releases/';
  const zip = release + 'download/live-v' + version + '/Dargroth-Live-' + version + '.zip';
  for (const path of [...readmes, 'companion/INSTALL.md']) {
    assert.ok(links(path).includes(zip), path);
    assert.ok(links(path).includes(zip + '.sha256'), path);
    assert.ok(!links(path).some((link) => link.includes('-offline.zip')), path);
  }
  const href = 'href="' + release + 'tag/live-v' + version + '"';
  const html = read('web/index.html');
  for (const block of [
    html.match(/<small[^>]+id="liveHelp"[^>]*>([\s\S]*?)<\/small>/)?.[1],
    html.match(/<details data-topic="live">([\s\S]*?)<\/details>/)?.[1],
  ]) {
    assert.ok(block);
    const parts = block.split(href);
    assert.equal(parts.length, 2);
    assert.ok(parts[1]?.match(/^[^>]*>([^<]+)<\/a>/)?.[1]?.includes('Live ' + version));
  }
});

test('the installer keeps the map address and shared plan chosen in the browser', () => {
  for (const path of readmes) {
    const step = read(path).match(/^4\. .*$/m)?.[0];
    assert.ok(step, path);
    assert.ok(!step.includes('127.0.0.1:19747'), path);
  }
});
