"""Smoke tests for a Project Pages URL, a fresh recipient and offline cache."""

from __future__ import annotations

import base64
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Page, expect, sync_playwright
from probes import script

ROOT = Path(__file__).resolve().parents[1] / 'web'
RU = json.loads((ROOT / 'data/v0.4/ru.json').read_text())
NAMES = json.loads((ROOT / 'data/v0.4/item-names.json').read_text())
PREFIX = '/spark-atlas/'
# The pouch at X36.59 / Z56.28 is the only Tier II BagOfCoins scene marker.
TIER_II_POUCH = 337517

# Pin Tier I search recall for the shipped catalog, not to the search implementation.
TIER_I_SEARCH_COUNTS = {'2': 724, '20': 280, '205877': 1}
TIER_I_LIBRARY_ROWS = 997


def library_record_counts() -> tuple[int, int]:
    data = ROOT / 'data/v0.4'
    rows = json.loads((data / 'places.json').read_text())['poi']
    assert all(row[0] != 9 and row[7] != 'CreatureSpawnPoint' for tier in rows for row in tier)
    interiors = json.loads((data / 'interiors.json').read_text())
    lights = json.loads((data / 'lights.json').read_text())
    interactions = json.loads((data / 'interactions.json').read_text())
    extra = sum(len(tier['points']) for tier in interactions)
    assert extra == 1378
    handles = {handle for tier in interactions for handle in tier['tapHandles'].values()}
    assert len(handles) == 9
    pouches = [len(tier['pouches']) for tier in interactions]
    assert pouches == [17, 1, 0, 0]
    # A handle moves on game start. Search returns the reservoir for both IDs.
    places = sum(map(len, rows)) + sum(len(tier['items']) for tier in interiors)
    places += sum(pouches) - len(handles)
    return places, places + sum(map(len, lights)) + extra


# Disconnect the origin itself so the service worker keeps running in all engines.
class ProjectServer(ThreadingHTTPServer):
    # Cold browser loads open many connections before the server drains its queue.
    request_queue_size = 128
    offline = False

    def verify_request(self, request, client_address) -> bool:
        return not self.offline


class ProjectHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def parse_request(self) -> bool:
        # verify_request runs at accept time. A browser can open a connection
        # before the simulated outage and send its first request afterwards.
        if not super().parse_request():
            return False
        if isinstance(self.server, ProjectServer) and self.server.offline:
            self.close_connection = True
            return False
        return True

    def do_GET(self) -> None:
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return
        self.path = self.path[len(PREFIX) - 1 :]
        super().do_GET()

    def log_message(self, *args) -> None:
        pass


def test_languages(page: Page, url: str) -> None:
    page.goto(url)
    expect(page.locator('#status')).to_have_text('Planner')
    for code, label, query in [
        ('en', NAMES['en']['Armor_Medium_FourTowers'], NAMES['zh']['Armor_Medium_FourTowers']),
        ('ru', NAMES['ru']['Armor_Medium_FourTowers'], NAMES['de']['Armor_Medium_FourTowers']),
    ]:
        expect(page.locator('html')).to_have_attribute('lang', code)
        page.click('#labButton')
        page.locator('#labTabs button').nth(2).click()
        page.locator('#labBody input[type=search]').fill(query)
        expect(page.locator('.itemGrid .subCard b').first).to_have_text(label)
        page.click('#labClose')
        page.click('#language')
        expect(page.locator('#status')).to_have_text(RU['Planner'] if code == 'en' else 'Planner')
    page.goto(url + '?lang=ja')
    expect(page.locator('#status')).to_have_text('Planner')
    expect(page.locator('html')).to_have_attribute('lang', 'en')


