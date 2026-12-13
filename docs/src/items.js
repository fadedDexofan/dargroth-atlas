import { decorate } from './art.js';
import { normalizeName } from './item-search.js';
import { shoppingList } from './gear.js';
import { translate } from './language.js';
import { atlasState, standalone, planClass } from './ui.js';
import { equipment } from './catalog.js';
import { armorValues } from './mechanics.js';
import { read, save } from './storage.js';
import { emptyConfig } from './config.js';
import { element, click, field, range, armorLabel, options, visit } from './controls.js';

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
        'Live checks matching inventory items and target grimoires you have read. Mark other items manually.',
      ),
      'faint',
    );
  const list = element(root, 'div', '', 'gearList');

  function render() {
    list.replaceChildren();
    const wanted = read('gear', []),
      collected = read('collected', []);
    const rows = shoppingList(
      wanted,
      read('config', {}).armor,
      atlasState.bookWishes,
      collected,
      atlasState.live,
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
      const stage = bookSteps[item.id];
      if (stage !== undefined) click(row, translate('Show on map'), () => visit(3, stage));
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
  return JSON.stringify([atlasState.live?.quest?.items, atlasState.live?.progress?.books]);
}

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
      if (!t.search.includes(query)) continue;
      const card = element(list, 'div', '', 'subCard');
      decorate(element(card, 'b', t.name), [t.id]);
      if (k !== 'recipes' && planClass()) {
        const action = click(card, '', () => {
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

      if (atlasState.live?.quest?.items?.includes(t.id))
        element(card, 'small', translate('✓ In inventory'));
      if (k === 'armor') {
        const spec = armorValues(t, 1);
        element(card, 'div', armorLabel(t).split(' · ').slice(1).join(' · '));
        element(card, 'small', translate('Defense on Tier I · ') + range(spec.defense));
        if (planClass())
          click(card, translate('Calculate'), () => {
            save('config', { ...read('config', emptyConfig()), armor: t.id });
            openPage(0);
          });
      } else if (k === 'recipes') {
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
        element(card, 'div', t.text || t.id);
        const route = bookSteps[t.id];
        if (route !== undefined) click(card, translate('Show on map'), () => visit(3, route));
      }
    }

    count.textContent = list.children.length + ' / ' + data.length;
  }

  category.onchange = render;
  search.oninput = render;
  render();

  return watchInventory(render);
}

const bookSteps = {
  artifact_grimoire_song: 9,
  artifact_grimoire_voices: 10,
  artifact_grimoire_doors: 11,
  artifact_grimoire_dream: 12,
  artifact_grimoire_roots: 13,
};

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
