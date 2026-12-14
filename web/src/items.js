import { emphasize } from './terms.js';
import { bookSteps } from './story.js';
import { decorate } from './art.js';
import { normalizeName } from './item-search.js';
import { shoppingList } from './gear.js';
import { translate } from './language.js';
import { atlasState, standalone, planClass } from './ui.js';
import { equipment, itemContainers } from './catalog.js';
import { armorValues } from './mechanics.js';
import { read, save } from './storage.js';
import { emptyConfig } from './config.js';
import { element, click, field, range, armorLabel, options, visit, visitPoint } from './controls.js';

/**
 * @typedef {{openPage: (page: number) => void}} Actions
 * @type {{live: import('./gear.js').LiveGear | null, bookWishes: string[], veil?: boolean}}
 */
const state = atlasState;
/** @type {Record<string, number>} */
const steps = bookSteps;

/**
 * @param {HTMLElement} root
 * @param {Actions} actions
 */
export function gearPage(root, { openPage }) {
  if (!planClass()) {
    element(root, 'p', translate('Load a hero first.'));

    return;
  }

  const head = element(root, 'div', '', 'labRow');
  const count = element(head, 'h3');
  const missing = field(head, translate('Missing only'));
  missing.type = 'checkbox';
  click(head, translate('Browse items'), () => openPage(2), 'primary');
  element(
    root,
    'p',
    translate(
      'This list includes your selected armor, target grimoires and items from the guide. Checkmarks are private to this run.',
    ),
    'faint',
  );
  if (!standalone)
    element(
      root,
      'p',
      translate(
        'Live ticks off items in your inventory and grimoires you’ve read. Check off the rest yourself.',
      ),
      'faint',
    );
  const list = element(root, 'div', '', 'gearList');

  function render() {
    list.replaceChildren();
    /** @type {string[]} */
    const wanted = read('gear', []);
    /** @type {string[]} */
    const collected = read('collected', []);
    const rows = shoppingList(
      wanted,
      read('config', {}).armor,
      state.bookWishes,
      collected,
      state.live,
    );
    const left = rows.filter((r) => !r.found).length;
    count.textContent = translate('Still needed') + ' · ' + left + ' / ' + rows.length;
    if (!rows.length) element(list, 'p', translate('No items on this list yet.'));
    else if (!left) element(list, 'p', translate('Everything collected!'), 'positive');
    for (const { item, found, held, read: studied, source } of rows) {
      if (missing.checked && found) continue;
      const row = element(list, 'div', '', 'subCard labRow');
      const title = element(row, 'label', '', 'grow');
      const box = element(title, 'input');
      box.type = 'checkbox';
      box.checked = found;
      box.disabled = !!(held || studied);
      box.dataset.gear = item.id;
      box.onchange = () => {
        save(
          'collected',
          box.checked ? [...collected, item.id] : collected.filter((x) => x !== item.id),
        );
        render();
        (
          list.querySelector('[data-gear="' + item.id + '"]') ??
          list.querySelector('[data-gear]:enabled') ??
          missing
        ).focus({ preventScroll: true });
      };

      const text = element(title, 'div');
      decorate(element(text, 'b', item.name, found ? 'positive' : ''), [item.id]);
      const reason = studied
        ? translate('Already read')
        : held
          ? translate('✓ In inventory')
          : found
            ? translate('Marked manually')
            : translate('To find');
      const origin =
        source === 'armor'
          ? translate('Calculator')
          : source === 'book'
            ? translate('Grimoires')
            : translate('Guide');
      element(text, 'div', origin + ' · ' + reason, 'faint');
      locations(row, item.id);
      if (source === 'armor') click(row, translate('Calculator'), () => openPage(0));
      if (source === 'list')
        click(row, translate('Remove'), () => {
          save(
            'gear',
            wanted.filter((x) => x !== item.id),
          );
          render();
        });
    }
  }

  missing.onchange = render;
  render();

  return watchInventory(render);
}