def test_control_layout(browser, engine: str, url: str) -> None:
    """Check actual boxes and Safari form styling, including the iPhone in-app viewport."""
    page = browser.new_page(
        viewport={'width': 430, 'height': 727},
        device_scale_factor=3,
        is_mobile=engine != 'firefox',
        has_touch=True,
    )
    page.set_default_timeout(6000)

    def controls(selector: str, count: int, *, same_row: bool = True) -> None:
        boxes = page.locator(selector).evaluate_all(script('tests/session-probes.ts', 'controlBoxes'))
        assert len(boxes) == count, (selector, boxes)
        mobile_portrait = page.viewport_size['width'] < 850 and page.viewport_size['height'] > 560
        size = 44 if mobile_portrait else 40
        for box in boxes:
            assert box['height'] == size and not box['native'], (selector, boxes)
            assert box['radius'] == boxes[0]['radius'], (selector, boxes)
            assert box['x'] >= -0.5 and box['x'] + box['width'] <= page.viewport_size['width'] + 0.5, (
                boxes
            )
        if selector == '#controls button':
            assert page.locator('#controls').evaluate(script('tests/session-probes.ts', 'fitsWidth')), (
                boxes
            )
        if same_row:
            for a, b in zip(boxes, boxes[1:], strict=False):
                assert abs(a['y'] - b['y']) < 0.5 and a['x'] + a['width'] <= b['x'] + 0.5, boxes

    for lang in ('ru', 'en'):
        page.goto(url + '?lang=' + lang)
        page.locator('#steps button').first.wait_for(state='attached')
        for width, height in [(320, 568), (390, 844), (844, 390), (1024, 768), (1440, 900), (430, 727)]:
            page.set_viewport_size({'width': width, 'height': height})
            controls('#classPick, #runButton, #language', 3)
            stacked = width < 460 or (width <= 540 and height > 560)
            controls('#tier, .toolset', 2, same_row=not stacked)
            if stacked:
                tier = page.locator('#tier').bounding_box()
                tools = page.locator('.toolset').bounding_box()
                assert tools['y'] >= tier['y'] + tier['height']
            header = page.locator('header').first.bounding_box()
            assert header['height'] <= (54 if width >= 850 else 50)
            map_top = page.locator('#map').bounding_box()['y']
            for selector in ('#tier', '.toolset'):
                box = page.locator(selector).bounding_box()
                assert map_top - box['y'] - box['height'] >= (8 if width >= 850 else 5)
            if width >= 850:
                controls('#controls button', 4)
                page.click('#complete')
                controls('#controls button', 4)
                page.click('#complete')
        page.tap('#guide')
        page.locator('#steps button').nth(2).tap()
        page.tap('#guide')
        controls('#controls button', 4)
        page.tap('#complete')
        controls('#controls button', 4)
        assert page.locator('#steps label').nth(2).bounding_box()['height'] == 44
        page.tap('#closeRoute')
        for opener, closer, selector, count in [
            ('runButton', 'closeRuns', '#runName, #createRun button', 2),
            ('directory', 'libClose', '#term, #kind, #which', 3),
            ('sendPlan', 'closeShare', '#shareActions button, #toLive', 4),
            ('labButton', 'labClose', '#labClose, #armorPick, #labBody .primary', 3),
            (
                'showTracker',
                'closeTracker',
                '#closeTracker, #cards article:first-child input[type=number]',
                2,
            ),
        ]:
            page.tap('#' + opener)
            controls(selector, count, same_row=False)
            page.tap('#' + closer)
    page.close()


def test_route_taps(page: Page, url: str) -> None:
    """A tap on a painted number must only open its own step."""
    page.goto(url)
    page.locator('#steps button').first.wait_for(state='attached')
    for tier, count in enumerate((14, 9, 8, 16)):
        page.select_option('#tier', index=tier)
        page.wait_for_function(script('tests/session-probes.ts', 'spotsReady'), arg=count)
        for index in range(count):
            # Selecting a step can move nearby numbers on the next paint.
            x, y = page.evaluate(script('tests/session-probes.ts', 'spotCenter'), index)
            page.touchscreen.tap(x, y)
            # Let the browser finish dispatching any compatibility click.
            page.evaluate(script('tests/session-probes.ts', 'settle'))
            assert page.is_visible('#closeRoute'), (tier, index)
            assert page.locator('#steps button').nth(index).get_attribute('aria-current') == 'step', (
                tier,
                index,
            )
            assert page.locator('#steps input:checked').count() == 0, (tier, index)
            page.tap('#closeRoute')


