import { creatureId, creatureLocations, creatureStats, type LocationGroup } from './bestiary.js';
import { searchPlaces, type Place } from './places.js';
import { entry } from './entry.js';
import { markerPath } from './interiors.js';
import { initTabs } from './tabs.js';
import type { Profile } from './storage.js';
import type { Destination, Row } from './catalog.js';
import { emphasize } from './terms.js';
import { elevation } from './comparison.js';
import { decorate, describe } from './art.js';
import { normalizeName as norm } from './item-search.js';
import { translate } from './language.js';
import { $, standalone, atlasState, enabled, originalRoutes } from './ui.js';
import {
  contents,
  poi,
  notePoints,
  honors,
  creatures,
  creatureNames,
  archiveRows,
  groups,
  groupAvailable,
  itemLocations,
} from './catalog.js';
import { save, read } from './storage.js';
import { isLiveGroup, groundItems, containerLoot, liveCreatures, layerOrder } from './map-layers.js';
import { element as make, options, visitPoint, visitPlace } from './controls.js';

// Reuse the map artwork and localized letters. The adjacent name and
// metadata already describe the marker to assistive technology.
function resultMarker(point: Row) {
  const [, color, symbol] = entry(groups, point[0]);
  const path = markerPath(point);
  const icon = document.createElement('span');
  icon.className = 'resultMarker';
  icon.ariaHidden = 'true';
  icon.style.color = color;
  if (point[5]) icon.style.borderStyle = 'dashed';
  if (path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '-10 -10 20 20');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    icon.append(svg);
  } else icon.textContent = symbol;

  return icon;
}

// A complete key or note ID names a catalog item. Matching parts of
// editor names too would duplicate the quest action or a carrier's note.
function pickupLocations(query: string, kind: string) {
  if (kind && kind !== '11') return;
  if (atlasState.veil || !(query.startsWith('key_') || query.startsWith('note_'))) return;
  return itemLocations.get(query);
}

