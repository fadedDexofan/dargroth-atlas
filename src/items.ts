import type { LabActions as Actions } from './lab.js';
import { emphasize } from './terms.js';
import { bookSteps } from './story.js';
import { decorate } from './art.js';
import { normalizeName } from './item-search.js';
import { shoppingList } from './gear.js';
import { translate } from './language.js';
import { itemCategory, itemGuide, itemMeasures } from './item-guide.js';
import { $, atlasState, standalone, planClass } from './ui.js';
import { equipment, extraItems, itemLocations, possibleContainers, poi, type Destination } from './catalog.js';
import { armorValues } from './mechanics.js';
import { read, save } from './storage.js';
import { emptyConfig } from './config.js';
import {
  element,
  click,
  saveFeedback,
  field,
  fmt,
  range,
  armorDetails,
  options,
  visit,
  visitPoint,
} from './controls.js';

const guide = itemGuide(equipment, extraItems);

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
    : active.matches('.itemMap')
      ? '.itemMap'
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

export function gearPage(root: HTMLElement, context: Actions) {
  const { openPage, items } = context;
  if (!planClass()) {
    element(root, 'p', translate('Load a hero first.'));

    return;
  }

  const report = saveFeedback(root);
  const head = element(root, 'div', '', 'labRow itemFilters');
  const count = element(head, 'h3', '', 'itemCount');
  count.setAttribute('aria-live', 'polite');
  const filter = element(head, 'label', translate('Missing only'));
  const missing = element(filter, 'input');
  missing.type = 'checkbox';
  missing.checked = items.missingOnly;
  const browse = click(head, translate('Browse items'), () => openPage(2), 'primary');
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
      translate('Live checks off items it recognizes and grimoires you’ve read. Mark the rest yourself.'),
      'faint',
    );
  const list = element(root, 'div', '', 'gearList');

  function render() {
    const wanted: string[] = read('gear', []);

    const collected: string[] = read('collected', []);
    const rows = shoppingList(
      wanted,
      read('config', emptyConfig()).armor,
      atlasState.bookWishes,
      collected,
      atlasState.live,
    );
    const restore = keepPosition(root, list, rows.length ? missing : browse);
    list.replaceChildren();
    const left = rows.filter((r) => !r.found).length;
    filter.hidden = rows.length === 0;
    count.textContent = rows.length
      ? translate('Still needed') + ' · ' + left + ' / ' + rows.length
      : translate('No items on this list yet.');
    if (rows.length && !left) element(list, 'p', translate('Everything collected!'), 'positive');
    for (const { item, found, held, read: studied, source } of rows) {
      if (missing.checked && found) continue;
      const row = element(list, 'div', '', 'subCard labRow');
      row.dataset.item = item.id;
      const detail =
        'kind' in item
          ? armorDetails(item, armorValues(item, 1).weight)
          : guide.duplicates.has(item.name)
            ? item.id
            : '';
      const name = detail ? item.name + ' · ' + detail : item.name;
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
      const heading = element(text, 'b', item.name, 'kind' in item ? 'armorTitle' : 'itemTitle');
      if (found) heading.className += ' positive';
      decorate(heading, [item.key ?? item.id]);
      if (detail) element(text, 'div', detail, 'gearDetail');
      const note = studied
        ? translate('Already read')
        : held
          ? translate('✓ In inventory')
          : source === 'armor'
            ? translate('Selected in the calculator')
            : source === 'book'
              ? translate('From your grimoire choices')
              : '';
      if (note) element(text, 'div', note, 'faint');
      box.setAttribute('aria-label', note ? name + ' · ' + note : name);
      locations(row, item.id, name, context, 4);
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

  missing.onchange = () => {
    items.missingOnly = missing.checked;
    render();
  };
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

export function indexPage(root: HTMLElement, context: Actions) {
  const { openPage, items } = context;
  const report = saveFeedback(root);
  const head = element(root, 'div', '', 'labRow itemFilters');
  const search = field(head, translate('Search '));
  search.type = 'search';
  search.name = 'item';
  search.autocomplete = 'off';
  search.placeholder = translate('Any game language');
  const category = field(head, translate('Category '), 'select');
  const categories = new Map([
    ['all', translate('All items')],
    ['armor', translate('Armor')],
    ['weapon', translate('Weapons and bolts')],
    ['shield', translate('Shields')],
    ['ring', translate('Rings')],
    ['elixir', translate('Elixirs')],
    ['charm', translate('Talismans')],
    ['artifact', translate('Artifacts')],
    ['light', translate('Lanterns')],
    ['key', translate('Keys')],
    ['tool', translate('Tools and traps')],
    ['supply', translate('Supplies')],
    ['reading', translate('Books and notes')],
    ['effect', translate('Enhancements')],
    ['recipes', translate('Blacksmith plans')],
    ['other', translate('Other')],
  ]);
  options(category, [...categories], items.category);
  search.value = items.query;
  const count = element(head, 'span', '', 'itemCount');
  count.setAttribute('role', 'status');
  const all = click(
    head,
    '',
    () => {
      category.value = 'all';
      render(true);
      search.focus({ preventScroll: true });
    },
    'itemWiden',
  );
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
    items.category = k;
    items.query = search.value;
    list.dataset.category = k;
    const data = guide.groups.get(k) ?? [];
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
      decorate(element(card, 'b', t.name, 'kind' in t ? 'armorTitle' : 'itemTitle'), [t.key ?? t.id]);
      const stats = element(card, 'div', '', 'itemStats');
      if (atlasState.live?.quest?.items?.includes(t.id)) element(stats, 'small', translate('✓ In inventory'));
      let name = t.name;
      const type = itemCategory(t);
      if (k === 'all') element(stats, 'small', categories.get(type), 'itemType');
      if (!('kind' in t) && guide.duplicates.has(t.name)) {
        name += ' · ' + t.id;
        element(stats, 'code', t.id, 'itemKey');
      }
      const plan = guide.plans.get(t.id);
      if ('kind' in t) {
        const spec = armorValues(t, 1);
        const details = armorDetails(t, spec.weight);
        name += ' · ' + details;
        element(stats, 'div', details);
        element(stats, 'small', translate('Defense on Tier I · ') + range(spec.defense));
      } else if (plan) {
        element(
          stats,
          'div',
          plan.cost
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
          plan.armor.map((x) => [translate('Light'), translate('Medium'), translate('Heavy')][x - 10]).join(' / '),
        );
      } else if (t.text) {
        emphasize(element(stats, 'div', t.text));
      }
      const measures = itemMeasures(t.id);
      if (measures) {
        element(
          stats,
          'div',
          translate('Weight') + ' ' + fmt(measures.weight) + ' · ' + translate('Size') + ' ' + measures.size,
        );
      }
      if (type === 'effect') continue;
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
      if (!('kind' in t)) locations(actions, t.id, name, context, 2);
    }

    count.textContent = list.children.length + ' / ' + data.length;
    const total = query && k !== 'all' ? guide.items.filter((item) => item.search?.includes(query)).length : 0;
    all.hidden = total <= list.children.length;
    if (!all.hidden) all.textContent = translate('Search all items') + ' · ' + total;
    if (!list.children.length)
      empty = element(
        list,
        'p',
        all.hidden ? translate('No matches. Try a different filter.') : translate('No matches in this category.'),
        'itemEmpty',
      );
    restore();
  }

  category.onchange = () => render(true);
  search.oninput = () => render();
  render();

  return watchInventory(() => render(true));
}