def test_site(page: Page, url: str, server: ProjectServer) -> str:
    requested: list[str] = []
    page.on('request', lambda req: requested.append(req.url))
    page.goto(url + '?lang=ru')
    expect(page.locator('#status')).to_have_text(RU['Planner'])
    expect(page.locator('#offlineStatus')).to_have_text(RU['Available offline'], timeout=15000)
    second = page.locator('#steps button').nth(1)
    page.click('#show')
    page.check('#veil')
    expect(second).to_contain_text('•••')
    page.uncheck('#veil')
    page.click('#closeLayers')
    expect(second).not_to_contain_text('•••')
    for hero, count in [('BlackSmith', 14), ('Warrior', 16), ('Thief', 18), ('Hunter', 15)]:
        page.select_option('#classPick', hero)
        page.click('#showTracker')
        page.locator('#tabsLive button').nth(2).click()
        expect(page.locator('#cards article')).to_have_count(count)
        page.click('#closeTracker')
    page.click('#showTracker')
    page.locator('#tabsLive button').first.click()
    expect(page.locator('#cards article')).to_have_count(12)
    page.locator('#cards .pick').nth(7).click()
    page.click('[data-pin="t/sharp_eye"]')
    page.locator('#tabsLive button').nth(6).click()
    expect(page.locator('#cards article')).to_have_count(47)
    page.locator('#cards article').first.locator('button').last.click()
    page.click('#closeTracker')
    page.locator('#steps input').first.click()
    page.click('#journalBtn')
    for tab, n in enumerate([263, 36, 18]):
        page.locator('#libSections button').nth(tab).click()
        expect(page.locator('#libRows article')).to_have_count(n)
    page.locator('#libSections button').first.click()
    expect(page.locator('.locateNote')).to_have_count(24)
    page.fill('#term', 'n1016')
    page.click('.locateNote')
    expect(page.locator('#info')).to_contain_text(RU['Record of the Collider Warden'])
    page.click('#close')
    page.click('#journalBtn')
    page.fill('#term', 'n1017')
    page.click('.locateNote')
    expect(page.locator('#info')).to_contain_text(RU['Bell ringer’s note'].split()[-1])
    page.click('#close')
    page.click('#directory')
    page.select_option('#which', '')
    places, total = library_record_counts()
    expect(page.locator('#kind option[value="9"]')).to_have_count(0)
    expect(page.locator('#libRows article[data-group="9"]')).to_have_count(0)
    expect(page.locator('#libRows article')).to_have_count(total)
    expect(
        page.locator(
            '#libRows article:not([data-group="16"],[data-group="17"],[data-group="18"],[data-group="21"],[data-group="22"],[data-group="23"])'
        )
    ).to_have_count(places)
    expect(page.locator('#kind option[value="19"]')).to_have_count(0)
    page.fill('#term', 'light-185885')
    page.locator('#libRows button').first.click()
    expect(page.locator('#info')).to_contain_text(RU['Unlit at start'])
    expect(page.locator('#info')).to_contain_text(RU['Use the linked switch.'])
    expect(page.locator('#info')).to_contain_text('194.31')
    page.click('#close')
    page.click('#directory')
    page.select_option('#which', '')
    page.fill('#term', '181008')
    page.locator('#libRows button').first.click()
    expect(page.locator('#guide')).to_have_attribute('aria-expanded', 'false')
    expect(page.locator('#info')).to_contain_text(RU['Chest'])
    page.click('#info .objectsBar button:last-child')
    page.click('#exExit')
    expect(page.locator('#object3')).to_have_text(RU['Chest'])
    page.click('#top3')
    expect(page.locator('#top3')).to_have_attribute('aria-pressed', 'true')
    page.click('#locate3')
    assert '#181008' in page.locator('#info details').text_content()
    page.click('#close')
    for tier in range(4):
        page.select_option('#tier', index=tier)
        page.click('#reliefBtn')
        page.click('#exExit')
        page.click('#plus3')
        expect(page.locator('#terrain')).to_be_visible()
        page.click('#settings3')
        page.uncheck('#points3')
        page.uncheck('#walls3')
        page.click('#closeSettings3')
        page.wait_for_function(script('tests/session-probes.ts', 'floorSample'))
        xy = page.locator('#terrain').evaluate(script('tests/session-probes.ts', 'floorSample'))
        assert xy, tier
        page.mouse.click(*xy)
        expect(page.locator('#read3')).to_contain_text('Y ')
        page.click('#settings3')
        page.check('#walls3')
        page.check('#points3')
        page.click('#closeSettings3')
        page.click('#locate3')
        expect(page.locator('#relief')).not_to_be_visible()
        assert page.locator('#tier').evaluate(script('tests/session-probes.ts', 'selectedTier')) == tier
    page.click('#sendPlan')
    link = page.input_value('#shareUrl')
    assert link.startswith(url + '?lang=ru#plan=')
    encoded = urlsplit(link).fragment[5:]
    payload = json.loads(base64.urlsafe_b64decode(encoded + '==='))
    assert set(payload) == {
        'format',
        'class',
        'order',
        'goals',
        'targets',
        'wishes',
        'pins',
        'config',
        'gear',
    }
    assert payload['class'] == 'Hunter' and payload['order'][0][0] == 1
    assert payload['goals'] == ['sharp_eye']
    unexpected = [
        urlsplit(r)._replace(query='', fragment='').geturl()
        for r in requested
        if not r.startswith(url) or urlsplit(r).path.endswith('/state')
    ]
    assert not unexpected, unexpected
    server.offline = True
    page.reload()
    expect(page.locator('#classPick')).to_have_value('Hunter')
    expect(page.locator('#pins')).to_contain_text('45')
    expect(page.locator('#steps input').first).to_be_checked()
    server.offline = False
    return link


def test_storage_shape(page: Page, url: str) -> None:
    """Valid JSON of the wrong shape must fall back without changing stored data."""
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    failures = page.evaluate(script('tests/session-probes.ts', 'storageProblems'))
    assert not failures, failures


