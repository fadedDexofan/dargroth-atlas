"""Verify explicit web and local map pairing with an isolated, simulated loopback companion."""

import base64
import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

from playwright.sync_api import BrowserContext, Page, Route, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probes import script

ROOT = Path(__file__).resolve().parents[2] / 'web'
SITE = 'https://fadeddexofan.github.io/dargroth-atlas/'
MOD = 'http://127.0.0.1:19747/'
CONNECT = MOD + 'connect.html?lang=en'
LOOPBACK = 'http://127.0.0.1:8765/'
NESTED = 'http://localhost:8080/' + quote('\u043a\u0430\u0440\u0442\u0430 test/')
MAPS = (SITE, LOOPBACK, NESTED)
REJECTED = (
    'https://example.org/',
    SITE + 'other/',
    'http://localhost.example.org:8765/',
    'http://127.0.0.2:8765/',
    'http://127.1:8765/',
    'http://localhost/',
    'http://localhost:1023/',
    'https://localhost:8765/',
    'http://localhost:19747/',
    MOD,
)
HERO = 739382
LOOT = 'private-loot-328174'
PRIVATE = [str(HERO), LOOT, '850124', '-12.375']


def check_public(value: str) -> None:
    assert not any(secret in value for secret in PRIVATE), value


def hold_enter(page: Page) -> None:
    # The initial keydown moves focus. The next keydown targets the new
    # button before the player has lifted the key.
    page.keyboard.down('Enter')
    page.keyboard.down('Enter')
    page.keyboard.up('Enter')


