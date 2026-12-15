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
    observations = [[73, -7, 2, 21, 'SpiderController']]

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
        elif path == 'loot':
            route.fulfill(
                json={
                    'id': state['id'],
                    'tier': state['tier'],
                    'rev': revision,
                    'hasLoot': loot,
                    'items': [[44, 10, -2, 15, 'bandage']] if loot else [],
                    'containers': [[850124, 12.25, -1.75, 14.5, False, [SECRET]]] if loot else [],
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
    state.update(live=False)
    expect(status).to_have_text('Waiting for hero')
    expect(actors.locator('button')).to_have_text('0')
    expect(floor.locator('button')).to_have_text('0')
    expect(boxes.locator('button')).to_have_text('0')
    assert SECRET not in page.evaluate(script('tests/session-probes.ts', 'localValues'))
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