def test_backup(page: Page, url: str) -> None:
    page.set_default_timeout(8000)
    page.on('dialog', lambda d: d.accept('Test build') if d.type == 'prompt' else d.accept())
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    page.select_option('#classPick', 'Thief')
    page.click('#guide')
    page.locator('#steps input').first.click()
    page.click('#showTracker')
    page.locator('#cards input[type=number]').first.fill('1')
    page.locator('#cards input[type=number]').first.blur()
    page.click('#closeTracker')
    page.click('#labButton')
    armor = page.select_option('#armorPick', index=1)[0]
    page.click('#labBody .primary')
    page.locator('#labTabs button').nth(1).click()
    expect(page.locator('#labBody')).to_contain_text('Test build')
    expect(page.locator('#labBody .labRow .grow div').first).to_have_text('Thief')
    expect(page.locator('.backups p')).to_contain_text('all profiles saved at this address')
    expect(page.locator('.backups p')).to_contain_text('Each connected Live tab has its own backup')
    with page.expect_download() as event:
        page.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    content = event.value.path().read_bytes()
    data = json.loads(content)
    assert data['format'] == 'dargroth-local-1'
    assert dict(data['entries'])['atlas.shelf'][0]['plan']['config']['armor'] == armor
    assert any('.count-' in k and v == 1 for k, v in data['entries'])
    before = page.evaluate(script('tests/session-probes.ts', 'localValues'))
    broken = {**data, 'entries': data['entries'] + [data['entries'][0]]}
    with page.expect_event('dialog') as warning:
        page.locator('#labBody input[type=file]').set_input_files(
            {
                'name': 'duplicate.json',
                'mimeType': 'application/json',
                'buffer': json.dumps(broken).encode(),
            }
        )
    assert warning.value.type == 'alert'
    assert page.evaluate(script('tests/session-probes.ts', 'localValues')) == before
    page.evaluate(script('tests/session-probes.ts', 'clearLocal'))
    with page.expect_navigation():
        page.locator('#labBody input[type=file]').set_input_files(
            {'name': 'backup.json', 'mimeType': 'application/json', 'buffer': content}
        )
    expect(page.locator('#classPick')).to_have_value('Thief')
    expect(page.locator('#steps input').first).to_be_checked()
    page.click('#labButton')
    expect(page.locator('#armorPick')).to_have_value(armor)
    page.locator('#labTabs button').nth(1).click()
    expect(page.locator('#labBody')).to_contain_text('Test build')

    # A damaged neighbour must not prevent using or recovering the original build.
    tabs = page.locator('#labTabs button')
    save = page.get_by_role('button', name='Save current build', exact=True)
    delete = page.get_by_role('button', name='Delete · Test build', exact=True)
    save.click()
    page.evaluate(script('tests/session-probes.ts', 'damageSecondBuild'))
    tabs.nth(0).click()
    tabs.nth(1).click()
    notice = 'Some builds could not be read.'
    expect(page.locator('#labBody')).to_contain_text(notice)
    expect(page.get_by_role('button', name='Apply · Test build', exact=True)).to_be_enabled()
    expect(save).to_have_count(0)
    expect(delete).to_have_count(0)
    with page.expect_download() as recovered, page.expect_event('dialog') as prompt:
        page.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    assert prompt.value.type == 'confirm'
    assert prompt.value.message == 'Some entries could not be read. Download a backup of the rest?'
    file = recovered.value.path()
    entries = dict(json.loads(file.read_bytes())['entries'])
    assert entries['atlas.shelf'] == dict(data['entries'])['atlas.shelf']
    with page.expect_navigation(), page.expect_event('dialog') as restore:
        page.locator('#labBody input[type=file]').set_input_files(file)
    assert 'replace your entire list of saved builds' in restore.value.message
    page.click('#labButton')
    tabs.nth(1).click()
    expect(page.locator('#labBody')).not_to_contain_text(notice)
    expect(save).to_be_enabled()
    expect(delete).to_be_enabled()
    for i in (2, 3):
        page.locator('#labTabs button').nth(i).click()
        expect(page.locator('#labBody')).not_to_be_empty()


def test_story(page: Page, url: str) -> None:
    page.set_default_timeout(7000)
    page.goto(url + '?lang=ru')
    expect(page.locator('#status')).to_have_text(RU['Planner'])
    page.select_option('#tier', index=2)
    page.locator('#steps button').nth(1).click()
    page.click('#stageChecks')
    record = page.locator('[data-stage="2_1"] [data-entry="n3007"]')
    record.click()
    expect(record).to_have_text(RU['Found'])
    second = page.locator('[data-stage="2_6"]')
    second.locator('summary').click()
    expect(second.locator('[data-entry="n3007"]')).to_have_text(RU['Found'])
    for n in range(305, 308):
        book = second.locator(f'[data-entry="b{n}"]')
        book.click()
        book.click()
    expect(second.locator('.satisfied')).to_have_count(2)
    page.click('#labClose')
    expect(page.locator('#steps input').nth(6)).not_to_be_checked()
    page.click('#journalBtn')
    page.fill('#term', 'n3007')
    expect(page.locator('#libRows article button')).to_have_text(RU['Found'])
    page.click('#libClose')
    page.click('#sendPlan')
    fragment = urlsplit(page.input_value('#shareUrl')).fragment[5:]
    shared = base64.urlsafe_b64decode(fragment + '===')
    assert b'n3007' not in shared and b'b307' not in shared
    page.click('#closeShare')
    page.select_option('#classPick', 'Hunter')
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    page.select_option('#labBody select', index=2)
    expect(record).to_have_text(RU['Missing'])
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    page.select_option('#classPick', 'BlackSmith')
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    page.select_option('#labBody select', index=2)
    expect(second.locator('.satisfied')).to_have_count(2)
    expect(second).to_contain_text('Great Engineer')


