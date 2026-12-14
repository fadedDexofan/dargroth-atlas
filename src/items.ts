import type { LabActions as Actions } from './lab.js';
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
import {
  element,
  click,
  saveFeedback,
  field,
  range,
  armorDetails,
  armorLabel,
  options,
  visit,
  visitPoint,
} from './controls.js';

// Live updates replace the cards too. Prefer the same action, then the next
// enabled one in the list when a removal or "Missing only" hides the row.
function keepPosition(root: HTMLElement, list: HTMLElement, fallback: HTMLElement) {
  const top = root.scrollTop;
  const active = document.activeElement;
  if (!active || !list.contains(active))
    return () => {
      root.scrollTop = top;
    };
  const selector = active.matches('[data-gear]')
    ? '[data-gear]'
    : active.matches('[data-remove]')
      ? '[data-remove]'
      : 'button';
  const actions = () => Array.from(list.querySelectorAll<HTMLElement>(selector));
  const previous = actions();
  const index = previous.findIndex((node) => node === active);
  const identity = (node: Element) => node.closest('[data-item]')?.getAttribute('data-item');
  const id = identity(active);
  return () => {
    root.scrollTop = top;
    const next = actions();
    const same = next[index] && identity(next[index]) === id ? next[index] : next.find((node) => identity(node) === id);
    const ordered = [...next.slice(index), ...next.slice(0, index).reverse()];
    const target =
      same && !same.matches(':disabled') ? same : (ordered.find((node) => !node.matches(':disabled')) ?? fallback);
    target.focus({ preventScroll: true });
    if (target !== same) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
}

function identify(button: HTMLButtonElement, name: string) {
  button.setAttribute('aria-label', button.textContent + ' · ' + name);
  return button;
}

export function gearPage(root: HTMLElement, { openPage }: Actions) {
  if (!planClass()) {
    element(root, 'p', translate('Load a hero first.'));

    return;
  }

  const report = saveFeedback(root);
  const head = element(root, 'div', '', 'labRow itemFilters');
  const count = element(head, 'h3', '', 'itemCount');
  count.setAttribute('aria-live', 'polite');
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
      translate('Live ticks off items in your inventory and grimoires you’ve read. Check off the rest yourself.'),
      'faint',
    );
  const list = element(root, 'div', '', 'gearList');

  function render() {
    const restore = keepPosition(root, list, missing);
    list.replaceChildren();

    const wanted: string[] = read('gear', []);

    const collected: string[] = read('collected', []);
    const rows = shoppingList(
      wanted,
      read('config', emptyConfig()).armor,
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
      row.dataset.item = item.id;
      const name = 'kind' in item ? armorLabel(item) : item.name;
      const title = element(row, 'label', '', 'grow');
      const box = element(title, 'input');
      box.type = 'checkbox';
      box.checked = found;
      box.disabled = !!(held || studied);
      box.dataset.gear = item.id;
      box.onchange = () => {
        const next = box.checked ? [...collected, item.id] : collected.filter((x) => x !== item.id);
        if (report(save('collected', next))) render();
        else box.checked = !box.checked;
      };

      const text = element(title, 'div');
      const heading = element(text, 'b', item.name, 'kind' in item ? 'armorTitle' : '');
      if (found) heading.className += ' positive';
      decorate(heading, [item.key ?? item.id]);
      const reason = studied
        ? translate('Already read')
        : held
          ? translate('✓ In inventory')
          : found
            ? translate('Marked manually')
            : translate('To find');
      const origin =
        source === 'armor' ? translate('Calculator') : source === 'book' ? translate('Grimoires') : translate('Guide');
      element(text, 'div', origin + ' · ' + reason, 'faint');
      box.setAttribute('aria-label', name + ' · ' + origin + ' · ' + reason);
      locations(row, item.id, name);
      if (source === 'armor')
        identify(
          click(row, translate('Calculator'), () => openPage(0)),
          name,
        );
      if (source === 'list') {
        const remove = click(row, translate('Remove'), () => {
          if (
            report(
              save(
                'gear',
                wanted.filter((x) => x !== item.id),
              ),
            )
          )
            render();
        });
        identify(remove, name).dataset.remove = item.id;
      }
    }
    restore();
  }

  missing.onchange = render;
  render();

  return watchInventory(render);
}

function inventorySignature() {
  return JSON.stringify([
    atlasState.live?.progress?.class,
    atlasState.live?.quest?.items,
    atlasState.live?.progress?.books,
  ]);
}

