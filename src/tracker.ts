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

    const bar = $('pins'),
      top = $('trackerTitle'),
      hint = $('explain');
    bar.replaceChildren();
    const old = grid.scrollTop,
      focused = document.activeElement,
      outcome = focused?.getAttribute('data-outcome'),
      skill = focused instanceof HTMLSelectElement ? focused.dataset.skill : undefined,
      focus = focused?.getAttribute('data-pin');
    grid.replaceChildren();
    grid.classList.toggle('order', tab === 6);
    grid.classList.toggle('attributes', tab === 3);
    if (!p) {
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
    ) {
      if (pins.includes(key)) {
        const b = el(bar, 'button', title + '  ' + val + (badge ? ' · ' + badge : ''));
        b.dataset.target = key;
        b.onclick = () => {
          openPage(page);
          const target = Array.from(grid.querySelectorAll('button')).find((e) => e.dataset.pin === key);
          target?.focus({ preventScroll: true });
          target?.closest('article')?.scrollIntoView({ block: 'center' });
        };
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
        pins = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
        save('pins', pins);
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
    hint.textContent = [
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
    ][tab];
    if (standalone)
      hint.textContent =
        [
          translate('Choose up to three targets. Edit counters manually. Goals ') + atlasState.goals.length + ' / 3',
          translate(
            'Choose an outcome for each book to see how it affects your build. In the game, a roll decides the outcome.',
          ),
          translate('Select the star to pin a skill to the map.'),
          translate('Starting class attributes.'),
        ][tab] || '';
    if (tab === 0 && atlasState.goals.length)
      hint.textContent += '  ·  ' + atlasState.goals.map((id) => byId[id]?.name || id).join(' → ');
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
        el(grid, 'b', translate('Tier ') + (n + 1), 'accent');
        row.forEach((j, ix) => {
          const box = el(grid, 'article', null, 'row');
          const hidden = atlasState.veil && !finished(n + '_' + j) && (n !== atlasState.tier || ix !== atlasState.step);
          const title =
            ix + 1 + ' · ' + (hidden ? '•••' : originalRoutes[n][j][2]) + (finished(n + '_' + j) ? ' ✓' : '');
          const location = el(box, 'button', title, 'routeMap');
          location.dataset.location = n + '_' + j;
          location.onclick = () => visit(n, j, d);
          el(location, 'small', translate('Show on map'));
          for (const delta of [-1, 1]) {
            let button = el(box, 'button', delta < 0 ? '↑' : '↓');
            button.disabled = ix + delta < 0 || ix + delta >= row.length;
            button.dataset.move = n + '-' + j;
            button.ariaLabel = (delta < 0 ? translate('Move up') : translate('Move down')) + ' · ' + (ix + 1);
            button.onclick = () => {
              swapPlan(n, ix, delta);
              const buttons = [...grid.querySelectorAll('[data-move="' + n + '-' + j + '"]')].filter(
                (b) => b instanceof HTMLButtonElement,
              );
              const same = buttons[delta === -1 ? 0 : 1];
              (same.disabled ? buttons.find((b) => !b.disabled) : same)?.focus();
            };
          }

          const late = (beforeStep[n + '_' + j] || []).filter((v) => row.indexOf(v) > ix && !finished(n + '_' + v));
          if (late.length) {
            box.style.borderColor = '#b28d4f';
            el(box, 'small', translate('First # ') + late.map((v) => row.indexOf(v) + 1).join(', '), 'red');
          }
        });
      });
    }

    for (const t of p.traits.filter((t) => !t.book)) {
      const left = () =>
        t.state === 'active' && t.goal && t.value != null
          ? translate(' · remaining ') + Math.max(0, t.goal - t.value)
          : '';
      const conflict =
        t.state === 'conflict'
          ? Object.values(byId).find(
              (o) => ['steel_nerves', 'marked_by_darkness'].includes(o.id) && ['owned', 'queued'].includes(o.state),
            )
          : null;
      const badge = () =>
        (standalone ? translate('Manual') : label(t)) +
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
        const selected = atlasState.goals.includes(t.id),
          next = selected ? atlasState.goals.filter((x) => x !== t.id) : [...atlasState.goals, t.id];
        const button = el(
          tile,
          'button',
          selected ? translate('✓ Target ') + (atlasState.goals.indexOf(t.id) + 1) + ' / 3' : translate('Add to build'),
          'pick' + (selected ? ' chosen' : ''),
        );
        button.setAttribute('aria-pressed', String(selected));
        button.ariaLabel = button.textContent + ' · ' + t.name;
        button.onclick = () => {
          if (!validGoals(next))
            return alert(
              next.length > 3
                ? translate('Choose up to three traits.')
                : translate('You can’t combine Nerves of Steel and Marked by Darkness.'),
            );
          atlasState.goals = next;
          save('goals', atlasState.goals);
          paint(true);
          const pick = grid
            .querySelector('[data-pin="t/' + t.id + '"]')
            ?.closest('article')
            ?.querySelector('.pick');
          if (pick instanceof HTMLButtonElement) pick.focus({ preventScroll: true });
        };

        if (standalone) {
          const l = el(tile, 'label', translate('Counter  '), 'accent'),
            input = el(l, 'input');
          input.type = 'number';
          input.ariaLabel = translate('Counter  ').trim() + ' · ' + t.name;
          const goal = t.goal ?? 0;
          input.min = '0';
          input.max = String(goal);
          input.value = String(t.value ?? '');
          input.onchange = () => {
            t.value = Math.min(goal, Math.max(0, Math.trunc(+input.value || 0)));
            input.value = String(t.value);
            save(`count-${t.id}`, t.value);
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
      const outcomes = [byId[b.success], byId[b.failure]].filter(Boolean),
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
      for (const t of outcomes) {
        const section = el(c, 'div', null, 'outcome');
        const title = standalone ? t.name : (t.state === 'owned' ? '✓ ' : '') + t.name + ' · ' + label(t);
        el(section, 'b', title, t.negative ? 'red' : 'accent');
        emphasize(el(section, 'div', t.description, 'detail'));
        const chosen = atlasState.bookWishes.includes(t.id);
        const pick = el(
          section,
          'button',
          chosen ? translate('✓ Desired outcome') : translate('Choose outcome'),
          'pick' + (chosen ? ' chosen' : ''),
        );
        pick.dataset.outcome = t.id;
        pick.ariaLabel = pick.textContent + ' · ' + t.name;
        pick.setAttribute('aria-pressed', String(chosen));
        pick.onclick = () => {
          atlasState.bookWishes = atlasState.bookWishes.filter((x) => x !== b.success && x !== b.failure);
          if (!chosen) atlasState.bookWishes.push(t.id);
          save('wishes', atlasState.bookWishes);
          paint(true);
        };
      }
      if (!atlasState.veil && Object.hasOwn(bookSteps, b.id)) {
        const locate = el(c, 'button', translate('Show on map'), 'bookMap');
        locate.ariaLabel = locate.textContent + ' · ' + (books[b.id] || b.id);
        locate.onclick = () => visit(3, bookSteps[b.id], d);
      }
    }

    for (const t of p.skills) {
      const goal = atlasState.targets[t.id],
        detail = goal ? (t.level >= goal ? translate('✓ Target met') : translate('Target · Lv. ') + goal) : '';
      const tile = card(
        2,
        's/' + t.id,
        t.name,
        (t.perk ? translate('Perk') : translate('Lv. ') + t.level) +
          ((t.goal ?? 0) > 0 ? ' · ' + ratio(t) : '') +
          (goal ? ' → ' + goal : ''),
        detail,
        t,
      );
      if (tile && !t.perk) {
        const field = el(tile, 'label', translate('Goal  '), 'accent'),
          sel = el(field, 'select');
        sel.dataset.skill = t.id;
        sel.setAttribute('aria-label', translate('Goal  ').trim() + ' · ' + t.name);
        el(sel, 'option', translate('No target')).value = '';
        for (let l = 1; l <= 10; l++) el(sel, 'option', translate('Lv. ') + l).value = String(l);
        sel.value = String(goal || '');
        sel.onchange = () => {
          if (sel.value) atlasState.targets[t.id] = +sel.value;
          else delete atlasState.targets[t.id];
          save('targets', atlasState.targets);
          paint(true);
        };
      }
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
        const entry = el(grid, 'article', '✓  ' + (heroMilestones[event] || event));
        emphasize(entry);
        if (!atlasState.veil && Object.hasOwn(signals, event)) {
          const [tier, stage] = signals[event].split('_').map(Number);
          el(entry, 'button', translate('Show on map'), 'bookMap').onclick = () => visit(tier, stage, d);
        }
      }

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