def test_runs(page: Page, url: str) -> None:
    page.set_default_timeout(7500)
    page.on('dialog', lambda d: d.accept())
    page.goto(url + '?lang=ru')
    page.click('#showTracker')
    first = page.locator('#cards article').first
    first.locator('input').fill('19')
    first.locator('.pick').click()
    expect(first.locator('.pick')).to_have_class('pick chosen')
    expect(first).to_contain_text(RU['Remaining '].strip() + ' 1')
    first.locator('[data-pin]').click()
    page.click('#closeTracker')
    page.click('#labButton')
    armor = page.select_option('#armorPick', index=1)[0]
    tab = page.locator('#labTabs button')
    tab.nth(2).click()
    page.select_option('#labBody select', 'ring')
    page.click('[data-want=ring_avallor]')
    tab.nth(4).click()
    expect(page.locator('[data-gear]')).to_have_count(2)
    page.check('[data-gear=ring_avallor]')
    expect(page.locator('#labBody')).to_contain_text('1 / 2')
    tab.nth(3).click()
    page.select_option('#labBody select', index=1)
    page.click('[data-stage="1_6"] summary')
    page.check('[name="outcome-1_6"][value="ring"]')
    page.click('#labClose')
    page.click('#sendPlan')
    value = urlsplit(page.input_value('#shareUrl')).fragment[5:]
    public = json.loads(base64.urlsafe_b64decode(value + '==='))
    assert public['gear'] == ['ring_avallor'] and public['config']['armor'] == armor
    assert not {'outcomes', 'collected', 'name', 'profile'}.intersection(public)
    page.click('#closeShare')
    page.click('#runButton')
    page.fill('#runName', 'Second <slot>')
    page.check('#copyBuild')
    page.click('#createRun button')
    page.reload()
    expect(page.locator('#runButton')).to_contain_text('Second <slot>')
    expect(page.locator('#pins')).to_contain_text('0 / 20')
    page.click('#labButton')
    tab.nth(4).click()
    expect(page.locator('#labBody')).to_contain_text('2 / 2')
    expect(page.locator('[data-gear=ring_avallor]')).not_to_be_checked()
    page.click('#labClose')
    page.click('#runButton')
    page.click('[data-run=plan-BlackSmith]')
    expect(page.locator('#pins')).to_contain_text('19 / 20')
    page.click('#labButton')
    tab.nth(4).click()
    expect(page.locator('[data-gear=ring_avallor]')).to_be_checked()
    tab.nth(3).click()
    page.select_option('#labBody select', index=1)
    expect(page.locator('[name="outcome-1_6"][value="ring"]')).to_be_checked()
    page.click('#labClose')
    page.set_viewport_size({'width': 320, 'height': 568})
    expect(page.locator('#brief')).to_be_visible()
    page.click('#showTracker')
    assert page.locator('#explain').bounding_box()['height'] >= 30
    page.click('#closeTracker')
    assert page.locator('#map').bounding_box()['height'] > 295
    page.click('#directory')
    page.fill('#term', '181057')
    page.locator('#libRows button').first.click()
    expect(page.locator('#info')).to_be_visible()
    assert page.locator('#info').bounding_box()['y'] > page.locator('#map').bounding_box()['y'] + 120
    page.keyboard.press('Escape')
    expect(page.locator('#info')).not_to_be_visible()
    for w, h in [(844, 390), (530, 320), (850, 390)]:
        page.set_viewport_size({'width': w, 'height': h})
        for selector in ('#runButton', '#classPick', '#plus'):
            page.locator(selector).click(trial=True)