function initLibrary() {
  const box = $('library'),
    search = $('term'),
    type = $('kind'),
    filter = $('which'),
    list = $('libRows');
  // Backspace and clear can restore thousands of rows. Keep them only for
  // this visit, independent of how many static rows are currently visible.
  const staticResults = new Map<Row, HTMLElement>();
  let staticShown = 0;
  let previousSearch: { query: string; kind: string; tier: string } | undefined;
  const indexes = [new WeakMap<Row, string>(), new WeakMap<Row, string>()] as const;

  function searchText(point: Row) {
    const searchable = indexes[atlasState.veil ? 1 : 0];
    const live = isLiveGroup(point[0]);
    const cached = live ? undefined : searchable.get(point);
    if (cached !== undefined) return cached;
    const [j, , , , title, , , kind, object, id, meta] = point;
    const text = norm(
      [
        title,
        kind,
        object,
        id,
        entry(groups, j)[0],
        atlasState.veil ? null : meta?.hint,
        meta?.flag,
        atlasState.veil ? null : meta?.search,
      ].join(' '),
    );
    if (!live) searchable.set(point, text);

    return text;
  }

  let initialHint = '',
    journal = false,
    section = '',
    last = '',
    manualFound: Profile['archive'] = {};

  const kinds: Record<string, string> = {
    b: translate('Book'),
    n: translate('Note'),
    p: translate('Poems'),
  };
  const labels = [translate('Missing'), translate('Found'), translate('Read')];

  type CardState = { term: string; status: string; scroll: number };
  type Encounter = { group: LocationGroup; back: () => void };
  let encounter: Encounter | undefined;

  function openPoint(event: MouseEvent, target: Destination) {
    const opener = journal ? $('journalBtn') : $('directory');
    const origin = encounter;
    if (!origin || target[3] !== 22) return visitPoint(target, event, box, opener);
    const tier = filter.value;
    const scroll = list.scrollTop;
    visitPoint(target, event, box, $('journalBtn'), (bar) => {
      const resume = make(bar, 'button', '← ' + translate('Locations'), 'itemReturn');
      resume.ariaLabel = translate('Locations') + ' · ' + origin.group.name;
      resume.onclick = () => {
        if (atlasState.veil) return origin.back();
        openLib({ view: 'map', source: origin, tier });
        list.scrollTop = scroll;
        const button = list.querySelector<HTMLButtonElement>(
          '[data-entry="place:' + target[0] + ':' + CSS.escape(String(target[4])) + '"]',
        );
        (button ?? search).focus({ preventScroll: true });
        button?.scrollIntoView({ block: 'nearest' });
      };
    });
  }

  let locations: ReturnType<typeof creatureLocations> | undefined;
  const back = document.createElement('button');
  back.textContent = '← ' + translate('Bestiary');
  back.hidden = true;
  $('libTitle').after(back);

  function placeButton(parent: HTMLElement, group: LocationGroup) {
    const id = group.id;
    const label = locations?.cards.has(id) ? translate('Locations') : group.name;
    const button = make(parent, 'button', label + ' · ' + group.count + ' →', 'beastPlaces');
    button.dataset.entry = 'places:' + id;
    button.ariaLabel = [label, group.count, group.name === label ? '' : group.name].filter(Boolean).join(' · ');
    button.onclick = () => {
      const saved = { term: search.value, status: filter.value, scroll: list.scrollTop };
      const restoreCard = () => {
        openLib({ view: 'journal', card: saved });
        const button = list.querySelector<HTMLButtonElement>('button[data-entry="' + CSS.escape('places:' + id) + '"]');
        (button ?? search).focus({ preventScroll: true });
      };
      openLib({ view: 'map', source: { group, back: restoreCard } });
    };
  }

  function beastCard(
    row: HTMLElement,
    id: string,
    name: string,
    stats: ReturnType<typeof creatureStats>,
    group: LocationGroup | undefined,
  ) {
    row.className = 'beast';
    row.dataset.creature = id;
    const heading = make(row, 'h3', name);
    decorate(heading, [id]);
    const details = make(row, 'dl');
    for (const [title, value] of stats) {
      const part = make(details, 'div');
      make(part, 'dt', title);
      make(part, 'dd', value);
    }
    if (atlasState.veil) return;
    const footer = make(row, 'div', '', 'beastFoot');
    if (!group) {
      make(footer, 'span', translate('No verified map location.'));
      return;
    }
    placeButton(footer, group);
    for (const tier of group.inactiveTiers)
      make(
        footer,
        'span',
        translate('It’s unclear whether this creature appears on tier {tier}.').replace('{tier}', String(tier)),
      );
  }

  function mark(key: string, value: number | boolean) {
    const next = { ...manualFound, [key]: value };
    if (!save('archive', next)) {
      $('libInfo').textContent = translate(
        'Could not save this change. Check your browser storage settings or free up space.',
      );
      return;
    }
    manualFound = next;
    show(false);
  }

  function records(view: 'ach' | 'beasts', q: string, f: string) {
    const achievement = view === 'ach',
      items = achievement ? honors : creatures;
    if (!achievement && !atlasState.veil) locations ??= creatureLocations(poi);
    const observed = atlasState.live?.journal?.[view];
    const state = standalone || !!observed;
    let complete = 0,
      shown = 0;
    for (const [id, name, ...extra] of items) {
      const entry = observed?.[id],
        done = standalone ? !!manualFound[view + id] : !!entry?.[achievement ? 2 : 1];
      if (done) complete++;
      if (atlasState.veil && achievement && extra[1] && !done) continue;
      const key = String(id);
      const stats = achievement ? null : creatureStats(extra.map(Number), translate);
      const group = atlasState.veil ? undefined : locations?.cards.get(key);
      const searchable = stats ? [creatureNames.get(key), group?.family, ...stats.flat()] : [extra[0]];
      if ((f !== '' && (+f !== +done || !state)) || !norm([name, ...searchable, id].join(' ')).includes(q)) continue;
      const row = make(list, 'article', '');
      if (stats) beastCard(row, key, name, stats, group);
      else {
        const cell = make(row, 'div');
        make(cell, 'b', name + (extra[1] ? translate('  · Hidden') : ''));
        emphasize(make(cell, 'small', String(extra[0])));
      }
      let status = done ? translate('✓ Complete') : translate('Mark');
      if (!standalone) {
        if (!entry) status = state && !achievement ? translate('No record') : '—';
        else if (entry.length === 3)
          status = done
            ? translate('✓ Unlocked')
            : entry[1] > 1
              ? entry[0] + ' / ' + entry[1]
              : translate('In progress');
        else status = (done ? translate('✓ Studied · ') : '') + translate('Kills ') + entry[0];
      }

      const btn = make(row, standalone ? 'button' : 'span', status, done ? 'yes' : '');
      if (stats) row.querySelector('dl')?.before(btn);
      if (standalone) {
        btn.dataset.entry = view + id;
        btn.ariaLabel = status + ' · ' + name;
        btn.onclick = () => mark(view + id, !done);
      }

      shown++;
    }

    $('libInfo').textContent =
      (state ? translate('Completed ') + complete + translate(' of ') + items.length : translate('No game data')) +
      translate('  · Listed ') +
      shown;
    $('libHint').textContent = achievement
      ? translate('Includes hidden achievements. Unlocks apply across the game profile.')
      : translate('Health can vary during a run.');
    if (!achievement && !atlasState.veil && !f && locations) {
      const others = locations.others.filter((group) => norm(group.name).includes(q));
      if (others.length) {
        const more = make(list, 'div', '', 'otherCreatures');
        make(more, 'span', translate('Map locations without a bestiary entry'));
        for (const group of others) placeButton(more, group);
      }
    }
    if (!list.childElementCount) make(list, 'article', translate('No matches.'));
  }

  function show(reset = true, refreshLoot = false) {
    // A status change or a Live update rebuilds rows. Match the action by
    // identity, never by position: a different result can occupy that slot.
    const active = document.activeElement;
    const entry = !reset && active instanceof HTMLElement && list.contains(active) && active.dataset.entry;
    const scroll = reset ? 0 : list.scrollTop;
    renderRows(refreshLoot);
    list.scrollTop = scroll;
    if (entry) {
      const button = list.querySelector<HTMLButtonElement>('button[data-entry="' + CSS.escape(entry) + '"]');
      (button ?? search).focus({ preventScroll: true });
    }
  }

  function renderPlaces(matches: Place[]) {
    const section = document.createElement('section');
    section.className = 'placeResults';
    make(section, 'h3', translate('Places and route'));
    const limit = 3;
    for (const [i, place] of matches.entries()) {
      const { name, tier, step } = place;
      const order = step === null ? null : (atlasState.plan?.[tier]?.indexOf(step) ?? step);
      const detail = order === null ? translate('Place') : translate('Step') + ' ' + (order + 1);
      const subtitle = translate('Tier ') + (tier + 1) + ' · ' + detail;
      const action = make(section, 'button', '', 'placeMatch');
      make(action, 'b', name);
      make(action, 'small', subtitle);
      action.ariaLabel = [translate('Show on map'), name, subtitle].join(' · ');
      action.dataset.entry = 'landmark:' + tier + ':' + (step ?? name);
      action.hidden = i >= limit;
      action.onclick = () => visitPlace(place, box);
    }
    if (matches.length > limit) {
      const more = make(
        section,
        'button',
        translate('Show {count} more').replace('{count}', String(matches.length - limit)),
        'expandPlaces',
      );
      more.dataset.entry = 'expandPlaces';
      more.onclick = () => {
        const remaining = section.querySelectorAll<HTMLButtonElement>('.placeMatch[hidden]');
        for (const action of remaining) action.hidden = false;
        more.remove();
        remaining.item(0).focus();
      };
    }
    list.prepend(section);
  }

  function renderRows(refreshLoot: boolean) {
    const query = norm(search.value.trim()),
      k = section || type.value,
      f = filter.value;
    list.classList.toggle('bestiary', journal && k === 'beasts');
    // Extending a substring query can only remove static results. Leave
    // the survivors in place. Exact IDs can gain matches as the user types.
    const narrow =
      !journal &&
      !refreshLoot &&
      previousSearch?.kind === k &&
      previousSearch.tier === f &&
      !query.startsWith('#') &&
      !previousSearch.query.startsWith('#') &&
      !pickupLocations(previousSearch.query, k) &&
      query.includes(previousSearch.query);
    if (refreshLoot || narrow) {
      // Keep static search results and keyboard focus during Live updates.
      for (const row of list.querySelectorAll(
        `article[data-group="${groundItems}"], article[data-group="${containerLoot}"], article[data-group="${liveCreatures}"], article:not([data-group])`,
      ))
        row.remove();
    } else list.replaceChildren();
    const state = standalone ? manualFound : atlasState.live?.journal?.found;
    const summary = $('libInfo');
    if (journal && (k === 'ach' || k === 'beasts')) {
      records(k, query, f);

      return;
    }

    if (journal) {
      const exact = /^#\d+$/.test(query);
      const subset = archiveRows.filter(([key]) => !k || key[0] === k);
      const known = subset.filter(([key]) => state?.[key]).length,
        seen = subset.filter(([key]) => state?.[key] === 2).length;
      for (const [key, name, series, level] of subset) {
        const status = Number(state?.[key] || 0);
        if (f !== '' && (!state || status !== +f)) continue;
        if (exact ? key.slice(1) !== query.slice(1) : !norm([name, series, key].join(' ')).includes(query)) continue;
        const row = make(list, 'article', ''),
          cell = make(row, 'div', '');
        make(cell, 'b', name, 'bookName');
        make(
          cell,
          'small',
          [
            kinds[key.charAt(0)],
            series === kinds[key.charAt(0)] ? '' : series,
            level ? translate('Level ') + level : '',
            '#' + key.slice(1),
          ]
            .filter(Boolean)
            .join('  ·  '),
        );
        const point = notePoints.get(key);
        if (point && !atlasState.veil) {
          const locate = make(cell, 'button', translate('Show on map'), 'locateNote');
          locate.dataset.entry = 'locate:' + key;
          locate.ariaLabel = translate('Show on map') + ' · ' + name + ' · #' + key.slice(1);
          locate.onclick = (event) => openPoint(event, point);
        }

        const btn = make(row, standalone ? 'button' : 'span', state ? labels[status] : '—', status ? 'yes' : '');
        if (standalone) {
          btn.dataset.entry = key;
          btn.ariaLabel = btn.textContent + ' · ' + name + ' · #' + key.slice(1);
          btn.onclick = () => mark(key, (status + 1) % 3);
        }
      }

      summary.textContent =
        (state
          ? translate('Found ') + known + translate(' of ') + subset.length + translate('  · Read ') + seen
          : translate('No game data')) +
        translate('  · Listed ') +
        list.childElementCount;
      if (!list.childElementCount) make(list, 'article', translate('No matches.'));
    } else {
      $('libHint').textContent =
        k === 'scene'
          ? translate('These items come from the level files. The loot in your run may differ.')
          : initialHint;
      const liveRows = document.createDocumentFragment();
      if (!refreshLoot) {
        staticShown = 0;
        previousSearch = { query, kind: k, tier: f };
      }
      const allPlaces = k || encounter ? [] : searchPlaces(query, originalRoutes, translate, atlasState.veil);
      const places = f === '' ? allPlaces : allPlaces.filter(({ tier }) => tier === +f);
      const identifier = query.startsWith('#') ? query.slice(1).trim() : '';
      const destinations = pickupLocations(query, k);
      const matches = (point: Row, tier: number) => {
        if (encounter) return creatureId(point) === encounter.group.id;
        if (!query) return true;
        if (identifier)
          return (
            String(point[9]).toLowerCase() === identifier ||
            (point[10]?.aliasId !== undefined && String(point[10].aliasId) === identifier)
          );
        if (destinations && !isLiveGroup(point[0]))
          return destinations.some(([n, , , group, id]) => n === tier && group === point[0] && id === point[9]);
        return searchText(point).includes(query);
      };
      const included = (point: Row) => {
        const group = point[0];
        if (k === 'scene') return group === 7 && !!point[10]?.hint && !atlasState.veil;

        return (k === '' || group === +k) && groupAvailable(group, atlasState.veil);
      };
      let total = 0,
        chunk;
      for (const [n, tier] of poi.entries()) {
        if (f !== '' && n !== +f) continue;
        for (const point of tier) {
          const j = point[0];
          if (!included(point)) continue;
          total++;
          if (refreshLoot && !isLiveGroup(j)) continue;
          if (narrow && !isLiveGroup(j)) {
            const result = staticResults.get(point);
            if (result?.isConnected) {
              if (matches(point, n)) staticShown++;
              else result.remove();
            }
            continue;
          }
          if (!matches(point, n)) continue;
          // The browser can defer layout of distant groups without removing
          // searchable text, keyboard targets or variable-height translations.
          let parent: HTMLElement | DocumentFragment = liveRows;
          if (!isLiveGroup(j)) {
            if (!chunk || chunk.childElementCount === 32) chunk = make(list, 'div', '', 'mapResults');
            staticShown++;
            const match = staticResults.get(point);
            if (match) {
              chunk.append(match);
              continue;
            }

            parent = chunk;
          }

          const [, u, v, h, title, chance, active, , , id, meta] = point;
          const row = make(parent, 'article', '');
          row.append(resultMarker(point));
          const cell = make(row, 'div', '');
          const height = elevation(h, translate);
          row.dataset.group = String(j);
          if (!isLiveGroup(j)) staticResults.set(point, row);
          const level = translate('Tier ') + (n + 1);
          const position = [level, height].filter(Boolean).join(' · ');
          const details =
            j === 22 ? 'X\u00a0' + u + ' · Z\u00a0' + v : isLiveGroup(j) ? meta?.flag : entry(groups, j)[0];
          const size = !atlasState.veil && meta?.sizeLabel;
          const inactiveCreature = j === 22 && !active;
          const status = !active
            ? translate(j === 22 ? 'Initially inactive' : 'May be absent')
            : !encounter && (chance || j === 15)
              ? translate('Possible location')
              : '';
          // The selected name and uncertainty already head the list of encounters.
          make(cell, 'b', encounter ? position : title);
          const metadata = make(
            cell,
            'small',
            [
              encounter ? '' : position,
              details,
              size,
              '#' + id,
              !isLiveGroup(j) && meta?.flag,
              !inactiveCreature && status,
            ]
              .filter(Boolean)
              .join(j === 22 ? '\u00a0· ' : ' · '),
          );
          if (inactiveCreature) metadata.append(document.createElement('br'), status);
          if (!atlasState.veil && (j === 7 || j === containerLoot) && meta?.hint)
            describe(make(row, 'span', '', 'resultStock'), '', contents(meta, j === containerLoot), true);
          const action = translate('Show on map');
          const locate = make(row, 'button', action);
          locate.ariaLabel = action + ' · ' + title + ' · ' + translate('Tier ') + (n + 1) + ' · #' + id;
          if (size) locate.ariaLabel += ' · ' + size;
          if (inactiveCreature) locate.ariaLabel += ' · ' + status;
          if (isLiveGroup(j)) locate.dataset.entry = n + ':' + j + ':' + id;
          if (j === 22) locate.dataset.entry = 'place:' + n + ':' + id;
          locate.onclick = (event) => openPoint(event, [n, u, v, j, id]);
        }
      }

      if (narrow) {
        for (const batch of list.querySelectorAll<HTMLElement>('.mapResults')) {
          if (!batch.childElementCount) batch.remove();
          else batch.style.containIntrinsicBlockSize = batch.childElementCount * 69 + 'px';
        }
      }
      const shown = staticShown + liveRows.childElementCount + places.length;
      // Live rows belong below the place results. Moving a focused section
      // through prepend would blur its button even if we restored focus.
      const first = list.firstElementChild;
      const landmarks = first?.classList.contains('placeResults') ? first : null;
      if (refreshLoot && landmarks) landmarks.after(liveRows);
      else {
        landmarks?.remove();
        list.prepend(liveRows);
        if (places.length) renderPlaces(places);
      }
      // Avoid announcing the same result count after every Live refresh.
      const count =
        encounter && f === ''
          ? translate('Possible locations') + ' · ' + shown
          : places.length
            ? translate('Found ') + shown
            : translate('Showing ') + shown + translate(' of ') + (encounter?.group.count ?? total);
      if (summary.textContent !== count) summary.textContent = count;
      if (
        !shown &&
        f !== '' &&
        (allPlaces.length ||
          poi.some((tier, n) => n !== +f && tier.some((point) => included(point) && matches(point, n))))
      ) {
        const empty = make(list, 'article', '', 'searchEmpty');
        make(empty, 'b', translate('No matches on this tier.'));
        const expand = make(empty, 'button', translate('Search all tiers'), 'expandSearch');
        expand.dataset.entry = 'expandSearch';
        expand.onclick = () => {
          filter.value = '';
          show();
          search.focus();
        };
      }
    }

    if (!list.childElementCount) {
      const disabled = !journal && isLiveGroup(+k) && !enabled.has(+k);
      make(
        list,
        'article',
        disabled
          ? translate('Enable this Live layer in Map layers to search it.')
          : translate('No matches. Try a different filter.'),
      );
    }
  }

  function openLib(state: { view: 'journal'; card?: CardState } | { view: 'map'; source?: Encounter; tier?: string }) {
    const view = state.view === 'journal';
    const card = view ? state.card : undefined;
    const source = view ? undefined : state.source;
    encounter = source;
    back.hidden = !source;
    back.onclick = source?.back ?? null;
    staticResults.clear();
    previousSearch = undefined;
    journal = view;
    section = card ? 'beasts' : '';
    box.classList.toggle('mapSearch', !view);
    search.value = card?.term ?? source?.group.name ?? '';
    manualFound = read('archive', {});
    last = '';
    $('libTitle').textContent = view
      ? translate('Collections')
      : source
        ? translate('Locations')
        : translate('Map search');
    $('libHint').textContent = view
      ? (standalone ? translate('Select the status to change it. ') : translate('Statuses come from inventory. ')) +
        translate('Some entries appear at random.')
      : source
        ? translate('Encounters vary by run. Edit the name to switch to map search and find related creatures.')
        : translate('Use # before a number for an exact match. Press Enter to open a single result.');
    options(
      type,
      view
        ? [
            ['', translate('All texts')],
            ['b', translate('Books')],
            ['n', translate('Notes')],
            ['p', translate('Poems')],
          ]
        : [
            ['', translate('All types')],
            ...(atlasState.veil ? [] : ([['scene', translate('Scene items')]] as const)),
            ...layerOrder
              .filter((j) => groupAvailable(j, atlasState.veil))
              .map((j) => [j, entry(groups, j)[0]] as const),
          ],
    );
    if (!view) {
      options(
        filter,
        [['', translate('All tiers')], ...[0, 1, 2, 3].map((n) => [n, translate('Tier ') + (n + 1)] as const)],
        source ? (state.tier ?? '') : String(atlasState.tier),
      );
      if (source) type.value = '22';
    }
    initialHint = $('libHint').textContent ?? '';
    controls.hidden = !view;
    if (!view) selectTab(null);
    changeSection(card?.status);
    if (!box.open) box.showModal();
    if (card) list.scrollTop = card.scroll;
    search.focus();
  }

  box.addEventListener('close', () => {
    if (box.open || journal) return;
    staticResults.clear();
    previousSearch = undefined;
    list.replaceChildren();
    search.value = '';
  });
  window.addEventListener('atlas-loot', () => {
    if (box.open && !journal) show(false, true);
  });
  setInterval(() => {
    if (!standalone && box.open && journal) {
      const key = JSON.stringify([atlasState.profile, atlasState.live?.journal]);
      if (key !== last) {
        last = key;
        show(false);
      }
    }
  }, 650);
  $('directory').onclick = () => openLib({ view: 'map' });
  $('journalBtn').onclick = () => openLib({ view: 'journal' });
  $('libClose').onclick = () => box.close();
  const controls = $('libSections');
  for (const [key, label] of [
    ['', translate('Texts')],
    ['ach', translate('Achievements')],
    ['beasts', translate('Bestiary')],
  ] as const) {
    const tab = make(controls, 'button', label);
    tab.onclick = () => {
      if (tab.getAttribute('aria-selected') === 'true') return;
      section = key;
      type.value = '';
      search.value = '';
      changeSection();
    };
  }

  const selectTab = initTabs(controls, list);

  function changeSection(status?: string) {
    type.hidden = !!section;
    if (journal) {
      const rec = !!section;
      options(
        filter,
        rec
          ? [
              ['', translate('All statuses')],
              ['1', translate('Done')],
              ['0', translate('Remaining')],
            ]
          : [['', translate('All statuses')], ...labels.map((l, j) => [j, l] as const)],
        status,
      );
      $('libHint').textContent = initialHint;
      selectTab(rec ? (section === 'ach' ? 1 : 2) : 0);
    }

    show();
  }

  search.onkeydown = (event) => {
    // Some browsers end composition before dispatching the final IME keydown.
    if (
      journal ||
      event.key !== 'Enter' ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !search.value.trim()
    )
      return;
    const actions = list.querySelectorAll<HTMLButtonElement>('article[data-group] > button, .placeMatch');
    if (actions.length === 1) {
      event.preventDefault();
      actions.item(0).click();
    }
  };

  // Type and status are independent filters. Only a section switch needs new statuses.
  filter.onchange = () => show();
  search.oninput = type.onchange = () => {
    if (encounter) {
      encounter = undefined;
      previousSearch = undefined;
      staticResults.clear();
      $('libTitle').textContent = translate('Map search');
      initialHint = translate('Use # before a number for an exact match. Press Enter to open a single result.');
    }
    show();
  };
}

export { initLibrary };