function possibleLoot([, , , group, id]: Destination) {
  return group === 22 || (group === 7 && possibleContainers.has(id));
}

function locations(parent: HTMLElement, id: string, name: string, context: Actions, page: 2 | 4) {
  if (atlasState.veil) return;
  const step = bookSteps[id];
  if (step !== undefined)
    identify(
      click(parent, translate('Show on map'), () => visit(3, step)),
      name,
    );
  const points = itemLocations.get(id);
  if (!points?.length) return;
  const [first] = points;
  if (!first) return;
  const multiple = points.length > 1;
  const label = multiple
    ? translate('Locations') + ' · ' + points.length
    : possibleLoot(first)
      ? translate('Possible loot')
      : translate('On map') + ' · ' + (first[0] + 1);
  const button = identify(
    click(
      parent,
      label,
      (event) => {
        const source = {
          id,
          name,
          page,
          openPage: context.openPage,
          items: { ...context.items },
          top: $('labBody').scrollTop,
        };
        if (!multiple) return visitItem(first, event, source);
        openLocations(source, points);
      },
      'itemMap',
    ),
    name,
  );
  if (multiple) button.setAttribute('aria-haspopup', 'dialog');
}

type ItemSource = Pick<Actions, 'openPage' | 'items'> & { id: string; name: string; page: 2 | 4; top: number };