def test_live(page: Page) -> None:
    """Replay local game frames without opening a port or needing Unity."""
    page.set_default_timeout(7500)
    origin = 'http://127.0.0.1:19747/'
    frame = {
        'live': True,
        'id': 72,
        'tier': 2,
        'frame': 0,
        'x': 0,
        'y': 0,
        'z': 0,
        'dx': 1,
        'dz': 0,
        'events': ['YargeeBurried'],
        'links': None,
        'hp': 10,
        'maxHp': 24,
        'sp': 3,
        'maxSp': 4,
        'kills': 0,
        'secrets': 0,
        'total': 10,
        'locks': 0,
        'artifacts': 1,
        'quest': {},
        'progress': None,
        'journal': None,
    }

    calls = []
    snapshot = {
        'id': 72,
        'tier': 2,
        'rev': 1,
        'items': [[41, 5, 0, 276, 'bandage']],
        'containers': [[55, 150.066666, 0, 244.099982, False, ['bandage', 'bandage']]],
    }

    def serve(route):
        path = urlsplit(route.request.url).path.lstrip('/') or 'index.html'
        if path == 'loot':
            calls.append(path)
            route.fulfill(json=snapshot.copy())
        elif path == 'state':
            frame['lootRev'] = (
                snapshot['rev']
                if urlsplit(route.request.url).query in ('loot=1', 'creatures=1', 'loot=1&creatures=1')
                else None
            )
            frame['frame'] += 1
            route.fulfill(json=frame.copy())
        else:
            file = (ROOT / path).resolve()
            if ROOT in file.parents and file.is_file():
                route.fulfill(path=file)
            else:
                route.fulfill(status=404)

    page.route(origin + '**', serve)
    page.goto(origin + '?lang=en')
    expect(page.locator('#status')).to_contain_text('72')
    assert not calls
    page.click('#show')
    loose = page.locator('#groups [data-group="19"]')
    containers = page.locator('#groups [data-group="20"]')
    loose.locator('input').check()
    expect(loose.locator('button')).to_have_text('1')
    expect(containers.locator('button')).to_have_text('0')
    loose.locator('button').click()
    expect(page.locator('#info')).to_contain_text('Live · On the ground')
    expect(page.locator('#info details')).to_contain_text('#item-41')
    page.click('#close')
    page.click('#show')
    containers.locator('input').check()
    expect(containers.locator('button')).to_have_text('1')
    page.click('#closeLayers')
    page.click('#directory')
    page.fill('#term', NAMES['de']['bandage'])
    expect(page.locator('#libRows article[data-group="19"]')).to_have_count(1)
    expect(page.locator('#libRows article').first).to_have_attribute('data-group', '19')
    live_result = page.locator('#libRows article[data-group="20"] button')
    live_result.focus()
    page.evaluate(script('tests/session-probes.ts', 'sendLoot'))
    expect(live_result).to_be_focused()
    live_result.click()
    expect(page.locator('#info')).to_contain_text('Bandage ×2')
    expect(page.locator('#info')).to_contain_text('Live · Closed')
    assert len(calls) == 1
    snapshot.update(rev=2, items=[[41, 5.1, 0, 276, 'bandage'], [42, 5.2, 0, 276, 'bandage']])
    expect(loose.locator('button')).to_have_text('2')
    expect(page.locator('#info')).to_be_visible()
    expect(page.locator('#info')).to_contain_text('Bandage ×2')
    # Cycle to a nearby static pin before the Live snapshot changes.
    page.locator('#info [aria-label="Next object"]').click()
    expect(page.locator('#info')).not_to_contain_text('Live · Closed')
    expect(page.locator('#info details')).to_contain_text('#239988')
    expect(page.locator('#info')).to_contain_text('Live · Contents · Bandage ×2')
    snapshot.update(rev=3, items=[], containers=[[55, 150.066666, 0, 244.099982, True, []]])
    expect(loose.locator('button')).to_have_text('0')
    expect(loose.locator('button')).to_be_disabled()
    expect(page.locator('#info')).to_contain_text('Live · Contents · Empty')
    expect(page.locator('#info')).to_be_visible()
    page.locator('#info [aria-label="Previous object"]').click()
    expect(page.locator('#info')).to_contain_text('Empty')
    expect(page.locator('#info')).to_contain_text('Live · Open')
    page.click('#close')
    page.click('#show')
    snapshot.update(rev=4, containers=[[77, 150.4, 0, 244.7, None, None], [78, 5.5, 0, 276, True, []]])
    expect(containers.locator('button')).to_have_text('2')
    page.click('#closeLayers')
    page.click('#directory')
    page.fill('#term', 'container-77')
    page.locator('#libRows button').click()
    expect(page.locator('#info')).to_contain_text('Contents unknown')
    expect(page.locator('#info details')).to_contain_text('#container-77')
    page.click('#show')
    actors = page.locator('#groups [data-group="24"]')
    snapshot.update(rev=5, creatures=[[42, 5, 0, 276, 'SpiderController']])
    actors.locator('input').check()
    expect(actors.locator('button')).to_have_text('1')
    for prefix in ('iso', 'ex'):
        layer = page.locator(f'#{prefix}Groups [data-layer="24"]')
        expect(layer).to_be_checked()
        expect(layer.locator('..').locator('span')).to_have_text('1')
    actors.locator('button').click()
    expect(page.locator('#info')).to_contain_text('Live · Alive')
    expect(page.locator('#info details')).to_contain_text('#creature-42')
    coordinates = page.locator('#info details').text_content()
    snapshot.update(rev=6, creatures=[[42, 6, 0, 276, 'SpiderController']])
    expect(page.locator('#info details')).not_to_have_text(coordinates)
    snapshot.update(rev=7, creatures=[])
    expect(page.locator('#info')).to_be_hidden()
    expect(actors.locator('button')).to_have_text('0')
    assert 'creature-42' not in page.evaluate(script('tests/session-probes.ts', 'localValues'))
    page.click('#show')
    page.check('#veil')
    expect(containers).to_have_count(0)
    expect(actors).to_have_count(0)
    expect(page.locator('.sceneLayers [data-layer="24"]')).to_have_count(0)
    page.click('#closeLayers')
    page.click('#directory')
    expect(page.locator('#kind option[value="19"], #kind option[value="20"]')).to_have_count(0)
    page.fill('#term', 'container-77')
    expect(page.locator('#libRows button')).to_have_count(0)
    page.click('#libClose')
    page.click('#show')
    page.uncheck('#veil')
    page.click('#closeLayers')
    page.click('#guide')
    burial = page.locator('#steps input').nth(7)
    expect(burial).to_be_checked()
    expect(burial).to_be_disabled()
    page.locator('#steps button').nth(3).click()
    page.click('#stageChecks')
    card = page.locator('[data-stage="1_3"]')
    expect(card.locator('[data-entry=n110]')).to_have_text('—')
    expect(card.locator('.textEntry b').first).to_have_text('—')
    frame.update(quest={'diary11': False}, journal={'found': {}, 'supplies': {'coins': 12}})
    expect(card.locator('.textEntry b').first).to_have_text('No')
    frame['quest'] = {'diary11': True, 'aygredOutcome': 'peace'}
    expect(card.locator('.branch .positive')).to_have_text('✓ Peaceful resolution')
    frame['journal']['found']['n110'] = 1
    expect(card.locator('.textEntry b').first).to_have_text('Yes')
    expect(card.locator('.satisfied')).to_have_count(1)
    expect(card.locator('button[data-entry]')).to_have_count(0)
    page.click('#labClose')
    expect(page.locator('#steps input').nth(3)).not_to_be_checked()
    # Before the first progress update there is nothing to pin. Keep the
    # connection message visible without reserving a screen of empty cards.
    page.click('#showTracker')
    expect(page.locator('#explain')).to_contain_text('No progress data')
    expect(page.locator('#tracker > small')).to_be_hidden()
    assert page.locator('#tracker').bounding_box()['height'] < 400
    frame['progress'] = {
        'class': 'Hunter',
        'limit': 3,
        'used': 0,
        'queued': 0,
        'specs': [
            {'id': 'Strength', 'value': 7, 'base': 6, 'max': 12},
            {'id': 'Will', 'value': 5, 'base': 5},
        ],
    }
    page.locator('#tabsLive button').nth(3).click()
    expect(page.locator('#cards .count')).to_have_text(['7', '5'])
    expect(page.locator('#tracker > small')).to_be_visible()
    expect(page.locator('#cards article').first).to_contain_text('Base 6')
    expect(page.locator('#cards article').first).to_contain_text('Maximum 12')
    expect(page.locator('#cards article').last).not_to_contain_text('undefined')
    page.locator('#tabsLive button').nth(7).click()
    expect(page.locator('#cards')).to_contain_text('Coins')
    frame['journal']['supplies'] = {'bandages': 3, 'coins': 12}
    expect(page.locator('#cards')).to_contain_text('Bandages')
    expect(page.locator('#cards')).to_contain_text('Coins')
    page.click('#closeTracker')
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    page.select_option('#labBody select', 'ring')
    page.click('[data-want=ring_avallor]')
    tabs.nth(4).click()
    ring = page.locator('[data-gear=ring_avallor]')
    expect(ring).not_to_be_checked()
    frame['quest']['items'] = ['ring_avallor']
    expect(ring).to_be_checked()
    expect(ring).to_be_disabled()
    frame['quest']['items'] = []
    expect(ring).not_to_be_checked()
    page.click('#labClose')
    page.click('#showTracker')
    frame.update(x=4, z=5)
    expect(page.locator('#status')).to_have_attribute('title', 'X 4   Y 0   Z 5')
    frame.update(id=73, events=[], x=1, z=1, quest=None, journal=None)
    expect(page.locator('#status')).to_contain_text('73')
    expect(containers.locator('button')).to_have_text('0')
    assert 'container-55' not in page.evaluate(script('tests/session-probes.ts', 'localValues'))
    expect(page.locator('#tracker')).not_to_be_visible()
    expect(burial).not_to_be_checked()
    assert len(page.evaluate(script('tests/session-probes.ts', 'localTrails'), [72])[0]) >= 2
    frame.update(events=['YargeeBurried'])
    expect(burial).to_be_checked()
    # Tier 2 chest 239988 is at (150.066666, 0, 244.099982) in game coordinates.
    frame.update(x=147.066666, y=4, z=244.099982)
    page.click('#directory')
    page.fill('#term', '239988')
    result = page.locator('#libRows article').first
    expect(result).not_to_contain_text('Y 0')
    result.locator('button').click()
    page.click('#openRelief')
    summary = page.locator('#read3')
    expect(summary).to_contain_text('From hero 5.0 m')
    expect(summary).not_to_contain_text('Y 0')
    frame.update(y=0)
    expect(summary).to_contain_text('From hero 3.0 m')
    frame.update(live=False)
    expect(summary).not_to_contain_text('From hero')
    expect(summary).to_contain_text('Chests and crates')
    page.click('#reliefClose')
    expect(burial).not_to_be_checked()
    expect(page.locator('#status')).to_have_attribute('title', '')