function inventorySignature() {
  return JSON.stringify([state.live?.quest?.items, state.live?.progress?.books]);
}

/**
 * @param {HTMLElement} root
 * @param {Actions} actions
 */
export function indexPage(root, { openPage }) {
  const head = element(root, 'div', '', 'labRow');
  const search = field(head, translate('Search '));
  search.type = 'search';
  search.placeholder = translate('Name in any game language');
  const category = field(head, translate('Category '), 'select');
  options(
    category,
    [
      ['armor', translate('Armor')],
      ['ring', translate('Rings')],
      ['elixir', translate('Elixirs')],
      ['charm', translate('Talismans')],
      ['artifact', translate('Artifacts')],
      ['effect', translate('Enhancements')],
      ['recipes', translate('Blacksmith plans')],
    ],
    'armor',
  );
  click(head, translate('Item list'), () => openPage(4));
  const count = element(head, 'span');
  const list = element(root, 'div', '', 'itemGrid');

  function render() {
    list.replaceChildren();
    const k = category.value;
    const data =
      k === 'armor'
        ? equipment.armor
        : k === 'recipes'
          ? equipment.recipes
          : equipment.items.filter((t) => t.category === k);
    const query = normalizeName(search.value.trim());
    for (const t of data) {
      if (!t.search?.includes(query)) continue;
      const card = element(list, 'div', '', 'subCard');
      decorate(element(card, 'b', t.name), [t.id]);
      if (k !== 'recipes' && planClass()) {
        const action = click(card, '', () => {
          /** @type {string[]} */
          const ids = read('gear', []);
          save('gear', ids.includes(t.id) ? ids.filter((id) => id !== t.id) : [...ids, t.id]);
          update();
        });
        action.dataset.want = t.id;

        function update() {
          const added = read('gear', []).includes(t.id);
          action.textContent = added ? translate('✓ On list') : translate('Add to list');
          action.setAttribute('aria-pressed', String(added));
        }

        update();
      }

      if (state.live?.quest?.items?.includes(t.id)) element(card, 'small', translate('✓ In inventory'));
      if ('kind' in t) {
        const spec = armorValues(t, 1);
        element(card, 'div', armorLabel(t).split(' · ').slice(1).join(' · '));
        element(card, 'small', translate('Defense on Tier I · ') + range(spec.defense));
        if (planClass())
          click(card, translate('Calculate'), () => {
            save('config', { ...read('config', emptyConfig()), armor: t.id });
            openPage(0);
          });
      } else if ('cost' in t) {
        element(
          card,
          'div',
          t.cost
            .map(
              ([id, n]) =>
                [
                  translate('Steel'),
                  translate('Bronze'),
                  translate('Chain'),
                  translate('Leather'),
                  translate('Fabric'),
                ][id] +
                ' × ' +
                n,
            )
            .join(' + '),
        );
        element(
          card,
          'small',
          t.armor
            .map((x) => [translate('Light'), translate('Medium'), translate('Heavy')][x - 10])
            .join(' / '),
        );
      } else {
        emphasize(element(card, 'div', t.text || t.id));
        locations(card, t.id);
      }
    }

    count.textContent = list.children.length + ' / ' + data.length;
  }

  category.onchange = render;
  search.oninput = render;
  render();

  return watchInventory(render);
}

/**
 * @param {HTMLElement} parent
 * @param {string} id
 */
function locations(parent, id) {
  if (state.veil) return;
  const step = steps[id];
  if (step !== undefined) click(parent, translate('Show on map'), () => visit(3, step));
  for (const point of itemContainers.get(id) ?? []) {
    click(
      parent,
      translate('Show container') + ' · ' + translate('Tier ') + (point[0] + 1),
      () => visitPoint(point),
      'itemMap',
    );
  }
}

/** @param {() => void} render */
function watchInventory(render) {
  let prev = inventorySignature();

  return () => {
    const next = inventorySignature();
    if (prev !== next) {
      prev = next;
      render();
    }
  };
}
