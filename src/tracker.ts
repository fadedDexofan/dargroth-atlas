import { entry } from './entry.js';
import { initTabs } from './tabs.js';
import type { Trait, Skill } from './catalog.js';
import { emphasize } from './terms.js';
import { element, visit } from './controls.js';
import { bookSteps, signals } from './story.js';
import { supplies } from './supplies.js';
import { translate } from './language.js';
import { $, standalone, atlasState, originalRoutes } from './ui.js';
import { read, save, finished, validGoals } from './storage.js';
import { resize } from './map.js';
import { swapPlan } from './planner.js';
import { beforeStep, heroMilestones } from './route.js';

type Counter = Trait | Skill;

function initTracker() {
  const d = $('tracker'),
    grid = $('cards'),
    bar = $('pins'),
    tabNames = [
      translate('Traits'),
      translate('Grimoires'),
      translate('Skills'),
      translate('Attributes'),
      translate('Tier'),
      translate('Events'),
      translate('Route'),
      translate('Supplies'),
      translate('Run'),
    ];
  let tab = 0,
    signature = '',
    previousHeight = -1,
    pins: string[] = [],
    owner: string | null = null;

  const classes: Record<string, string> = {
    BlackSmith: translate('Blacksmith'),
    Warrior: translate('Warrior'),
    Thief: translate('Thief'),
    Hunter: translate('Hunter'),
    Monk: translate('Monk'),
  };

  const rules: Record<string, string> = {
    hardy: translate('Crossing down to 20% health or less'),
    bad_blood: translate('Poisonings'),
    scarred: translate('Bleeds'),
    lame: translate('Bear trap injuries'),
    steel_nerves: translate('Successful fright resistance'),
    marked_by_darkness: translate('Reaching 80% darkness'),
    last_effort: translate('Kills at 20% health or less'),
    sharp_eye: translate('Crossbow hits at 6 m or farther'),
    light_step: translate('Backstabs'),
    heavy_hand: translate('Axe or hammer kills'),
    thief_habit: translate('Successful lockpicks below 50% chance'),
    shield_bearer: translate('Shield blocks'),
  };

  const books: Record<string, string> = {
    artifact_grimoire_voices: translate('On Voices in Stone'),
    artifact_grimoire_dream: translate('Dream Without a Sleeper'),
    artifact_grimoire_roots: translate('On Roots Growing in Flesh'),
    artifact_grimoire_song: translate('Song of the Lower Halls'),
    artifact_grimoire_doors: translate('Doors Beneath the Heart of Dargroth'),
    artifact_grallion_book: translate('Grallion'),
  };

  const stats: Record<string, string> = {
    Points: translate('Points'),
    KilledCreatures: translate('Creatures killed'),
    KilledCreaturesWeight: translate('Kill weight'),
    OpenedLocks: translate('Locks opened'),
    OpenedLocksWeight: translate('Lock weight'),
    FoundSecrets: translate('Secrets found'),
    FoundArtifacts: translate('Artifacts found'),
    ActivatedArtifacts: translate('Artifacts activated'),
    FoundRings: translate('Rings found'),
    DreamcatchersUsed: translate('Dreamcatchers used'),
    ShadowShoots: translate('Shots from shadows'),
    TotalShoots: translate('Total shots'),
    Backstabs: translate('Backstabs'),
    MeleeAttacks: translate('Melee attacks'),
    ShieldReflections: translate('Shield blocks'),
    WeaponBlockReflections: translate('Weapon blocks'),
    DamagedNumber: translate('Hits taken'),
    AlmostDeadTimes: translate('Near death'),
    KilledByBolt: translate('Bolt kills'),
    KilledByTrap: translate('Trap kills'),
    KilledByMelee: translate('Melee kills'),
    PoisonedNumber: translate('Poisonings'),
    OnlyLightArmorWearing: translate('Light armor only'),
    OnlyMidArmorWearing: translate('Medium armor only'),
    OnlyHeavyArmorWearing: translate('Heavy armor only'),
  };

  const state: Record<string, string> = {
    owned: translate('Owned'),
    queued: translate('Rest #'),
    conflict: translate('Conflict'),
    book: translate('Possible outcome'),
    full: translate('Limit reached'),
    unknown: translate('Unknown'),
    active: translate('Tracking'),
  };

  const clean = (x: string | number) => String(x ?? '—').replace(/<\/?(?:color|size|b|i|sprite|style|u)\b[^>]*>/gi, '');

  function el<Tag extends keyof HTMLElementTagNameMap>(
    parent: HTMLElement,
    tag: Tag,
    text?: string | number | null,
    cls = '',
  ) {
    return element(parent, tag, text == null ? '' : clean(text), cls);
  }

  const warning = el(d, 'div', '', 'trackerError');
  warning.setAttribute('role', 'alert');
  warning.hidden = true;
  grid.before(warning);
  function revealFocusedControl() {
    const active = document.activeElement;
    if (active && grid.contains(active)) active.scrollIntoView({ block: 'nearest' });
  }
  function reportSave(saved: boolean) {
    warning.hidden = saved;
    warning.textContent = saved
      ? ''
      : translate('Could not save this change. Check your browser storage settings or free up space.');
    if (!saved) revealFocusedControl();
    return saved;
  }

  let opener: { button: HTMLButtonElement; index: number } | undefined;
  d.addEventListener('close', () => {
    if (d.open) return;
    warning.hidden = true;
    // A surviving opener gets focus back from the native dialog. When it
    // was unpinned, keep the keyboard on the next available map control.
    if (opener && !opener.button.isConnected) {
      const next = bar.children[opener.index] ?? bar.lastElementChild;
      (next instanceof HTMLButtonElement ? next : $('showTracker')).focus();
    }
    opener = undefined;
  });

  function mapPin(page: number, key: string) {
    const button = document.createElement('button');
    button.dataset.target = key;
    button.onclick = () => {
      opener = { button, index: Array.from(bar.children).indexOf(button) };
      openPage(page);
      const target = grid.querySelector<HTMLButtonElement>('[data-pin="' + CSS.escape(key) + '"]');
      target?.focus({ preventScroll: true });
      target?.closest('article')?.scrollIntoView({ block: 'center' });
    };
    return button;
  }

  function setChoice(button: HTMLButtonElement, chosen: boolean, action: string, name: string) {
    button.classList.toggle('chosen', chosen);
    button.setAttribute('aria-pressed', String(chosen));
    button.textContent = action;
    button.ariaLabel = action + ' · ' + name;
  }

  function paint(force = false) {
    const p = standalone ? atlasState.manual : atlasState.live?.progress,
      hash = JSON.stringify([
        atlasState.profile,
        atlasState.live?.tier,
        p,
        atlasState.live?.events,
        atlasState.live?.journal,
        tab,
        d.open,
      ]);
    if (hash === signature && !force) return;
    signature = hash;
    if (force || owner !== atlasState.profile) {
      owner = atlasState.profile;
      pins = read('pins', []);
      if (!Array.isArray(pins)) pins = [];
    }

    const top = $('trackerTitle'),
      hint = $('explain');
    // Keep the actual buttons across updates. Removing the focused button
    // resets keyboard focus and can scroll the strip back to the start.
    const previous = new Map(Array.from(bar.querySelectorAll('button'), (b) => [b.dataset.target, b]));
    const visiblePins: HTMLButtonElement[] = [];
    const old = grid.scrollTop,
      focused = document.activeElement,
      outcome = focused?.getAttribute('data-outcome'),
      skill = focused instanceof HTMLSelectElement ? focused.dataset.skill : undefined,
      focus = focused?.getAttribute('data-pin');
    grid.replaceChildren();
    grid.classList.toggle('order', tab === 6);
    grid.classList.toggle('attributes', tab === 3);
    grid.classList.toggle('skills', tab === 2);
    if (!p) {
      bar.replaceChildren();
      top.textContent = translate('Hero journal');
      hint.textContent = atlasState.live
        ? translate('No progress data. Check your mod version and the Progress entries in Latest.log.')
        : translate('Waiting for game data');

      return;
    }

    const cls = classes[p.class] || p.class;
    top.textContent = standalone
      ? cls + translate('  / Planned build')
      : cls + '  ·  №' + atlasState.profile + translate('   / Tier ') + atlasState.live?.tier;
    const byId = Object.fromEntries(p.traits.map((t) => [t.id, t]));

    const ratio = (t: Counter) => String(t.value ?? '—') + ((t.goal ?? 0) > 0 ? ' / ' + t.goal : '');

    const label = (t: Trait) => (state[t.state] || t.state) + (t.queue ? ' ' + t.queue : '');

    function card(
      page: number,
      key: string,
      title: string,
      val: string | number | null,
      detail: string = '',
      row: Counter | null = null,
      badge = '',
      negative = false,
      pinValue = val,
    ) {
      if (pins.includes(key)) {
        const b = previous.get(key) ?? mapPin(page, key);
        previous.delete(key);
        const text = clean(title + '  ' + pinValue + (badge ? ' · ' + badge : ''));
        if (b.textContent !== text) b.textContent = text;
        visiblePins.push(b);
      }

      if (!d.open || page !== tab) return;
      const c = el(grid, 'article'),
        line = el(c, 'div', null, 'row'),
        pin = el(line, 'button', pins.includes(key) ? '★' : '☆');
      pin.dataset.pin = key;
      pin.title = translate('Pin to map · ') + title;
      pin.ariaLabel = pin.title;
      pin.setAttribute('aria-pressed', String(pins.includes(key)));
      pin.onclick = () => {
        const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
        if (!reportSave(save('pins', next))) return;
        paint(true);
        resize();
      };

      el(line, 'b', title, page === 1 ? 'bookName' : '');
      // In the planner every book has the same status. Keep it on map pins only.
      if (page !== 1 || !standalone) el(line, 'b', val, 'count');
      if (row?.goal && row.goal > 0 && row.value != null) {
        const track = el(c, 'div', null, 'meter');
        el(track, 'div').style.width = Math.min(100, Math.max(0, (100 * row.value) / row.goal)) + '%';
      }

      if (badge) el(page === 1 ? line : c, 'span', badge, negative ? 'red' : 'accent');
      if (detail) emphasize(el(c, 'div', detail, 'detail'));

      return c;
    }

    const free = Math.max(0, p.limit - p.used - p.queued);
    hint.textContent =
      [
        translate('Obtained ') +
          p.used +
          translate(' of ') +
          p.limit +
          translate('   · Queued ') +
          p.queued +
          translate('   · Free ') +
          free +
          '     ' +
          (free ? translate('One trait granted per rest.') : translate('Counters paused. Queued traits occupy slots.')),
        translate('Each book has two possible outcomes. Books leave all regular trait slots free.'),
        translate('Level progress and perks.'),
        translate('Current, base and maximum values.'),
        translate('Statistics for the current tier.'),
        translate('Events confirmed by the game.'),
      ][tab] ?? '';
    if (standalone)
      hint.textContent =
        [
          translate('Choose up to three traits. Update the counters as you play. Selected '),
          translate(
            'Choose an outcome for each book to see how it affects your build. In the game, a roll decides the outcome.',
          ),
          translate('Select the star to pin a skill to the map.'),
          translate('Starting class attributes.'),
        ][tab] || '';
    const goalHint = hint.textContent;
    function showGoals() {
      const goals = atlasState.goals;
      const names = goals.map((id) => byId[id]?.name || id).join(' → ');
      hint.textContent = goalHint + (standalone ? goals.length + ' / 3' : '') + (names ? '  ·  ' + names : '');
    }
    if (tab === 0) showGoals();
    if (tab === 7 || tab === 8)
      hint.textContent = atlasState.live?.journal
        ? tab === 7
          ? translate('Inventory and time in game')
          : translate('Run totals')
        : translate('Journal unavailable');
    for (const { slot, label, value } of supplies(atlasState.live?.journal?.supplies))
      card(7, 'r/' + slot, translate(label), value);
    for (const [k, v] of Object.entries(atlasState.live?.journal?.total || {}))
      card(8, 'a/' + k, stats[k] || k, typeof v === 'boolean' ? (v ? translate('Yes') : translate('No')) : v);
    if (tab === 6 && d.open) {
      hint.textContent = translate(
        'Select a step to see it on the map. Use ↑ and ↓ to change the order. A highlighted step depends on an unfinished step farther down the list.',
      );
      atlasState.plan?.forEach((row, n) => {
        const tier = translate('Tier ') + (n + 1);
        el(grid, 'b', tier, 'accent');
        row.forEach((j, ix) => {
          const box = el(grid, 'article', null, 'row');
          const id = n + '_' + j;
          const done = finished(id);
          const hidden = atlasState.veil && !done && (n !== atlasState.tier || ix !== atlasState.step);
          const title = ix + 1 + ' · ' + (hidden ? '•••' : entry(entry(originalRoutes, n), j)[2]) + (done ? ' ✓' : '');
          const location = el(box, 'button', title, 'routeMap');
          location.dataset.location = id;
          location.onclick = () => visit(n, j, d);
          el(location, 'small', translate('Show on map'));
          for (const delta of [-1, 1]) {
            const button = el(box, 'button', delta < 0 ? '↑' : '↓');
            button.disabled = ix + delta < 0 || ix + delta >= row.length;
            button.dataset.move = n + '-' + j;
            button.ariaLabel = [delta < 0 ? translate('Move up') : translate('Move down'), tier, title].join(' · ');
            button.onclick = () => {
              if (!reportSave(swapPlan(n, ix, delta))) return;
              const buttons = [...grid.querySelectorAll('[data-move="' + n + '-' + j + '"]')].filter(
                (b) => b instanceof HTMLButtonElement,
              );
              const same = buttons[delta === -1 ? 0 : 1];
              (same && !same.disabled ? same : buttons.find((b) => !b.disabled))?.focus();
            };
          }

          if (done) return;
          const late = (beforeStep[id] || []).filter((v) => row.indexOf(v) > ix && !finished(n + '_' + v));
          if (late.length) {
            box.style.borderColor = '#b28d4f';
            el(box, 'small', translate('First # ') + late.map((v) => row.indexOf(v) + 1).join(', '), 'red');
          }
        });
      });
    }

    const goalLabels: (() => void)[] = [];
    for (const t of p.traits.filter((t) => !t.book)) {
      const left = () =>
        t.state === 'active' && t.goal && t.value != null
          ? (standalone ? translate('Remaining ') : translate(' · remaining ')) + Math.max(0, t.goal - t.value)
          : '';
      const conflict =
        t.state === 'conflict'
          ? Object.values(byId).find(
              (o) => ['steel_nerves', 'marked_by_darkness'].includes(o.id) && ['owned', 'queued'].includes(o.state),
            )
          : null;
      const badge = () =>
        (standalone ? '' : label(t)) +
        left() +
        (conflict ? ' · ' + conflict.name : '') +
        (t.negative ? translate(' · negative') : '');
      const tile = card(
        0,
        't/' + t.id,
        t.name,
        ratio(t),
        [rules[t.id], t.description].filter(Boolean).join('\n'),
        t,
        badge(),
        t.negative,
      );
      if (tile) {
        tile.classList.add('trait');
        const actions = el(tile, 'div', null, 'traitActions');
        const button = el(actions, 'button', '', 'pick');
        const refreshGoal = () => {
          const index = atlasState.goals.indexOf(t.id);
          const action = index >= 0 ? translate('✓ Target ') + (index + 1) + ' / 3' : translate('Add to build');
          setChoice(button, index >= 0, action, t.name);
        };
        refreshGoal();
        goalLabels.push(refreshGoal);
        button.onclick = () => {
          const goals = atlasState.goals;
          const next = goals.includes(t.id) ? goals.filter((x) => x !== t.id) : [...goals, t.id];
          if (!validGoals(next)) {
            warning.textContent =
              next.length > 3
                ? translate('Choose up to three traits.')
                : translate('You can’t combine Nerves of Steel and Marked by Darkness.');
            warning.hidden = false;
            revealFocusedControl();
            return;
          }
          if (!reportSave(save('goals', next))) return;
          atlasState.goals = next;
          showGoals();
          for (const update of goalLabels) update();
        };

        if (standalone) {
          const l = el(actions, 'label', translate('Counter  '), 'accent'),
            input = el(l, 'input');
          input.type = 'number';
          input.ariaLabel = translate('Counter  ').trim() + ' · ' + t.name;
          const goal = t.goal ?? 0;
          input.min = '0';
          input.max = String(goal);
          input.value = String(t.value ?? '');
          input.onchange = () => {
            const value = Math.min(goal, Math.max(0, Math.trunc(+input.value || 0)));
            if (!reportSave(save(`count-${t.id}`, value))) {
              input.value = String(t.value ?? '');
              return;
            }
            t.value = value;
            input.value = String(value);
            const count = tile.querySelector('.count');
            if (count) count.textContent = ratio(t);
            const meter = tile.querySelector('.meter div');
            if (meter instanceof HTMLElement && goal > 0) meter.style.width = (100 * t.value) / goal + '%';
            const pinned = bar.querySelector('[data-target="t/' + t.id + '"]');
            const status = tile.querySelector('span.accent,span.red');
            if (status) status.textContent = badge();
            if (pinned) pinned.textContent = t.name + '  ' + ratio(t) + ' · ' + badge();
          };
        }
      }
    }

    for (const b of p.books) {
      const outcomes = [byId[b.success], byId[b.failure]].filter((t) => t !== undefined),
        got = outcomes.find((t) => t.state === 'owned');
      const c = card(
        1,
        'b/' + b.id,
        books[b.id] || b.id,
        standalone
          ? translate('Plan')
          : got?.name || (b.read == null ? '—' : b.read ? translate('Already read') : translate('Unread')),
        '',
        null,
        [
          b.held ? translate('In inventory') : '',
          b.read ? (got ? translate('Already read') : translate('No current trait')) : '',
        ]
          .filter(Boolean)
          .join(' · '),
      );
      if (!c) continue;
      c.classList.add('grimoire');
      const choices: (() => void)[] = [];
      for (const t of outcomes) {
        const section = el(c, 'div', null, 'outcome');
        const title = standalone ? t.name : (t.state === 'owned' ? '✓ ' : '') + t.name + ' · ' + label(t);
        el(section, 'b', title, t.negative ? 'red' : 'accent');
        emphasize(el(section, 'div', t.description, 'detail'));
        const pick = el(section, 'button', '', 'pick');
        pick.dataset.outcome = t.id;
        const refreshChoice = () => {
          const chosen = atlasState.bookWishes.includes(t.id);
          setChoice(pick, chosen, chosen ? translate('✓ Desired outcome') : translate('Choose outcome'), t.name);
        };
        refreshChoice();
        choices.push(refreshChoice);
        pick.onclick = () => {
          const chosen = atlasState.bookWishes.includes(t.id);
          const next = atlasState.bookWishes.filter((x) => x !== b.success && x !== b.failure);
          if (!chosen) next.push(t.id);
          if (!reportSave(save('wishes', next))) return;
          atlasState.bookWishes = next;
          for (const update of choices) update();
        };
      }
      const bookStep = bookSteps[b.id];
      if (!atlasState.veil && typeof bookStep === 'number') {
        const locate = el(c, 'button', translate('Go to route step'), 'bookMap');
        locate.ariaLabel = locate.textContent + ' · ' + (books[b.id] || b.id);
        locate.onclick = () => visit(3, bookStep, d);
      }
    }

    for (const t of p.skills) {
      const key = 's/' + t.id;
      const level =
        (t.perk ? translate('Perk') : translate('Lv. ') + t.level) + ((t.goal ?? 0) > 0 ? ' · ' + ratio(t) : '');
      const goal = t.perk ? undefined : atlasState.targets[t.id];
      const pinValue = (target?: number) => level + (target ? ' → ' + target : '');
      const tile = card(2, key, t.name, level, '', t, '', false, pinValue(goal));
      if (!tile || t.perk) continue;

      const sel = el(tile, 'select');
      sel.dataset.skill = t.id;
      sel.ariaLabel = translate('Goal  ').trim() + ' · ' + t.name;
      el(sel, 'option', translate('No target')).value = '';
      for (let l = 1; l <= 10; l++) {
        const mark = t.level >= l ? '✓ ' : '';
        el(sel, 'option', mark + translate('Target · Lv. ') + l).value = String(l);
      }
      sel.value = String(goal || '');
      function showGoal() {
        const met = !!sel.value && t.level >= +sel.value;
        sel.classList.toggle('met', met);
        sel.title = met ? translate('✓ Target met') : '';
        sel.ariaDescription = sel.title;
      }
      showGoal();
      sel.onchange = () => {
        const next = { ...atlasState.targets };
        if (sel.value) next[t.id] = +sel.value;
        else delete next[t.id];
        if (!reportSave(save('targets', next))) {
          sel.value = String(atlasState.targets[t.id] || '');
          return;
        }
        atlasState.targets = next;
        const target = next[t.id];
        showGoal();
        const pinned = bar.querySelector('[data-target="' + CSS.escape(key) + '"]');
        if (pinned) pinned.textContent = clean(t.name + '  ' + pinValue(target));
      };
    }

    for (const t of p.specs)
      card(
        3,
        'c/' + t.id,
        t.name,
        t.value,
        standalone ? '' : translate('Base ') + (t.base ?? '—') + translate('   · Maximum ') + (t.max ?? '—'),
      );
    for (const [id, v] of Object.entries(p.stats || {}))
      card(4, 'l/' + id, stats[id] || id, typeof v === 'boolean' ? (v ? translate('Yes') : translate('No')) : v);
    if (!standalone && d.open && tab === 5)
      for (const event of atlasState.live?.events ?? []) {
        const eventRow = el(grid, 'article', '✓  ' + (heroMilestones[event] || event));
        emphasize(eventRow);
        const signal = signals[event];
        if (!atlasState.veil && typeof signal === 'string') {
          const [tier, stage] = signal.split('_').map(Number);
          if (tier === undefined || stage === undefined) continue;
          el(eventRow, 'button', translate('Show on map'), 'bookMap').onclick = () => visit(tier, stage, d);
        }
      }

    for (const oldButton of previous.values()) oldButton.remove();
    visiblePins.forEach((button, index) => {
      const current = bar.children.item(index);
      if (current !== button) bar.insertBefore(button, current);
    });

    if (d.open && !grid.childElementCount) el(grid, 'article', translate('No entries yet'));
    if (outcome)
      grid
        .querySelector<HTMLButtonElement>('[data-outcome="' + CSS.escape(outcome) + '"]')
        ?.focus({ preventScroll: true });
    if (focus)
      Array.from(grid.querySelectorAll('button'))
        .find((x) => x.dataset.pin === focus)
        ?.focus({
          preventScroll: true,
        });
    if (skill)
      Array.from(grid.querySelectorAll('select'))
        .find((x) => x.dataset.skill === skill)
        ?.focus({ preventScroll: true });
    grid.scrollTop = old;
    if (bar.offsetHeight !== previousHeight) {
      previousHeight = bar.offsetHeight;
      resize();
    }
  }

  function openPage(n: number) {
    warning.hidden = true;
    tab = n;
    if (!d.open) d.showModal();
    selectTab(n);
    grid.scrollTop = 0;
    paint(true);
  }

  tabNames.forEach((name, i) => {
    let b = el($('tabsLive'), 'button', name);
    b.onclick = () => {
      if (tab !== i) openPage(i);
    };
    b.hidden = standalone && [4, 5, 7, 8].includes(i);
  });
  const selectTab = initTabs($('tabsLive'), grid);
  $('showTracker').onclick = () => openPage(tab);
  $('closeTracker').onclick = () => d.close();
  atlasState.renderProgress = (force = false) => {
    try {
      paint(force);
    } catch (e) {
      console.warn(e);
      $('explain').textContent = translate('Tracker data error');
    }
  };
}

export { initTracker };