def test_plan_file(page: Page, url: str, locale: str) -> None:
    page.goto(url + '?lang=' + locale)
    page.locator('#steps button').first.wait_for(state='attached')
    dialogs = []
    accept = False

    def respond(dialog):
        dialogs.append(dialog.message)
        if accept:
            dialog.accept()
        else:
            dialog.dismiss()

    page.on('dialog', respond)
    page.click('#runButton')
    page.fill('#runName', 'Private run 734')
    page.click('#createRun button')
    page.locator('#steps input').first.check()
    page.click('#sendPlan')
    link = page.input_value('#shareUrl')
    hint = page.inner_text('#shareInfo')
    local_hint = (
        'This link works only on this computer. To share the plan, export it and send the file.'
    )
    assert (RU[local_hint] if locale == 'ru' else local_hint) in hint
    expect(page.locator('#shareActions .primary')).to_have_id('exportPlan')
    expect(page.locator('#toLive')).to_have_text(
        RU['Open in Live'] if locale == 'ru' else 'Open in Live'
    )
    page.click('#copyLink')
    expect(page.locator('#shareInfo')).not_to_have_text(hint)
    expect(page.locator('#shareInfo')).to_contain_text(hint)
    with page.expect_download() as dl:
        page.click('#exportPlan')
    data = dl.value.path().read_bytes()
    assert b'Private run 734' not in data
    assert json.loads(data) == json.loads(base64.urlsafe_b64decode(urlsplit(link).fragment[5:] + '==='))
    assert set(json.loads(data)) == set(
        'class config format gear goals order pins targets wishes'.split()
    )
    page.click('#closeShare')
    page.select_option('#classPick', 'Hunter')
    page.click('#sendPlan')

    def upload(b):
        n = len(dialogs)
        with page.expect_event('dialog'):
            page.locator('#planFile').set_input_files(
                dict(name='plan.json', mimeType='application/json', buffer=b)
            )
        assert len(dialogs) == n + 1, dialogs

    upload(b'{}')
    expect(page.locator('#classPick')).to_have_value('Hunter')
    upload(data)
    expect(page.locator('#classPick')).to_have_value('Hunter')
    accept = True
    upload(data)
    expect(page.locator('#classPick')).to_have_value('BlackSmith')
    expect(page.locator('#steps input').first).to_be_checked()
    assert all(
        'BlackSmith' not in x and (RU['Blacksmith'] if locale == 'ru' else 'Blacksmith') in x
        for x in dialogs[1:]
    )
    assert 'Atlas 0.4' not in dialogs[0]