def exercise(context: BrowserContext) -> None:
    errors = []
    calls = []
    granted = False
    state = {
        'live': True,
        'id': HERO,
        'tier': 1,
        'x': -12.375,
        'y': -1.75,
        'z': 14.5,
        'dx': 1,
        'dz': 0,
        'frame': 0,
        'progress': {'class': 'Hunter', 'limit': 3, 'used': 0, 'queued': 0},
    }

    def serve(route: Route) -> None:
        request = route.request
        url = request.url
        local = url.startswith(MOD)
        prefix = MOD if local else next((site for site in MAPS if url.startswith(site)), None)
        if not prefix or request.method != 'GET':
            errors.append((request.method, url))
            route.abort()
            return
        path = urlsplit(url[len(prefix) :]).path or 'index.html'
        if path in ('state', 'loot'):
            if not (local and granted and request.frame == launcher.main_frame):
                errors.append(('Unexpected game request', url))
                route.abort()
                return
            calls.append(path)
            if path == 'state':
                state['frame'] += 1
                enabled = parse_qs(urlsplit(url).query).get('loot') == ['1']
                route.fulfill(json={**state, 'lootRev': state['tier'] if enabled else None})
            else:
                route.fulfill(
                    json={
                        'id': HERO,
                        'tier': state['tier'],
                        'rev': state['tier'],
                        'hasLoot': True,
                        'items': [],
                        'containers': [[850124, 12.25, -1.75, 14.5, False, [LOOT]]],
                        'creatures': None,
                    }
                )
            return
        file = (ROOT / path).resolve()
        if ROOT in file.parents and file.is_file():
            route.fulfill(path=file)
        else:
            route.fulfill(status=404)

    context.route('**/*', serve)
    context.on('weberror', lambda error: errors.append(str(error.error)))
    context.on('request', lambda req: check_public(req.url))
    launcher = context.new_page()
    # A public copy of the launcher cannot pair. Only show the direction
    # to the mod, without a misleading editable field or dead button.
    launcher.goto(SITE + 'connect.html?lang=en')
    expect(launcher.locator('#connection')).to_contain_text('Start Live from the mod')
    expect(launcher.locator('#mapAddress')).to_be_hidden()
    expect(launcher.locator('#launchWeb')).to_be_hidden()
    launcher.goto(SITE + '?lang=en')
    expect(launcher.locator('#status')).to_have_text('Planner')
    launcher.click('#sendPlan')
    expect(launcher.locator('#shareInfo')).to_contain_text('Anyone with this link')
    expect(launcher.locator('#shareActions .primary')).to_have_id('copyLink')
    expect(launcher.locator('#toLive')).to_have_text('Open in Live')
    launcher.click('#closeShare')
    launcher.click('#show')
    connect = launcher.locator('#connectLive')
    assert connect.evaluate(script('tests/session-probes.ts', 'linkURL')) == CONNECT
    connect.click()
    expect(launcher).to_have_url(CONNECT)
    expect(launcher.locator('#launchWeb')).to_be_visible()
    address = launcher.locator('#mapAddress')
    expect(address).to_have_value(SITE)
    assert len(context.pages) == 1 and not calls and not errors, errors

    expect(address).to_have_attribute('type', 'url')
    expect(launcher.locator('#mapHelp')).to_contain_text('GitHub Pages')
    launch = launcher.locator('#launchWeb')
    for invalid in REJECTED:
        address.fill(invalid)
        assert launch.is_disabled(), invalid
        expect(address).to_have_attribute('aria-invalid', 'true')
        feedback = launcher.locator('#connection')
        expect(feedback).to_contain_text('GitHub Pages')
        field = address.bounding_box()
        status_box = feedback.bounding_box()
        assert 0 <= status_box['y'] - field['y'] - field['height'] <= 16
        address.press('Enter')
    assert len(context.pages) == 1 and not calls and not errors, errors
    for port in (1024, 65535):
        address.fill(f'http://localhost:{port}/')
        expect(launch).to_be_enabled()
        expect(address).to_have_attribute('aria-invalid', 'false')

    for site in MAPS:
        if site == NESTED:
            # Starting from a local copy prefills its URL but still waits for a click.
            launcher.goto(site + '?lang=en')
            expect(launcher.locator('#status')).to_have_text('Planner')
            launcher.click('#show')
            connect.click()
            expect(address).to_have_value(site)
            assert parse_qs(urlsplit(launcher.url).query)['map'] == [site]
            assert len(context.pages) == 1 and not errors, errors
        else:
            address.fill(site)
        paired = site + '?live=1&lang=en'
        state.update(tier=1, x=-12.375)
        calls.clear()
        with launcher.expect_popup() as popup:
            granted = True
            launcher.click('#launchWeb')
        live = popup.value
        expect(address).not_to_be_editable()
        expect(live).to_have_url(paired)
        status = live.locator('#status')
        expect(status).to_contain_text(str(HERO))
        assert 'state' in calls and 'loot' not in calls
        live.click('#show')
        boxes = live.locator('#groups [data-group="20"]')
        boxes.locator('input').check()
        expect(boxes.locator('button')).to_have_text('1')
        boxes.locator('button').click()
        expect(live.locator('#info')).to_contain_text(LOOT)
        assert 'loot' in calls
        live.click('#close')
        live.click('#sendPlan')
        link = live.input_value('#shareUrl')
        assert link.startswith(site + '#plan='), link
        expect(live.locator('#toLive')).to_be_hidden()
        if site == SITE:
            expect(live.locator('#shareInfo')).to_contain_text('without connecting to your game')
            expect(live.locator('#shareActions .primary')).to_have_id('copyLink')
        else:
            expect(live.locator('#shareInfo')).to_contain_text('only on this computer')
            expect(live.locator('#shareActions .primary')).to_have_id('exportPlan')
        decoded = base64.urlsafe_b64decode(urlsplit(link).fragment.removeprefix('plan=') + '===')
        plan = json.loads(decoded)
        assert set(plan) == set('class config format gear goals order pins targets wishes'.split())
        check_public(json.dumps(plan))
        live.click('#closeShare')

        # The same origin and even the same opener are insufficient without the chosen window.
        if site == SITE:
            other = context.new_page()
            other.goto(paired)
        else:
            with launcher.expect_popup() as extra:
                launcher.evaluate(script('tests/session-probes.ts', 'openTab'), paired)
            other = extra.value
            assert other.evaluate(script('tests/session-probes.ts', 'hasOpener'))
        expect(other.locator('#status')).to_have_text('Game disconnected')
        state.update(tier=3, x=-17.25)
        expect(status).to_have_attribute('title', 'X -17.25   Y -1.75   Z 14.5')
        assert live.locator('#tier').evaluate(script('tests/session-probes.ts', 'selectedTier')) == 2
        expect(boxes.locator('button')).to_have_text('1')
        check_public(other.locator('body').inner_text())
        assert other.evaluate(script('tests/session-probes.ts', 'liveSnapshot')) is None
        check_public(other.evaluate(script('tests/session-probes.ts', 'sessionValues')))
        check_public(other.evaluate(script('tests/session-probes.ts', 'localValues')))
        other.close()
        live.click('#sendPlan')
        expect(live.locator('#shareUrl')).to_have_value(link)
        if site == SITE:
            launcher.focus('#stopWeb')
            hold_enter(launcher)
            expect(launch).to_be_focused()
            assert len(context.pages) == 2, 'Disconnect opened another map'
        else:
            launcher.click('#stopWeb')
        expect(status).to_have_text('Game disconnected')
        expect(live.locator('#shareUrl')).to_have_value('')
        expect(live.locator('#shareActions')).to_be_hidden()
        live.click('#closeShare')
        expect(status).to_have_attribute('title', '')
        expect(boxes.locator('button')).to_have_text('0')
        live.click('#sendPlan')
        expect(live.locator('#shareInfo')).to_be_visible()
        expect(live.locator('#shareInfo')).to_contain_text('load a character')
        expect(live.locator('#shareUrl')).to_be_hidden()
        expect(live.locator('#shareUrl')).to_have_value('')
        expect(live.locator('#shareActions')).to_be_hidden()
        live.click('#closeShare')
        granted = False
        expect(address).to_be_editable()
        trail = live.evaluate(script('tests/session-probes.ts', 'sessionTrail'), HERO)
        assert [point[0] for point in trail] == [1, 3], trail
        assert LOOT not in live.evaluate(script('tests/session-probes.ts', 'sessionValues'))
        for page in (launcher, live):
            check_public(page.evaluate(script('tests/session-probes.ts', 'localValues')))
        live.close()
        assert not errors, errors

    # The chosen tab remains the same WindowProxy across a navigation. The origin must still match.
    address.fill(LOOPBACK)
    with launcher.expect_popup() as popup:
        granted = True
        launch.click()
    live = popup.value
    expect(live.locator('#status')).to_contain_text(str(HERO))
    destination = NESTED + '?live=1&lang=en'
    live.evaluate(script('tests/session-probes.ts', 'visit'), destination)
    live.wait_for_url(destination)
    assert live.evaluate(script('tests/session-probes.ts', 'hasOpener'))
    expect(live.locator('#status')).to_have_text('Game disconnected')
    check_public(live.locator('body').inner_text())
    live.close()
    expect(launch).to_be_visible()
    expect(launcher.locator('#stopWeb')).to_be_hidden()
    assert not errors, errors