function visitItem(
  point: Destination,
  event: MouseEvent,
  source: ItemSource,
  places?: { points: Destination[]; top: number },
) {
  // Rebuild from the current inventory. A Live pickup may have removed this
  // item from "Missing only" while the player was looking at the map.
  function resume() {
    source.openPage(source.page, null, source.items);
    const body = $('labBody');
    body.scrollTop = source.top;
    const button = body.querySelector<HTMLButtonElement>('[data-item="' + CSS.escape(source.id) + '"] .itemMap');
    if (!button) {
      body.querySelector<HTMLElement>('.itemFilters label:not([hidden]) input,.itemFilters button')?.focus();
      return;
    }
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
    if (places) openLocations(source, places.points, point, places.top);
  }

  const label = places ? translate('Locations') : source.page === 4 ? translate('Item list') : translate('Items');
  visitPoint(point, event, $('lab'), $('labButton'), (bar) => {
    identify(click(bar, '← ' + label, resume, 'itemReturn'), source.name);
  });
}

function openLocations(source: ItemSource, points: Destination[], selected?: Destination, top = 0) {
  const dialog = $('itemPlaces');
  const body = $('placeRows');
  $('itemPlacesTitle').textContent = source.name;
  let target: HTMLButtonElement | undefined;
  body.replaceChildren();
  let previous = -1;
  for (const point of points) {
    const [tier, x, z, group, id] = point;
    const tierName = translate('Tier ') + (tier + 1);
    if (previous !== tier) {
      element(body, 'h3', tierName);
      previous = tier;
    }
    const row = poi[tier]?.find((candidate) => candidate[0] === group && candidate[9] === id);
    const prefix = translate('Note') + ' · ';
    const title =
      row?.[7] === 'Note' && row[4].startsWith(prefix) ? row[4].slice(prefix.length) : (row?.[4] ?? source.name);
    const destination = click(
      body,
      '',
      (event) => {
        const scroll = body.scrollTop;
        dialog.close();
        visitItem(point, event, source, { points, top: scroll });
      },
      'placeRow',
    );
    if (point === selected) {
      destination.setAttribute('aria-current', 'location');
      target = destination;
    }
    const hint = possibleLoot(point) ? translate('Possible loot') : group === 11 ? row?.[10]?.hint : '';
    const heading = [row?.[10]?.recordTitle, title, hint].filter(Boolean).join(' · ');
    element(destination, 'b', heading);
    element(destination, 'span', 'X ' + x + ' · Z ' + z);
    element(destination, 'small', '#' + id);
    destination.ariaLabel = translate('Show on map') + ' · ' + tierName + ' · ' + heading + ' · #' + id;
  }
  dialog.showModal();
  body.scrollTop = top;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'nearest' });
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
