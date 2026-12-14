"""Verify explicit Pages pairing with an isolated, simulated loopback companion."""

import base64
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import BrowserContext, Route, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2] / 'web'
SITE = 'https://fadeddexofan.github.io/dargroth-atlas/'
MOD = 'http://127.0.0.1:19747/'
CONNECT = MOD + 'connect.html?lang=en'
PAIRED = SITE + '?live=1&lang=en'
HERO = 739382
LOOT = 'private-loot-328174'
PRIVATE = [str(HERO), LOOT, '850124', '-12.375']


def check_public(value: str) -> None:
    assert not any(secret in value for secret in PRIVATE), value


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
        if not (local or url.startswith(SITE)) or request.method != 'GET':
            errors.append((request.method, url))
            route.abort()
            return
        prefix = MOD if local else SITE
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
    launcher.goto(SITE + '?lang=en')
    expect(launcher.locator('#status')).to_have_text('Planner')
    launcher.click('#show')
    connect = launcher.locator('#connectLive')
    assert connect.evaluate('el => el.href') == CONNECT
    connect.click()
    expect(launcher).to_have_url(CONNECT)
    expect(launcher.locator('#launchWeb')).to_be_visible()
    assert len(context.pages) == 1 and not calls and not errors, errors

    with launcher.expect_popup() as popup:
        granted = True
        launcher.click('#launchWeb')
    live = popup.value
    expect(live).to_have_url(PAIRED)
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
    assert link.startswith(SITE + '#plan='), link
    decoded = base64.urlsafe_b64decode(urlsplit(link).fragment.removeprefix('plan=') + '===')
    plan = json.loads(decoded)
    assert set(plan) == set('class config format gear goals order pins targets wishes'.split())
    check_public(json.dumps(plan))
    live.click('#closeShare')

    # Another tab on exactly the same origin with the same query has no port.
    other = context.new_page()
    other.goto(PAIRED)
    expect(other.locator('#status')).to_have_text('Game disconnected')
    state.update(tier=3, x=-17.25)
    expect(status).to_have_attribute('title', 'X -17.25   Y -1.75   Z 14.5')
    assert live.locator('#tier').evaluate('el => el.selectedIndex') == 2
    expect(boxes.locator('button')).to_have_text('1')
    check_public(other.locator('body').inner_text())
    assert other.evaluate("async () => (await import('./src/ui.js')).atlasState.live") is None
    check_public(other.evaluate('JSON.stringify(sessionStorage)'))
    launcher.click('#stopWeb')
    expect(status).to_have_text('Game disconnected')
    expect(status).to_have_attribute('title', '')
    expect(boxes.locator('button')).to_have_text('0')
    granted = False
    trail = live.evaluate(
        """async id => {
          const {prefix} = await import('./src/ui.js');
          return JSON.parse(sessionStorage.getItem(prefix + 'sid-live04.' + id + '.trail'));
        }""",
        HERO,
    )
    assert [point[0] for point in trail] == [1, 3], trail
    assert LOOT not in live.evaluate('JSON.stringify(sessionStorage)')
    for page in (launcher, live, other):
        check_public(page.evaluate('JSON.stringify(localStorage)'))
    assert not errors, errors


def main() -> None:
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        exercise(browser.new_context(service_workers='block'))
        browser.close()
    print('Pages pairing, isolated tabs, private plans, loot, tier change and disconnect passed.')


if __name__ == '__main__':
    main()
