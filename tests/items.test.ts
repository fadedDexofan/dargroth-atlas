import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, vi } from 'vitest';
import { installArt } from '#atlas/art';
import art from '../web/data/v0.4/art.json' with { type: 'json' };
import guide from '../web/data/v0.4/items.json' with { type: 'json' };

class Cell {
  tag: string;
  src = '';
  textContent = '';
  value = '';
  dataset: Record<string, string> = {};
  children: Cell[] = [];
  constructor(tag: string) {
    this.tag = tag;
  }
  append(child: Cell) {
    this.children.push(child);
  }
  prepend(fragment: Cell) {
    this.children.unshift(...fragment.children);
  }
  replaceChildren() {
    this.children = [];
  }
  add() {}
  setAttribute() {}
}

test('armor cards and shopping lists use game sprites but retain the exact planner IDs', async (t) => {
  // Run the item views, controls, shopping list and sprite lookup against
  // the shipped data. Substitute the player profile and navigation.
  const pages = new Set(['items', 'gear', 'controls'].map((name) => import.meta.resolve('#atlas/' + name)));
  const stubs = new Set(
    ['catalog', 'ui', 'storage', 'story', 'language', 'markers', 'route', 'config'].map((name) => './' + name + '.js'),
  );
  const fixture = `
    export const equipment = { armor: ${JSON.stringify(guide.armor)}, items: [] };
    for (const entry of equipment.armor) entry.search = entry.name;
    export const guideData = {books: []}, itemContainers = new Map(), bookSteps = {};
    export const atlasState = {bookWishes: []}, planClass = () => true, standalone = true;
    export const read = (key, fallback) => key === 'gear' ? equipment.armor.map(item=>item.id) : fallback;
    export const emptyConfig = () => ({}), locale = 'en', translate = key => key;
    export let $, save, jumpTo, go;
  `;
  const url = 'data:text/javascript,' + encodeURIComponent(fixture);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL && pages.has(context.parentURL) && stubs.has(specifier)) return { shortCircuit: true, url };
      return next(specifier, context);
    },
  });
  t.onTestFinished(() => {
    hooks.deregister();
    vi.unstubAllGlobals();
    installArt(null);
  });
  installArt(art);
  const cells: Cell[] = [];
  vi.stubGlobal('Option', class {});
  vi.stubGlobal('document', {
    createElement(tag: string) {
      const node = new Cell(tag);
      cells.push(node);
      return node;
    },
    createDocumentFragment: () => new Cell('fragment'),
  });
  const { indexPage, gearPage } = await import('#atlas/items');
  const keys: Record<string, number> = art.keys;
  const expected = guide.armor.map(({ key }) => art.sprites[keys[key]]);
  assert.equal(expected.filter(Boolean).length, 86);
  for (const render of [indexPage, gearPage]) {
    cells.length = 0;
    render(document.createElement('section'), { openPage() {}, refresh() {}, selected: null });
    const ids = cells.map((c) => c.dataset.want ?? c.dataset.gear).filter(Boolean);
    assert.deepEqual(
      ids,
      guide.armor.map((item) => item.id),
    );
    const headings = cells.filter((c) => c.tag === 'b');
    assert.equal(headings.length, guide.armor.length);
    for (const [i, node] of headings.entries()) {
      const urls = node.children.map((image) => image.src);
      assert.deepEqual(urls, expected[i] ? ['data:image/webp;base64,' + expected[i]] : [], guide.armor[i].id);
    }
  }
});