export function indexPage(root: HTMLElement, { openPage }: Actions) {
  const report = saveFeedback(root);
  const head = element(root, 'div', '', 'labRow itemFilters');
  const search = field(head, translate('Search '));
  search.type = 'search';
  search.placeholder = translate('Any game language');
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
  const count = element(head, 'span', '', 'itemCount');
  count.setAttribute('role', 'status');
  const list = element(root, 'div', '', 'itemGrid');
  // Keep at most one category. Detach filtered cards so they stay out of
  // the tab order and result count, but retain their sprites and controls.
  type Card = { card: HTMLDivElement; update?: (added: boolean) => void };
  const cards = new Map<string, Card>();
  let empty: HTMLParagraphElement | undefined;

  function render(reset = false) {
    const restore = keepPosition(root, list, search);
    if (reset) {
      cards.clear();
      list.replaceChildren();
    }
    empty?.remove();
    empty = undefined;
    const k = category.value;
    const data =
      k === 'armor'
        ? equipment.armor
        : k === 'recipes'
          ? equipment.recipes
          : equipment.items.filter((t) => t.category === k);
    const query = normalizeName(search.value.trim());
    const planning = planClass();
    const wanted = new Set(planning ? read('gear', []) : []);
    let index = 0;
    for (const t of data) {
      const cached = cards.get(t.id);
      if (!t.search?.includes(query)) {
        cached?.card.remove();
        continue;
      }
      const card = cached?.card ?? element(list, 'div', '', 'kind' in t ? 'subCard armorCard' : 'subCard');
      const next = list.children[index++];
      if (next !== card) list.insertBefore(card, next ?? null);
      if (cached) {
        cached.update?.(wanted.has(t.id));
        continue;
      }
      const entry: Card = { card };
      cards.set(t.id, entry);
      card.dataset.item = t.id;
      decorate(element(card, 'b', t.name, 'kind' in t ? 'armorTitle' : ''), [t.key ?? t.id]);
      const stats = element(card, 'div', '', 'itemStats');
      if (atlasState.live?.quest?.items?.includes(t.id)) element(stats, 'small', translate('✓ In inventory'));
      let name = t.name;
      if ('kind' in t) {
        const spec = armorValues(t, 1);
        const details = armorDetails(t, spec.weight);
        name += ' · ' + details;
        element(stats, 'div', details);
        element(stats, 'small', translate('Defense on Tier I · ') + range(spec.defense));
      } else if ('cost' in t) {
        element(
          stats,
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
          stats,
          'small',
          t.armor.map((x) => [translate('Light'), translate('Medium'), translate('Heavy')][x - 10]).join(' / '),
        );
      } else if (t.text) {
        emphasize(element(stats, 'div', t.text));
      }
      if ('cost' in t) continue;
      const actions = element(card, 'div', '', 'itemActions');
      if (planning) {
        const action = click(actions, '', () => {
          const ids: string[] = read('gear', []);
          const added = !ids.includes(t.id);
          if (report(save('gear', added ? [...ids, t.id] : ids.filter((id) => id !== t.id)))) update(added);
        });
        action.dataset.want = t.id;

        function update(added: boolean) {
          if (action.getAttribute('aria-pressed') === String(added)) return;
          action.textContent = added ? translate('✓ On list') : translate('Add to list');
          action.setAttribute('aria-pressed', String(added));
          identify(action, name);
        }

        entry.update = update;
        update(wanted.has(t.id));
      }

      if ('kind' in t && planning)
        identify(
          click(actions, translate('Calculate'), () => {
            if (report(save('config', { ...read('config', emptyConfig()), armor: t.id }))) openPage(0);
          }),
          name,
        );
      if (!('kind' in t)) locations(actions, t.id, name);
    }

    count.textContent = list.children.length + ' / ' + data.length;
    if (!list.children.length)
      empty = element(list, 'p', translate('No matches. Try a different filter.'), 'itemEmpty');
    restore();
  }

  category.onchange = () => render(true);
  search.oninput = () => render();
  render();

  return watchInventory(() => render(true));
}

function locations(parent: HTMLElement, id: string, name: string) {
  if (atlasState.veil) return;
  const step = bookSteps[id];
  if (step !== undefined)
    identify(
      click(parent, translate('Show on map'), () => visit(3, step)),
      name,
    );
  for (const point of itemContainers.get(id) ?? []) {
    identify(
      click(
        parent,
        translate('Show container') + ' · ' + translate('Tier ') + (point[0] + 1),
        () => visitPoint(point),
        'itemMap',
      ),
      name,
    );
  }
}

function watchInventory(render: () => void) {
  let prev = inventorySignature();

  return () => {
    const next = inventorySignature();
    if (prev !== next) {
      prev = next;
      render();
    }
  };
}