def recovery(context: BrowserContext) -> None:
    # A reachable address that serves no map, then an unusually slow map.
    reads = []
    errors = []

    def serve(route: Route) -> None:
        url = urlsplit(route.request.url)
        if url.hostname == '127.0.0.1' and url.port == 19747:
            if url.path == '/state':
                reads.append(url.path)
                route.fulfill(json={'live': False})
                return
            file = (ROOT / url.path.lstrip('/')).resolve()
            if ROOT in file.parents and file.is_file():
                route.fulfill(path=file)
                return
        if route.request.url.startswith(SITE):
            route.fulfill(content_type='text/html', body='<title>Loading</title>')
            return
        errors.append(route.request.url)
        route.abort()

    context.route('**/*', serve)
    context.on('weberror', lambda error: errors.append(str(error.error)))
    launcher = context.new_page()
    launcher.clock.install()

    launcher.set_viewport_size({'width': 320, 'height': 568})
    address = launcher.locator('#mapAddress')
    launch = launcher.locator('#launchWeb')
    stop = launcher.locator('#stopWeb')
    feedback = launcher.locator('#connection')
    messages = (
        'Allow pop-ups for 127.0.0.1 in your browser, then try again.',
        'The map hasn’t responded. Check the new tab. If the address is wrong, cancel and try again.',
        'Cancel',
        'Connected. Keep this tab open while you play.',
        'Disconnected. Connect again to open a new map tab.',
    )
    ru = json.loads((ROOT / 'data/v0.4/connect-ru.json').read_text(encoding='utf8'))
    launcher.goto(CONNECT + '#plan=YnVpbGQ')
    address.fill(NESTED)
    launcher.locator('#language').press('Enter')
    expect(launcher.locator('html')).to_have_attribute('lang', 'ru')
    expect(address).to_have_value(NESTED)
    assert urlsplit(launcher.url).fragment == 'plan=YnVpbGQ'
    address.fill('https://example.org/?private=do-not-send')
    launcher.locator('#language').press('Enter')
    expect(launcher.locator('html')).to_have_attribute('lang', 'en')
    assert 'do-not-send' not in launcher.url
    expect(address).to_have_value('')
    expect(launch).to_be_disabled()
    for lang in ('en', 'ru'):
        blocked, waiting, cancel, connected, retry = (
            messages if lang == 'en' else [ru[key] for key in messages]
        )
        launcher.goto(MOD + 'connect.html?lang=' + lang)
        address.fill('https://example.org/')
        expect(address).to_have_attribute('aria-invalid', 'true')
        launcher.locator('#useSite').press('Enter')
        expect(address).to_have_value(SITE)
        expect(address).to_be_focused()
        # An IME may still be confirming the address, including a final
        # keydown marked 229 just outside the composition event pair.
        for ime in ({'isComposing': True}, {'keyCode': 229}):
            address.dispatch_event('keydown', {'key': 'Enter', **ime})
            expect(address).to_be_focused()
        hold_enter(launcher)
        expect(launch).to_be_focused()
        expect(stop).to_be_hidden()
        assert len(context.pages) == 1 and not reads and not errors, errors
        launcher.evaluate(script('tests/connect-probes.ts', 'blockPopup'))
        launch.press('Enter')
        expect(feedback).to_contain_text(blocked)
        expect(launch).to_be_enabled()
        expect(address).to_be_editable()
        assert launcher.locator('html').evaluate(script('tests/session-probes.ts', 'fitsWidth'))
        assert len(context.pages) == 1 and not reads and not errors, errors

        with launcher.expect_popup() as tab:
            launch.focus()
            hold_enter(launcher)
        old = tab.value
        expect(stop).to_have_text(cancel)
        expect(stop).to_be_focused()
        launcher.clock.fast_forward(16_000)
        expect(feedback).to_contain_text(waiting)
        assert launcher.locator('html').evaluate(script('tests/session-probes.ts', 'fitsWidth'))
        hold_enter(launcher)
        expect(launch).to_be_focused()
        expect(address).to_be_editable()
        assert len(context.pages) == 2 and not reads and not errors, errors
        address.press('Enter')
        expect(launch).to_be_focused()
        with launcher.expect_popup() as tab:
            launch.press('Enter')
        live = tab.value
        old.evaluate(script('tests/connect-probes.ts', 'lateHandshake'))
        launcher.clock.fast_forward(16_000)
        expect(feedback).to_contain_text(waiting)
        assert not reads and not errors, errors
        old.close()
        with launcher.expect_request(MOD + 'state'):
            live.evaluate(script('tests/connect-probes.ts', 'lateHandshake'))
        expect(feedback).to_contain_text(connected)
        expect(stop).to_have_text('Disconnect' if lang == 'en' else ru['Disconnect'])
        expect(address).not_to_be_editable()
        launcher.clock.fast_forward(16_000)
        expect(feedback).to_contain_text(connected)
        live.close()
        launcher.clock.fast_forward(2_000)
        expect(feedback).to_contain_text(retry)
        expect(launch).to_be_focused()
        assert reads == ['/state'] and not errors, (reads, errors)
        reads.clear()
    launcher.close()


def main() -> None:
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        recovery(browser.new_context(service_workers='block'))
        exercise(browser.new_context(service_workers='block'))
        browser.close()
    print(
        f'{len(MAPS)} maps, {len(REJECTED)} rejected addresses, isolation, loot and disconnect passed.'
    )


if __name__ == '__main__':
    main()
