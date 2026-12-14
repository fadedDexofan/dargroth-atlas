import { translate } from './language.js';
import { atlasState, standalone, originalRoutes } from './ui.js';
import { branches, branchKey, checkTexts, questFacts } from './story.js';
import { archiveRows, notePoints } from './catalog.js';
import { read, save, finished } from './storage.js';
import { beforeStep, storyHint, routeUI } from './route.js';
import { element, click, field, options, visit, visitPoint } from './controls.js';

const textNames = new Map(archiveRows.map(([key, name]) => [key, name]));
const textStatus = [translate('Missing'), translate('Found'), translate('Read')];

function renderConditions(container, id, found) {
  const checks = checkTexts(id, found);
  for (const { title, ids, threshold, target } of checks) {
    const group = element(container, 'section', '', 'textCheck');

    function refresh() {
      const current = checkTexts(id, found).find((c) => c.title === title);
      heading.textContent =
        (current.complete ? '✓ ' : '') +
        translate(title) +
        ' · ' +
        (current.count === null ? '—' : Math.min(current.count, target) + ' / ' + target);
      group.classList.toggle('satisfied', !!current.complete);
    }

    const heading = element(group, 'b');

    refresh();
    for (const key of ids) {
      const row = element(group, 'div', '', 'textEntry');
      const titleNode = element(row, 'span', textNames.get(key));
      titleNode.title = key;
      const point = notePoints.get(key);
      if (point && !atlasState.veil) {
        const link = click(titleNode, translate('Show on map'), () => visitPoint(point), 'noteMap');
        link.ariaLabel = translate('Show on map') + ' · ' + textNames.get(key);
      }

      const state = element(row, standalone ? 'button' : 'span');
      state.dataset.entry = key;
      const show = () => {
        const value = found?.[key] ?? 0;
        state.textContent = found ? textStatus[value] : '—';
        state.classList.toggle('positive', !!found && value >= threshold);
        if (standalone)
          state.setAttribute('aria-label', textNames.get(key) + ' · ' + state.textContent);
      };

      show();
      if (standalone)
        state.onclick = () => {
          found[key] = ((found[key] || 0) + 1) % 3;
          save('archive', found);
          if (!atlasState.storageAvailable) alert(translate('Browser storage unavailable.'));
          // A note can be referenced by several stages. Keep them in sync without moving focus.
          for (const sibling of container
            .closest('#labBody')
            .querySelectorAll('[data-entry="' + key + '"]')) {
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
      element(
        line,
        'b',
        value === null ? '—' : value ? translate('Yes') : translate('No'),
        value ? 'positive' : '',
      );
    }
  }
}

export function storyPage(root, { selected }) {
  const head = element(root, 'div', '', 'labRow');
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
      ? translate(
          'Tap a journal entry’s status to update it here and in Collections. Check off the step separately.',
        )
      : translate('Game data updates automatically. A dash means data is unavailable.'),
    'faint',
  );
  const list = element(root, 'div');
  const cards = new Map();
  let signature = '';

  function render(keep = false) {
    const n = +floor.value;
    const order = atlasState.plan?.[n] || originalRoutes[n].map((_, j) => j);
    const pending = (j) => (beforeStep[n + '_' + j] || []).filter((p) => !finished(n + '_' + p));
    const next = order.find((j) => !finished(n + '_' + j) && !pending(j).length);
    const saved = keep ? new Map([...cards].map(([key, c]) => [key, c.open])) : new Map();
    const scroll = root.scrollTop;
    list.replaceChildren();
    cards.clear();
    recommend.disabled = next === undefined;
    recommend.onclick = () => visit(n, next);
    const found = standalone ? read('archive', {}) : atlasState.live?.journal?.found;
    for (const [ix, j] of order.entries()) {
      const id = n + '_' + j,
        step = originalRoutes[n][j],
        done = finished(id);
      if (atlasState.veil && !done && next !== j && selected !== id) continue;
      const stage = element(list, 'section', '', 'subCard stage');
      stage.dataset.stage = id;
      const link = click(stage, translate('Show on map'), () => visit(n, j), 'stageMap');
      link.ariaLabel = translate('Show on map') + ' · ' + step[2];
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

          const label = (complete ? '✓ ' : '') + number + ' · ' + originalRoutes[n][m][2];
          const button = click(group, label, () => visit(n, m), 'requiredStep');
          button.ariaLabel = translate('Show on map') + ' · ' + label;
        }
      }

      element(card, 'p', step[4]);
      const hint = storyHint(id);
      if (hint) element(card, 'p', hint, 'faint');
      renderConditions(card, id, found);
      if (branches[id]) {
        const box = element(card, 'section', '', 'branches');
        const outcomes = read('outcomes', {});
        const actual = standalone ? outcomes[id] : atlasState.live?.quest?.[branchKey(id)];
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
            radio.onchange = () => {
              save('outcomes', { ...read('outcomes', {}), [id]: key });
            };

            element(name, 'b', translate(label));
          } else
            element(
              branch,
              'b',
              (actual === key ? '✓ ' : '') + translate(label),
              actual === key ? 'positive' : '',
            );
          element(branch, 'div', translate(clue), 'faint');
        }

        if (standalone)
          click(box, translate('Clear outcome'), () => {
            const current = read('outcomes', {});
            delete current[id];
            save('outcomes', current);
            for (const radio of box.querySelectorAll('input')) radio.checked = false;
          });
      }

      const actions = element(card, 'div', '', 'labRow');
      if (atlasState.automatic[id]) element(actions, 'small', translate('✓ Game'), 'positive');
      else if (standalone || atlasState.live)
        click(actions, done ? translate('Mark incomplete') : translate('Mark'), () => {
          atlasState.done[id] = !atlasState.done[id];
          save('done', atlasState.done);
          routeUI();
          render(true);
        });
    }

    root.scrollTop = keep ? scroll : 0;
    if (!keep && selected) cards.get(selected)?.parentElement.scrollIntoView({ block: 'start' });
  }

  floor.onchange = () => {
    selected = null;
    render();
  };

  const hash = () =>
    JSON.stringify([
      atlasState.lastEvent,
      atlasState.live?.progress?.traits
        ?.filter((t) => t.negative && t.state === 'owned')
        .map((t) => t.id),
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
