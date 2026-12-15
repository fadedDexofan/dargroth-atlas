import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';
import { initTabs } from '#atlas/tabs';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const doc: { activeElement: unknown } = { activeElement: null };
  class Button {
    id = '';
    hidden = false;
    disabled = false;
    tabIndex = 0;
    attrs = new Map<string, string>();
    setAttribute(key: string, value: string) {
      this.attrs.set(key, value);
    }
    focus = vi.fn((_options?: FocusOptions) => {
      doc.activeElement = this;
    });
    scrollIntoView = vi.fn();
    click = vi.fn();
  }
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLButtonElement', Button);
  const tabs = [new Button(), new Button(), new Button(), new Button()] as const;
  const list = Object.assign(new EventTarget(), { id: 'tabsLive', querySelectorAll: () => tabs });
  const field = {};
  const content = new Button();
  const panel = Object.assign(content, {
    id: 'cards',
    tabIndex: -1,
    contains: (node: unknown) => node === field,
    removeAttribute: vi.fn((key: string) => content.attrs.delete(key)),
  });
  const select = initTabs(list as unknown as HTMLElement, panel as unknown as HTMLElement);
  tabs.forEach((tab, index) => tab.click.mockImplementation(() => select(index)));
  function key(target: unknown, key: string, options: KeyboardEventInit = {}) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...options });
    Object.defineProperty(event, 'target', { value: target });
    list.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { tabs, panel, field, doc, select, key };
}

test('switching from a panel control restores focus and keeps a single tab stop and label', () => {
  const { tabs, panel, doc, field, select } = fixture();
  select(0);
  assert.equal(doc.activeElement, null);
  doc.activeElement = field;
  select(3);
  assert.deepEqual(
    tabs.map((tab) => tab.tabIndex),
    [-1, -1, -1, 0],
  );
  assert.deepEqual(
    tabs.map((tab) => tab.attrs.get('aria-selected')),
    ['false', 'false', 'false', 'true'],
  );
  assert.equal(new Set(tabs.map((tab) => tab.id)).size, tabs.length);
  for (const tab of tabs) {
    assert.equal(tab.attrs.get('role'), 'tab');
    assert.equal(tab.attrs.get('aria-controls'), panel.id);
  }
  const selected = tabs[3];
  assert.equal(panel.attrs.get('role'), 'tabpanel');
  assert.equal(panel.attrs.get('aria-labelledby'), selected.id);
  assert.equal(panel.tabIndex, 0);
  assert.equal(doc.activeElement, selected);
  assert.deepEqual(selected.focus.mock.calls, [[{ preventScroll: true }]]);
  assert.deepEqual(selected.scrollIntoView.mock.calls, [[{ block: 'nearest', inline: 'nearest' }]]);

  // The same panel presents the directory without a tab list.
  select(null);
  assert.equal(panel.attrs.has('role'), false);
  assert.equal(panel.attrs.has('aria-labelledby'), false);
  assert.ok(panel.removeAttribute.mock.calls.some(([name]) => name === 'tabindex'));
  select(1);
  assert.equal(panel.attrs.get('aria-labelledby'), tabs[1].id);
  assert.equal(doc.activeElement, selected);
});

test('arrows wrap and Home and End skip unavailable tabs even when availability changes', () => {
  const { tabs, key, doc, select, panel } = fixture();
  const [first, second, third, last] = tabs;
  second.hidden = true;
  third.disabled = true;
  select(0);
  for (const [source, press, target] of [
    [first, 'ArrowLeft', last],
    [last, 'ArrowRight', first],
    [first, 'End', last],
    [last, 'Home', first],
  ] as const) {
    assert.ok(key(source, press));
    assert.equal(doc.activeElement, target);
    assert.equal(panel.attrs.get('aria-labelledby'), target.id);
    assert.equal(target.tabIndex, 0);
    assert.equal(source.tabIndex, -1);
  }
  second.hidden = false;
  assert.ok(key(first, 'ArrowRight'));
  assert.equal(doc.activeElement, second);
  assert.ok(key(second, 'ArrowRight'));
  assert.equal(doc.activeElement, last);
  assert.equal(third.click.mock.calls.length, 0);
  first.hidden = true;
  last.disabled = true;
  third.disabled = false;
  assert.ok(key(second, 'End'));
  assert.equal(doc.activeElement, third);
  assert.ok(key(third, 'Home'));
  assert.equal(doc.activeElement, second);
});

test('shortcuts, composition, normal Tab and keys outside active buttons are left to the browser', () => {
  const { tabs, key, doc, select } = fixture();
  select(0);
  for (const flag of ['altKey', 'metaKey', 'ctrlKey', 'shiftKey', 'isComposing']) {
    assert.equal(key(tabs[0], 'ArrowRight', { [flag]: true }), false);
  }
  tabs[2].disabled = true;
  assert.equal(key(tabs[2], 'Home'), false);
  assert.equal(key(null, 'End'), false);
  assert.equal(key(tabs[0], 'Tab'), false);
  assert.equal(doc.activeElement, null);
  assert.ok(tabs.every((tab) => tab.click.mock.calls.length === 0));
});
