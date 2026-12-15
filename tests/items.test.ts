import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, vi } from 'vitest';
import { atlasState, readGear } from '#tests/fixtures/items';
import { installArt } from '#atlas/art';
import art from '../web/data/v0.4/art.json' with { type: 'json' };
import guide from '../web/data/v0.4/items.json' with { type: 'json' };

class Cell {
  tag: string;
  src = '';
  textContent = '';
  value = '';
  checked = false;
  onchange?: () => void;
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
  attributes = new Map<string, string>();
  getAttribute(key: string) {
    return this.attributes.get(key) ?? null;
  }
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value);
  }
}

test('armor cards and shopping lists use game sprites but retain the exact planner IDs', async (t) => {
  // Run the item views, controls, shopping list and sprite lookup against
  // the shipped data. Substitute the player profile and navigation.
  const pages = new Set(['items', 'gear', 'controls'].map((name) => import.meta.resolve('#atlas/' + name)));
  const stubs = new Set(
    ['catalog', 'ui', 'storage', 'story', 'language', 'markers', 'route', 'config'].map((name) => './' + name + '.js'),
  );
  const url = import.meta.resolve('#tests/fixtures/items');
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
  const expected = guide.armor.map(({ key }) => {
    const index = keys[key];
    return index === undefined ? undefined : entry(art.sprites, index);
  });
  assert.equal(expected.filter(Boolean).length, 86);
  for (const render of [indexPage, gearPage]) {
    cells.length = 0;
    readGear.mockClear();
    render(document.createElement('section'), {
      openPage() {},
      refresh() {},
      selected: null,
      items: { category: 'armor', query: '', missingOnly: false },
    });
    assert.equal(readGear.mock.calls.length, 1, 'Read the saved list once per render');
    const ids = cells.map((c) => c.dataset.want ?? c.dataset.gear).filter(Boolean);
    assert.deepEqual(
      ids,
      guide.armor.map((item) => item.id),
    );
    const buttons = cells.filter((c) => c.tag === 'button' && (c.dataset.want || c.textContent === 'Remove'));
    assert.equal(buttons.length, guide.armor.length);
    for (const [i, button] of buttons.entries()) {
      const item = entry(guide.armor, i);
      const label = button.attributes.get('aria-label');
      assert.ok(label?.includes(item.name), 'Button label must identify the item');
      assert.ok(label?.includes('#' + item.id.slice(5)), 'Armor with duplicate names must remain distinct');
    }
    const headings = cells.filter((c) => c.tag === 'b');
    assert.equal(headings.length, guide.armor.length);
    for (const [i, node] of headings.entries()) {
      const urls = node.children.map((image) => image.src);
      assert.deepEqual(urls, expected[i] ? ['data:image/webp;base64,' + expected[i]] : [], entry(guide.armor, i).id);
    }
  }

  // A user went to a map point with "Missing only" active, then received
  // a Live pickup. Restoring the list must respect both pieces of state.
  cells.length = 0;
  const held = entry(guide.armor, 0).id;
  const items = { category: 'all', query: 'coin', missingOnly: true };
  Object.assign(atlasState, { live: { quest: { items: [held] } } });
  t.onTestFinished(() => {
    Reflect.deleteProperty(atlasState, 'live');
  });
  gearPage(document.createElement('section'), { openPage() {}, refresh() {}, selected: null, items });
  const filter = cells.find((cell) => cell.tag === 'input');
  assert.ok(filter?.checked);
  assert.equal(cells.filter((c) => c.dataset.gear).length, guide.armor.length - 1);
  assert.ok(!cells.some((c) => c.dataset.gear === held));
  filter.checked = false;
  filter.onchange?.();
  assert.deepEqual(items, { category: 'all', query: 'coin', missingOnly: false });
  assert.ok(cells.some((c) => c.dataset.gear === held));
});