def main() -> None:
    server = ProjectServer(('127.0.0.1', 0), ProjectHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
    errors: list[str] = []
    with sync_playwright() as p:
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(p, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        language = browser.new_page()
        language.on('pageerror', lambda err: errors.append(f'language {err} {err.stack}'))
        test_languages(language, url)
        language.close()
        test_control_layout(browser, engine, url)
        storage = browser.new_page()
        test_storage_shape(storage, url)
        storage.close()
        for locale in ('ru', 'en'):
            files = browser.new_page()
            files.on('pageerror', lambda err: errors.append(f'files {err} {err.stack}'))
            files.set_default_timeout(8000)
            test_plan_file(files, url, locale)
            files.close()
        taps = browser.new_page(
            viewport={'width': 430, 'height': 727},
            has_touch=True,
            is_mobile=engine != 'firefox',
            device_scale_factor=3,
        )
        taps.on('pageerror', lambda err: errors.append(f'taps {err} {err.stack}'))
        test_route_taps(taps, url)
        taps.close()
        runs = browser.new_page()
        runs.on('pageerror', lambda err: errors.append(f'runs {err} {err.stack}'))
        test_runs(runs, url)
        runs.close()
        sender = browser.new_page()
        sender.on('pageerror', lambda err: errors.append(f'sender {err} {err.stack}'))
        link = test_site(sender, url, server)
        sender.close()
        guest = browser.new_page(viewport={'width': 390, 'height': 844})
        guest.on('pageerror', lambda err: errors.append(f'guest {err} {err.stack}'))
        guest.on('dialog', lambda dialog: dialog.accept())
        guest.goto(link)
        expect(guest.locator('#classPick')).to_have_value('Hunter')
        expect(guest.locator('#steps input').first).not_to_be_checked()
        expect(guest.locator('#pins')).to_contain_text('45')
        assert guest.url == url + '?lang=ru'
        guest.click('#showTracker')
        expect(guest.locator('#cards .chosen')).to_have_count(1)
        guest.click('#closeTracker')
        plan = json.loads(base64.urlsafe_b64decode(urlsplit(link).fragment[5:] + '==='))
        for field in ('config', 'gear', 'location'):
            incomplete = {**plan, 'class': 'Warrior', 'config': plan['config'].copy()}
            del (incomplete['config'] if field == 'location' else incomplete)[field]
            with guest.expect_event('dialog') as rejection:
                guest.locator('#planFile').set_input_files(
                    {
                        'name': 'incomplete.json',
                        'mimeType': 'application/json',
                        'buffer': json.dumps(incomplete).encode(),
                    }
                )
            assert rejection.value.type == 'alert'
            expect(guest.locator('#classPick')).to_have_value('Hunter')
        guest.close()
        lab = browser.new_page(viewport={'width': 390, 'height': 844})
        lab.on('pageerror', lambda err: errors.append(f'lab {err} {err.stack}'))
        test_backup(lab, url)
        story = browser.new_page()
        story.on('pageerror', lambda err: errors.append(f'story {err} {err.stack}'))
        test_story(story, url)
        story.close()
        live = browser.new_page()
        live.on('pageerror', lambda err: errors.append(f'live {err} {err.stack}'))
        test_live(live)
        assert not errors, errors
        browser.close()
    server.shutdown()
    print('Passed under /spark-atlas/, offline reload, desktop and mobile plan transfer.')


if __name__ == '__main__':
    main()
