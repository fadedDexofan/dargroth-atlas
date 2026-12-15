"""Exercise the Live browser with a simulated loopback server and no game process."""

import argparse
import base64
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probes import script

ORIGIN = 'http://127.0.0.1:19747/'
HERO = 739382
SECRET = 'private-loot-328174'
NOTE = 'private-note-568762'


def exercise(page: Page, root: Path) -> None:
    state = dict(
        live=True,
        id=HERO,
        tier=1,
        frame=0,
        x=-12.25,
        y=-1.75,
        z=14.5,
        dx=1,
        dz=0,
        hp=10,
        maxHp=24,
        sp=3,
        maxSp=4,
        kills=0,
        secrets=0,
        total=10,
        locks=0,
        artifacts=1,
        progress={'class': 'Hunter', 'limit': 3, 'used': 0, 'queued': 0},
    )
    errors = []
    online = True
    revision = 1
    loot = creatures = False
    containers = [[850124, 12.25, -1.75, 14.5, False, [SECRET]]]
    observations = [[73, -7, 2, 21, 'SpiderController']]
    blocked: list[Route] = []

    def serve(route: Route) -> None:
        nonlocal loot, creatures
        state_url = urlsplit(route.request.url)
        path = state_url.path.lstrip('/') or 'index.html'
        if path == 'state':
            if not online:
                route.abort('connectionfailed')
                return
            state['frame'] += 1
            query = parse_qs(state_url.query)
            loot = query.get('loot') == ['1']
            creatures = query.get('creatures') == ['1']
            route.fulfill(json={**state, 'lootRev': revision if loot or creatures else None})
        elif path == 'frame-delay':
            blocked.append(route)
        elif path == 'loot':
            route.fulfill(
                json={
                    'id': state['id'],
                    'tier': state['tier'],
                    'rev': revision,
                    'hasLoot': loot,
                    'items': [[44, 10, -2, 15, 'bandage']] if loot else [],
                    'containers': containers if loot else [],
                    'creatures': observations if creatures else None,
                }
            )
        else:
            file = (root / path).resolve()
            if root in file.parents and file.is_file():
                route.fulfill(path=file)
            else:
                route.fulfill(status=404)

    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route(ORIGIN + '**', serve)
    # Shared plans exclude private notes. Private backups must retain them.
    page.add_init_script(
        script('tests/session-probes.ts', 'seedNote') + '(' + json.dumps([HERO, NOTE]) + ')'
    )
    page.goto(ORIGIN + '?lang=en')
    status = page.locator('#status')
    expect(status).to_contain_text(str(HERO))
    page.click('#showHelp')
    topic = page.locator('[data-topic=live]')
    topic.locator('summary').click()
    text = topic.inner_text()
    assert 'Connect to Live' not in text and 'automatically' in text, text
    expect(topic.locator('a')).to_be_hidden()
    page.click('#closeHelp')
    page.click('#show')
    boxes = page.locator('#groups [data-group="20"]')
    boxes.locator('input').check()
    expect(boxes.locator('button')).to_have_text('1')
    page.click('#closeLayers')
    page.click('#sendPlan')
    link = urlsplit(page.input_value('#shareUrl'))
    expect(page.locator('#shareInfo')).to_contain_text('needs the Live mod')
    expect(page.locator('#shareActions .primary')).to_have_id('exportPlan')
    expect(page.locator('#toLive')).to_be_hidden()
    plan = json.loads(base64.urlsafe_b64decode(link.fragment.removeprefix('plan=') + '==='))
    assert plan['class'] == 'Hunter'
    assert set(plan) == set('class config format gear goals order pins targets wishes'.split())
    assert all(value not in json.dumps(plan) for value in [NOTE, SECRET, str(HERO)])
    page.click('#closeShare')
    backup = page.evaluate(script('tests/session-probes.ts', 'backup'))
    assert NOTE in json.dumps(backup)
    assert SECRET not in json.dumps(backup)
    assert SECRET not in page.evaluate(script('tests/session-probes.ts', 'localValues'))
    page.click('#show')
    boxes.locator('button').click()
    info = page.locator('#info')
    expect(info).to_contain_text(SECRET)
    bearing = info.locator('.fromHero')
    expect(bearing).to_have_text('From hero · E · 24.5 m')
    summary = info.locator('details summary')
    summary.click()
    summary.focus()
    state.update(y=-4.75)
    expect(bearing).to_have_text('From hero · E · 24.7 m · ↑ 3.0 m')
    expect(summary).to_be_focused()
    assert info.locator('details').evaluate(script('tests/session-probes.ts', 'isOpen'))
    state.update(y=-1.75)

    # Keep the same revision when the tier or hero changes. A revision alone is not an identity.
    state.update(tier=3, x=-17.25, z=3.5)
    expect(status).to_have_attribute('title', 'X -17.25   Y -1.75   Z 3.5')
    expect(info).to_be_hidden()
    assert page.locator('#tier').evaluate(script('tests/session-probes.ts', 'selectedTier')) == 2
    expect(boxes.locator('button')).to_have_text('1')
    # A nested destination picker must not outlive the guide for its hero.
    page.click('#labButton')
    page.locator('#labTabs button').nth(2).click()
    page.select_option('#labBody select', 'all')
    page.fill('#labBody input[type=search]', 'item_coin')
    page.click('[data-item=item_coin] .itemMap')
    expect(page.locator('#itemPlaces')).to_be_visible()
    state.update(id=HERO + 1, tier=4, x=12.25, y=2.5)
    expect(status).to_contain_text(str(HERO + 1))
    expect(page.locator('#lab')).to_be_hidden()
    expect(page.locator('#itemPlaces')).to_be_hidden(timeout=1200)
    expect(boxes.locator('button')).to_have_text('1')
    page.click('#show')
    actors = page.locator('#groups [data-group="24"]')
    floor = page.locator('#groups [data-group="19"]')
    floor.locator('input').check()
    expect(floor.locator('button')).to_have_text('1')
    actors.locator('input').check()
    expect(actors.locator('button')).to_have_text('1')
    expect(boxes.locator('button')).to_have_text('1')
    actors.locator('button').click()
    expect(info).to_contain_text('Live · Alive')
    expect(info.locator('details')).to_contain_text('#creature-73')
    summary.click()
    summary.focus()
    observations = [[73, 15.25, -1.5, 3.5, 'SpiderController']]
    revision += 1
    expect(bearing).to_have_text('From hero · E · 5.0 m · ↓ 4.0 m')
    expect(info.locator('details')).to_contain_text('Y -1.5 m')
    expect(summary).to_be_focused()
    assert info.locator('details').evaluate(script('tests/session-probes.ts', 'isOpen'))
    online = False
    expect(status).to_have_text('Game disconnected')
    expect(info).to_be_hidden()
    expect(floor.locator('button')).to_have_text('0')
    expect(actors.locator('button')).to_have_text('0')
    expect(status).to_have_attribute('title', '')
    expect(boxes.locator('button')).to_have_text('0')
    trails = page.evaluate(script('tests/session-probes.ts', 'localTrails'), [HERO, HERO + 1])
    assert [[point[0] for point in trail] for trail in trails] == [[1, 3], [4]], trails
    online = True
    revision += 1
    observations = [[74, -7, -2, 21, 'SpiderController'], [75, -4, 0, 22, 'SpiderController']]
    state.update(id=HERO, tier=2)
    expect(status).to_contain_text(str(HERO))
    expect(boxes.locator('button')).to_have_text('1')
    expect(floor.locator('button')).to_have_text('1')
    expect(actors.locator('button')).to_have_text('2')
    assert 'creature-73' not in page.evaluate(script('tests/session-probes.ts', 'localValues'))

    # Keep a static marker open while the hero moves to a different tier and back.
    page.click('#show')
    page.locator('#autoTier').uncheck()
    page.locator('#groups [data-group="22"] button').click()
    expect(bearing).to_be_visible()
    state.update(tier=3)
    expect(bearing).to_be_hidden()
    expect(info).to_be_visible()
    state.update(tier=2)
    expect(bearing).to_be_visible()

    # A malformed coordinate cannot keep a previous position or observations on the map.
    state.update(y=None)
    expect(status).to_have_text('Game disconnected')
    expect(status).to_have_attribute('title', '')
    expect(info).to_be_visible()
    expect(bearing).to_be_hidden()
    for group in (actors, boxes, floor):
        expect(group.locator('button')).to_have_text('0')
    page.click('#sendPlan')
    expect(page.locator('#shareInfo')).to_contain_text('load a character')
    expect(page.locator('#shareActions')).to_be_hidden()
    state.update(y=0)
    expect(status).to_have_attribute('title', 'X 12.25   Y 0   Z 3.5')
    expect(page.locator('#shareUrl')).to_be_visible()
    expect(page.locator('#shareActions')).to_be_visible()
    page.click('#closeShare')
    expect(actors.locator('button')).to_have_text('2')
    expect(boxes.locator('button')).to_have_text('1')

    # Return from a static item marker while the hero is unavailable. A
    # reconnect must refresh the open list without switching tabs by hand.
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    body = page.locator('#labBody')
    search = body.locator('input[type=search]')
    category = body.locator('select')
    category.select_option('ring')
    search.fill('ring_teralixor')
    ring = body.locator('[data-item=ring_teralixor]')
    ring.locator('[data-want]').click()
    tabs.nth(4).click()
    missing = body.locator('.itemFilters input[type=checkbox]')
    missing.check()
    ring.locator('.itemMap').click()
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    expect(actors.locator('button')).to_have_text('0')
    expect(floor.locator('button')).to_have_text('0')
    expect(boxes.locator('button')).to_have_text('0')
    assert SECRET not in page.evaluate(script('tests/session-probes.ts', 'localValues'))
    info.locator('.itemReturn').click()
    expect(body).to_contain_text('Load a hero first.')
    state.update(live=True, quest={'items': ['ring_teralixor']})
    expect(status).to_contain_text(str(HERO))
    expect(missing).to_be_checked()
    expect(ring).to_have_count(0)
    # Losing the hero while the list is open must not turn an automatically
    # checked item into a missing one, or allow edits during the gap.
    missing.focus()
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    expect(body).to_contain_text('Load a hero first.')
    expect(body.locator('[data-gear], [data-remove]')).to_have_count(0)
    expect(tabs.nth(4)).to_be_focused()
    state.update(live=True)
    expect(status).to_contain_text(str(HERO))
    expect(missing).to_be_checked()
    expect(missing).to_be_focused()
    expect(ring).to_have_count(0)
    state.update(quest={'items': []})
    expect(ring).to_be_visible()
    remove = ring.locator('[data-remove]')
    remove.focus()
    state.update(live=False)
    expect(tabs.nth(4)).to_be_focused()
    state.update(live=True)
    expect(remove).to_be_focused()
    expect(missing).to_be_checked()
    tabs.nth(2).click()
    expect(category).to_have_value('ring')
    expect(search).to_have_value('ring_teralixor')

    # A different hero, even of the same class, must not inherit the list or filters.
    state.update(id=HERO + 1)
    expect(status).to_contain_text(str(HERO + 1))
    expect(page.locator('#lab')).to_be_hidden()
    page.click('#labButton')
    tabs.nth(2).click()
    expect(category).to_have_value('armor')
    expect(search).to_have_value('')
    tabs.nth(4).click()
    expect(missing).not_to_be_checked()
    expect(ring).to_have_count(0)
    expect(body).to_contain_text('No items on this list yet.')

    # The calculator and saved builds can also be opened from the menu.
    # Wait for the class, then keep the form intact through ordinary updates.
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    tabs.nth(0).click()
    expect(body).to_contain_text('Load a hero first.')
    state.update(live=True)
    expect(status).to_contain_text(str(HERO + 1))
    cargo = body.get_by_label('Other weight')
    cargo.fill('13')
    state.update(y=1)
    expect(status).to_have_attribute('title', 'X 12.25   Y 1   Z 3.5')
    expect(cargo).to_be_focused()
    expect(cargo).to_have_value('13')
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    tabs.nth(1).click()
    expect(body).to_contain_text('Load a hero first.')
    state.update(live=True)
    expect(body.get_by_role('button', name='Save current build')).to_be_visible()

    # If the hero changed during the gap, close the pending page before
    # showing any of the incoming profile's data.
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    tabs.nth(0).click()
    expect(body).to_contain_text('Load a hero first.')
    state.update(live=True, id=HERO)
    expect(status).to_contain_text(str(HERO))
    expect(page.locator('#lab')).to_be_hidden()
    page.click('#labButton')
    expect(cargo).to_have_value('0')
    tabs.nth(4).click()
    expect(ring).to_be_visible()
    state.update(id=HERO + 1)
    expect(page.locator('#lab')).to_be_hidden()
    page.click('#labButton')
    expect(cargo).to_have_value('13')

    # A Live observation can replace a scene chest in 3D. Returning to the
    # plan must still identify the scene row that the player came from.
    state.update(tier=1, id=HERO)
    containers = [[850124, -57.61, 0, -177.75, False, [SECRET]]]
    revision += 1
    page.reload()
    expect(status).to_contain_text(str(HERO))
    page.click('#show')
    boxes.locator('input').check()
    expect(boxes.locator('button')).to_have_text('1')
    page.click('#closeLayers')
    page.click('#labButton')
    tabs.nth(2).click()
    category.select_option('all')
    search.fill('grindstone')
    source = body.locator('[data-item=grindstone_usual] .itemMap')
    source.click()
    row = page.locator('#placeRows .placeRow').filter(has_text='#205877')
    row.click()
    expect(info.locator('details')).to_contain_text('#205877')
    expect(info.locator('.inventory')).to_contain_text(SECRET)
    expect(info.locator('.itemReturn')).to_be_visible()
    info.locator('.objectsBar button').last.click()
    meta = page.locator('#exMeta')
    expect(meta).to_contain_text('Live · Closed')
    expect(page.locator('#exCard .inventory')).to_contain_text(SECRET)
    page.click('#exPlan')
    expect(info.locator('.itemReturn')).to_be_visible(timeout=2500)
    expect(info.locator('details')).to_contain_text('#205877')
    info.locator('.itemReturn').click()
    expect(row).to_have_attribute('aria-current', 'location')
    expect(row).to_be_focused()

    # A new observation at another address is not the guide destination,
    # even if its Live ID is unchanged.
    row.click()
    info.locator('.objectsBar button').last.click()
    expect(meta).to_contain_text('Live · Closed')
    containers = [[850124, 12.25, -1.75, 14.5, True, []]]
    revision += 1
    expect(meta).to_contain_text('Live · Open')
    # An expensive frame can stall the event loop past the 1800 ms poll
    # deadline even though the game replied on time.
    with page.expect_request(ORIGIN + 'frame-delay'):
        page.evaluate(script('tests/session-probes.ts', 'stallNextState'))
    page.wait_for_timeout(2200)
    state.update(y=1.5)
    blocked.pop().fulfill(status=204)
    expect(status).to_have_attribute('title', 'X 12.25   Y 1.5   Z 3.5')
    expect(meta).to_be_visible()
    page.click('#exPlan')
    expect(info.locator('details')).to_contain_text('#container-850124')
    expect(info.locator('.itemReturn')).to_have_count(0)

    # A real disconnect still closes the live card and removes the reading.
    info.locator('.objectsBar button').last.click()
    expect(meta).to_be_visible()
    online = False
    expect(status).to_have_text('Game disconnected')
    expect(page.locator('#exCard')).to_be_hidden()
    expect(boxes.locator('button')).to_have_text('0')

    # Reconnecting as another hero on the same tier must not reuse the
    # old profile's note pins or the route captured when the scene opened.
    expect(page.locator('#explorer')).to_be_visible()
    note_state = script('tests/session-probes.ts', 'noteState')
    private = page.evaluate(note_state)
    assert private['visible'] == private['saved'] and private['visible'][0][3] == NOTE
    state.update(id=HERO + 1)
    online = True
    expect(status).to_contain_text(str(HERO + 1))
    expect(page.locator('#explorer')).to_be_hidden()
    expect(page.locator('#relief')).to_be_hidden()
    assert page.evaluate(note_state) == {'visible': [], 'saved': []}
    state.update(id=HERO)
    expect(status).to_contain_text(str(HERO))
    assert page.evaluate(note_state) == private
    assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--web', type=Path, default=Path(__file__).resolve().parents[2] / 'web')
    args = parser.parse_args()
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(service_workers='block')
        exercise(page, args.web.resolve())
        browser.close()
    print('Live tiers, disconnect, resume, menu, per-hero trails and plan privacy passed.')


if __name__ == '__main__':
    main()
