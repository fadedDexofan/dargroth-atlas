import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (name) => readFileSync(resolve('docs', name), 'utf8');
const dictionary = JSON.parse(read('data/v0.4/en.json'));
const routes = JSON.parse(read('data/v0.4/places.json')).routes.flat();
test('English route text covers every objective, category and hint', () => {
  for (const row of routes)
    for (const label of row.slice(2, 5)) {
      assert.ok(dictionary[label]?.trim(), label);
      assert.doesNotMatch(dictionary[label], /[а-яё]/i, label);
    }
});
test('the walkthrough retains route landmarks and the Beacon prerequisite in English', () => {
  for (const [title, patterns] of [
    ['Лагерь Багровых Мечей', [/key/i, /armory/i]],
    ['Коллайдер · запад', [/any order/i]],
    ['Коллайдер · пещера', [/east/i, /switch/i]],
    ['Коллайдер · тюрьма', [/kitchen/i, /barracks/i, /grindstone/i]],
    ['О голосах в камне', [/north/i, /passages/i]],
    ['Запечатать книги', [/beacon/i, /five/i]],
  ]) {
    const row = routes.find((r) => r[2] === title);
    for (const pattern of patterns) assert.match(dictionary[row[4]], pattern);
  }
});
