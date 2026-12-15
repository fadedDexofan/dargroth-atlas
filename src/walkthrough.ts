import { entry } from './entry.js';
import type { LabActions } from './lab.js';
import type { Profile } from './storage.js';
import { emphasize } from './terms.js';
import { translate } from './language.js';
import { atlasState, standalone, originalRoutes } from './ui.js';
import { branches, branchKey, checkTexts, questFacts } from './story.js';
import { archiveRows, notePoints } from './catalog.js';
import { read, save, finished } from './storage.js';
import { beforeStep, storyHint, toggleDone } from './route.js';
import { element, click, field, options, saveFeedback, visit, visitPoint } from './controls.js';

const textNames = new Map(archiveRows.map(([key, name]) => [key, name]));
const textStatus = [translate('Missing'), translate('Found'), translate('Read')];

function renderConditions(
  container: HTMLElement,
  id: string,
  found: Profile['archive'] | null | undefined,
  report: ReturnType<typeof saveFeedback>,
) {
  const checks = checkTexts(id, found);
  for (const { title, ids, threshold, target } of checks) {
    const group = element(container, 'section', '', 'textCheck');

    function refresh() {
      const current = checkTexts(id, found).find((c) => c.title === title);
      if (!current) throw Error('Missing text check ' + id);
      heading.textContent =
        (current.complete ? '✓ ' : '') +
        translate(title) +
        ' · ' +
        (current.count === null ? '—' : Math.min(current.count, target) + ' / ' + target);
      emphasize(heading);
      group.classList.toggle('satisfied', !!current.complete);
    }

    const heading = element(group, 'b');

    refresh();
    const first = ids[0];
    const commonName = first === undefined ? undefined : textNames.get(first);
    const shared = commonName !== undefined && ids.length > 1 && ids.every((key) => textNames.get(key) === commonName);
    const entries = shared ? element(group, 'details', '', 'diaryPages') : group;
    if (shared) element(entries, 'summary', commonName + ' · ' + ids.length, 'bookName');
    for (const key of ids) {
      const row = element(entries, 'div', '', 'textEntry');
      const label = shared ? translate('Note') + ' #' + key.slice(1) : textNames.get(key);
      const titleNode = element(row, 'span', label);
      titleNode.title = key;
      titleNode.className = 'bookName';
      const actions = element(row, 'div', '', 'entryActions');
      const point = notePoints.get(key);
      if (point && !atlasState.veil) {
        const link = click(actions, translate('Locate entry'), (event) => visitPoint(point, event), 'noteMap');
        link.ariaLabel = translate('Locate entry') + ' · ' + label;
      }

      const state = element(actions, standalone ? 'button' : 'span');
      state.dataset.entry = key;
      const show = () => {
        const value = Number(found?.[key] ?? 0);
        state.textContent = (found && textStatus[value]) || '—';
        state.classList.toggle('positive', !!found && value >= threshold);
        if (standalone) {
          state.title = translate('Next status') + ' · ' + textStatus[(value + 1) % textStatus.length];
          state.setAttribute('aria-label', label + ' · ' + state.textContent);
        }
      };

      show();
      if (standalone && found)
        state.onclick = () => {
          const next = (Number(found[key] || 0) + 1) % 3;
          if (!report(save('archive', { ...found, [key]: next }))) return;
          found[key] = next;
          // A note can be referenced by several stages. Keep them in sync without moving focus.
          for (const sibling of container.closest('#labBody')?.querySelectorAll('[data-entry="' + key + '"]') ?? []) {
            if (sibling !== state) sibling.dispatchEvent(new Event('archive-changed'));
          }

          show();
          refresh();
        };

      state.addEventListener('archive-changed', () => {
        show();
        refresh();
      });
    }
  }

  if (!standalone) {
    for (const [label, value] of questFacts(id, atlasState.live)) {
      const line = element(container, 'div', '', 'textEntry');
      element(line, 'span', translate(label));
      element(line, 'b', value === null ? '—' : value ? translate('Yes') : translate('No'), value ? 'positive' : '');
    }
  }
}

