import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import russian from '../web/data/v0.4/ru.json' with { type: 'json' };
import { entry } from '#atlas/entry';
import { places } from '#tests/geometry-fixture';
import collections from '../web/data/v0.4/collections.json' with { type: 'json' };

const read = (name: string) => readFileSync(resolve('web', name), 'utf8');
const dictionary: Record<string, unknown> = russian;
function translated(label: string) {
  const value = dictionary[label];
  assert.ok(typeof value === 'string', label);
  return value;
}
const { routes: tiers, poi } = places();
const routes = tiers.flat();
test('English route text covers every objective, category and hint', () => {
  for (const row of routes)
    for (const label of row.slice(2, 5)) {
      assert.ok(typeof label === 'string');
      assert.ok(translated(label).trim(), label);
      assert.ok(label.trim());
      assert.doesNotMatch(label, /\p{Script=Cyrillic}/u, label);
    }
});
test('the walkthrough retains route landmarks and the Beacon prerequisite in English', () => {
  for (const [title, patterns] of [
    ['Crimson Swords camp', [/key/i, /armory/i]],
    ['Collider · west', [/any order/i]],
    ['Collider · cave', [/east/i, /switch/i]],
    ['Collider · prison', [/kitchen/i, /barracks/i, /grindstone/i]],
    ['On Voices in Stone', [/north/i, /passages/i]],
    ['Seal the books', [/beacon/i, /five/i]],
  ] as const) {
    const row = routes.find((r) => r[2] === title);
    assert.ok(row && typeof row[4] === 'string', title);
    for (const pattern of patterns) assert.match(row[4], pattern);
  }
});

test('the source document and content catalogs are in English', () => {
  assert.match(read('index.html'), /<html lang="en">/);
  assert.doesNotMatch(read('index.html'), /\p{Script=Cyrillic}/u);
  for (const name of ['places', 'collections', 'heroes', 'items', 'interiors']) {
    assert.doesNotMatch(read('data/v0.4/' + name + '.json'), /\p{Script=Cyrillic}/u, name);
  }
});

test('Cyrillic text is confined to translations, the Russian README and its language link', () => {
  const exceptions = new Set([
    'README.ru.md',
    'web/data/v0.4/ru.json',
    'web/data/v0.4/connect-ru.json',
    'web/data/v0.4/item-names.json',
  ]);

  function sources(dir = '.'): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = dir === '.' ? entry.name : dir + '/' + entry.name;
      if (entry.isDirectory()) {
        return [
          '.git',
          'node_modules',
          '.venv',
          '__pycache__',
          '.ruff_cache',
          'bin',
          'obj',
          'target',
          'bench-results',
        ].includes(entry.name)
          ? []
          : sources(path);
      }

      return entry.isFile() && /\.(?:md|txt|html|svg|css|js|ts|mjs|json|rs|cs|csproj|py|toml|ya?ml|sh|xml)$/i.test(path)
        ? [path]
        : [];
    });
  }

  const files = sources();
  assert.ok(files.includes('web/index.html'));
  const violations = [];
  for (const path of files) {
    if (exceptions.has(path)) continue;
    let source = readFileSync(path, 'utf8');
    if (path === 'README.md')
      source = source.replace('<a href="README.ru.md">\u0420\u0443\u0441\u0441\u043a\u0438\u0439</a>', '');
    if (/\p{Script=Cyrillic}/u.test(source)) violations.push(path);
  }

  assert.deepEqual(violations, []);
});

test('literal UI messages have Russian translations', () => {
  const messages = new Set<string>();
  for (const file of readdirSync('web/src').filter((name) => name.endsWith('.js') && name !== 'three.js')) {
    if (file === 'connect.js') continue; // Checked against its own embedded dictionary below.
    const source = read('src/' + file);
    for (const [, literal] of source.matchAll(/\b(?:translate|tr)\(\s*'((?:\\.|[^'\\])*)'(?=\s*,?\s*\))/g)) {
      assert.ok(literal !== undefined);
      const message = literal.replaceAll("\\'", "'").replaceAll('\\n', '\n');
      if (/[a-z]/i.test(message)) messages.add(message);
    }
  }

  assert.ok(messages.size > 350);
  for (const message of messages) assert.ok(translated(message).trim(), message);
});

test('The Beacon lifts nearby curses without promising a clean tier', () => {
  const hint = routes.find((r) => r[6] === 'beacon')?.[4];
  assert.ok(typeof hint === 'string');
  assert.match(hint, /nearby/i);
  assert.match(hint, /Three-Headed One/);
  assert.match(hint, /seal the books/);
  assert.ok(dictionary[hint]);
});

test('all five Hall of Heroes plates use the same localized names as their legends', () => {
  const books = collections.archiveRows.filter((row) => row[2] === 'Legends of the Shi Warriors');
  const plates = entry(poi, 1).filter((row) => {
    assert.ok(typeof row[4] === 'string');
    return row[4].startsWith('Plate · ');
  });
  assert.equal(books.length, 5);
  assert.equal(plates.length, 5);
  for (const [, title] of books) {
    assert.ok(typeof title === 'string');
    const hero = title.split(':')[0];
    const plate = plates.find((row) => row[4] === 'Plate · ' + hero);
    assert.ok(plate, title);
    assert.ok(typeof plate[4] === 'string');
    assert.equal(translated(plate[4]).split(' · ')[1], translated(title).split(':')[0], plate[4]);
  }
});

test('the embedded Live dictionary contains only connection messages', () => {
  const text = read('connect.html').replace(/<style>[\s\S]*?<\/style>/g, '');
  const messages = new Set<string>();
  for (const [, value, attribute] of text.matchAll(/>([^<>]+)<|(?:aria-label|title|placeholder)="([^"]+)"/g)) {
    const key = (value ?? attribute)?.trim().replace(/\s+/g, ' ');
    if (key && key !== 'Dargroth Live' && key !== 'RU') messages.add(key);
  }
  for (const [, value] of read('src/connect.js').matchAll(/\b(?:translate|feedback)\(\s*'([^']+)'/g)) {
    assert.ok(value);
    messages.add(value);
  }
  const launcher: unknown = JSON.parse(read('data/v0.4/connect-ru.json'));
  assert.ok(launcher && typeof launcher === 'object');
  assert.deepEqual(new Set(Object.keys(launcher)), messages);
  for (const value of Object.values(launcher)) assert.ok(typeof value === 'string' && value.trim());
  assert.ok(messages.has('Map address'));
  assert.ok(messages.has('Connect and open the map'));
});
