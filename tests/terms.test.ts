import { test } from 'vitest';
import assert from 'node:assert/strict';
import russian from '../web/data/v0.4/ru.json' with { type: 'json' };
import { places } from '#tests/geometry-fixture';
import { makeMatcher, englishTerms } from '#atlas/terms';

const ru: Record<string, unknown> = russian;
test('longest known phrase wins, punctuation survives and unrelated words are left alone', () => {
  const match = makeMatcher({
    character: ['Aygred'],
    place: ['Forge'],
    mechanism: ['Heart of the Forge'],
    stat: ['Willpower'],
  });
  const text = 'Aygred’s Heart of the Forge. Aygredian Forgework will not match.';
  assert.deepEqual(
    match(text).map(({ start, end, kind }) => [text.slice(start, end), kind]),
    [
      ['Aygred', 'character'],
      ['Heart of the Forge', 'mechanism'],
    ],
  );
  assert.deepEqual(match('building a profile'), []);
});
test('every localized route hint has named landmarks or game terms, with non-overlapping ranges', () => {
  for (const [locale, terms] of [
    ['en', englishTerms],
    ['ru', russian.gameTerms],
  ] as const) {
    const match = makeMatcher(terms);
    let count = 0;
    for (const row of places().routes.flat()) {
      assert.ok(typeof row[4] === 'string');
      const text = locale === 'ru' ? ru[row[4]] : row[4];
      assert.ok(typeof text === 'string');
      const hits = match(text);
      assert.ok(hits.length, text);
      let previous = 0;
      for (const { start, end, kind } of hits) {
        assert.ok(start >= previous && start < end && end <= text.length);
        assert.ok(kind);
        assert.ok(Object.hasOwn(terms, kind));
        previous = end;
      }

      count++;
    }

    assert.equal(count, 47);
  }
});