export function storyPage(root: HTMLElement, { selected }: LabActions) {
  const head = element(root, 'div', '', 'labRow');
  const report = saveFeedback(root);
  const floor = field(head, translate('Tier '), 'select');
  options(
    floor,
    originalRoutes.map((_, n) => [n, n + 1]),
    atlasState.tier,
  );
  const recommend = click(head, translate('Next objective'), () => {}, 'primary');
  const help = element(root, 'details', '', 'stageHelp');
  element(help, 'summary', translate('How to follow the route'));
  element(
    help,
    'p',
    translate(
      'Next objective follows your route and the prerequisites you’ve checked off on this tier. Atlas can’t tell what’s in your journal or which doors are open.',
    ),
    'faint',
  );
  element(
    help,
    'p',
    standalone
      ? translate('Tap a journal entry’s status to update it here and in Collections. Check off the step separately.')
      : translate('Game data updates automatically. A dash means data is unavailable.'),
    'faint',
  );
  const list = element(root, 'div');

  const cards: Map<string, HTMLDetailsElement> = new Map();
  let signature = '';

  function render(keep = false, restoreMark?: string) {
    let markTarget: HTMLButtonElement | undefined;
    const n = +floor.value;
    const steps = entry(originalRoutes, n);
    const order = atlasState.plan?.[n] || steps.map((_, j) => j);

    const pending = (j: number) => (beforeStep[n + '_' + j] || []).filter((p) => !finished(n + '_' + p));
    const next = order.find((j) => !finished(n + '_' + j) && !pending(j).length);
    const saved = new Map<string, boolean>();
    if (keep) for (const [id, card] of cards) saved.set(id, card.open);
    const scroll = root.scrollTop;
    const expanded =
      keep && list.querySelector('.diaryPages[open]')?.closest('[data-stage]')?.getAttribute('data-stage');
    list.replaceChildren();
    cards.clear();
    recommend.disabled = next === undefined;
    recommend.onclick = next === undefined ? null : () => visit(n, next);
    const found = standalone ? read('archive', {}) : atlasState.live?.journal?.found;
    for (const [ix, j] of order.entries()) {
      const id = n + '_' + j,
        step = entry(steps, j),
        done = finished(id);
      if (atlasState.veil && !done && next !== j && selected !== id) continue;
      const stage = element(list, 'section', '', 'subCard stage');
      stage.dataset.stage = id;
      const card = element(stage, 'details');
      cards.set(id, card);
      stage.classList.toggle('priority', next === j);
      element(card, 'summary', (done ? '✓ ' : next === j ? '◆ ' : '') + (ix + 1) + ' · ' + step[2]);
      card.open = saved.get(id) ?? (selected ? selected === id : next === j);
      const needs = beforeStep[id] || [];
      if (needs.length) {
        const group = element(card, 'div', '', 'labRow requirements');
        element(group, 'small', translate('First'));
        for (const m of needs) {
          const complete = finished(n + '_' + m);
          const number = order.indexOf(m) + 1;
          if (atlasState.veil && !complete) {
            element(group, 'span', number + ' · •••');
            continue;
          }

          const label = (complete ? '✓ ' : '') + number + ' · ' + entry(steps, m)[2];
          const button = click(group, label, () => visit(n, m), 'requiredStep');
          button.ariaLabel = translate('Show on map') + ' · ' + label;
        }
      }

      emphasize(element(card, 'p', step[4]));
      const hint = storyHint(id);
      if (hint) emphasize(element(card, 'p', hint, 'faint'));
      renderConditions(card, id, found, report);
      if (expanded === id) {
        const pages = card.querySelector('.diaryPages');
        if (pages instanceof HTMLDetailsElement) pages.open = true;
      }

      if (branches[id]) {
        const box = element(card, 'section', '', 'branches');
        const actual = standalone ? read('outcomes', {})[id] : atlasState.live?.quest?.[branchKey(id)];

        function chooseOutcome(choice?: string) {
          const outcomes = read('outcomes', {});
          const previous = outcomes[id];
          if (choice === undefined) delete outcomes[id];
          else outcomes[id] = choice;
          // The browser has already changed the group by the time change fires.
          const checked = report(save('outcomes', outcomes)) ? choice : previous;
          for (const radio of box.querySelectorAll('input')) radio.checked = radio.value === checked;
        }

        element(box, 'h4', translate('Dialogue outcome'));
        if (!standalone && !actual) element(box, 'small', translate('No confirmed outcome'));
        for (const [key, label, clue] of branches[id]) {
          const branch = element(box, 'div', '', 'branch');
          if (standalone) {
            const name = element(branch, 'label');
            const radio = element(name, 'input');
            radio.type = 'radio';
            radio.name = 'outcome-' + id;
            radio.value = key;
            radio.checked = actual === key;
            radio.onchange = () => chooseOutcome(key);

            element(name, 'b', translate(label));
          } else
            element(branch, 'b', (actual === key ? '✓ ' : '') + translate(label), actual === key ? 'positive' : '');
          emphasize(element(branch, 'div', translate(clue), 'faint'));
        }

        if (standalone) click(box, translate('Clear outcome'), () => chooseOutcome());
      }

      const actions = element(stage, 'div', '', 'stageActions');
      const link = click(actions, translate('Show on map'), () => visit(n, j), 'stageMap');
      link.ariaLabel = translate('Show on map') + ' · ' + step[2];
      if (atlasState.automatic[id]) element(actions, 'small', translate('✓ Game'), 'positive');
      else if (standalone || atlasState.live) {
        const mark = click(
          actions,
          done ? translate('Mark incomplete') : translate('Complete step'),
          () => {
            const focused = document.activeElement === mark;
            if (!report(toggleDone(id))) return;
            render(true, focused ? id : undefined);
          },
          'stageMark',
        );
        mark.ariaLabel = mark.textContent + ' · ' + step[2];
        mark.setAttribute('aria-pressed', String(done));
        if (restoreMark === id) markTarget = mark;
      }
    }

    root.scrollTop = keep ? scroll : 0;
    // Unmarking a step can hide it again when spoilers are off.
    if (restoreMark) (markTarget ?? floor).focus();
    if (!keep && selected) {
      const current = cards.get(selected);
      current?.parentElement?.scrollIntoView({ block: 'start' });
      current?.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  floor.onchange = () => {
    selected = null;
    render();
  };

  const hash = () =>
    JSON.stringify([
      atlasState.lastEvent,
      atlasState.live?.progress?.traits?.filter((t) => t.negative && t.state === 'owned').map((t) => t.id),
    ]);
  signature = hash();
  render();

  return () => {
    const key = hash();
    if (key !== signature) {
      signature = key;
      render(true);
    }
  };
}
