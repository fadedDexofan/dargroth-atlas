import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const read = (path) => readFileSync(path, 'utf8');
const { version } = JSON.parse(read('package.json'));

test('the player guides point to the current Live version and working local links', () => {
  for (const path of ['README.md', 'README.ru.md', 'companion/INSTALL.md']) {
    const body = read(path);
    assert.ok(body.includes(version), path);
    for (const [, url] of body.matchAll(/(?:\]\(|(?:src|href)=")([^")]+)[")]/g)) {
      if (/^https?:/.test(url)) continue;
      const [file, anchor] = url.split('#');
      const target = file ? join(dirname(path), file) : path;
      assert.ok(statSync(target).size > 0, target);
      if (anchor) {
        const headings = Array.from(read(target).matchAll(/^#+ (.+)$/gm), ([, text]) =>
          text.toLowerCase().replaceAll(' ', '-'),
        );
        assert.ok(headings.includes(anchor), path + ' ' + url);
      }
    }
  }
});
