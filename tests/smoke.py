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

ROOT = Path(__file__).resolve().parents[1] / 'docs'
PREFIX = '/spark-atlas/'


# Disconnect the origin itself so the service worker keeps running in all engines.
class ProjectServer(ThreadingHTTPServer):
    offline = False

    def verify_request(self, request, client_address) -> bool:
        return not self.offline


class ProjectHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self) -> None:
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return
        self.path = self.path[len(PREFIX) - 1:]
        super().do_GET()

    def log_message(self, *args) -> None:
        pass


def test_site(page: Page, url: str, server: ProjectServer) -> str:
    requested: list[str] = []
    page.on('request', lambda req: requested.append(req.url))
    page.goto(url)
    expect(page.locator('#status')).to_have_text('Планировщик')
    expect(page.locator('#offlineStatus')).to_have_text('Доступно офлайн', timeout=15000)
    second = page.locator('#steps button').nth(1)
    page.check('#veil')
    expect(second).to_contain_text('•••')
    page.uncheck('#veil')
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
    for cat, n in [('', 263), ('ach', 36), ('beasts', 18)]:
        page.select_option('#kind', cat)
        expect(page.locator('#libRows article')).to_have_count(n)
    page.click('#libClose')
    page.click('#directory')
    page.select_option('#which', '')
    expect(page.locator('#libRows article')).to_have_count(2788)
    page.fill('#term', 'сундук')
    page.locator('#libRows button').first.click()
    for tier in range(4):
        page.select_option('#tier', index=tier)
        page.click('#reliefBtn')
        page.click('#plus3')
        expect(page.locator('#terrain')).to_be_visible()
        page.click('#reliefClose')
    page.click('#sendPlan')
    link = page.input_value('#shareUrl')
    assert link.startswith(url + '#plan=')
    encoded = urlsplit(link).fragment[5:]
    payload = json.loads(base64.urlsafe_b64decode(encoded + '==='))
    assert set(payload) == {'format', 'class', 'order', 'goals', 'targets', 'wishes', 'pins', 'config'}
    assert payload['class'] == 'Hunter' and payload['order'][0][0] == 1
    assert payload['goals'] == ['sharp_eye']
    assert all(r.startswith(url) and not r.endswith('/state') for r in requested)
    server.offline = True
    page.reload()
    expect(page.locator('#classPick')).to_have_value('Hunter')
    expect(page.locator('#pins')).to_contain_text('45')
    expect(page.locator('#steps input').first).to_be_checked()
    server.offline = False
    return link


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
    with page.expect_download() as event:
        page.get_by_text('Download backup', exact=True).click()
    content = event.value.path().read_bytes()
    data = json.loads(content)
    assert data['format'] == 'dargroth-local-1'
    assert dict(data['entries'])['atlas.shelf'][0]['plan']['config']['armor'] == armor
    assert any('.count-' in k and v == 1 for k, v in data['entries'])
    before = page.evaluate('JSON.stringify(localStorage)')
    broken = {**data, 'entries': data['entries'] + [data['entries'][0]]}
    with page.expect_event('dialog') as warning:
        page.locator('#labBody input[type=file]').set_input_files(
            {'name': 'duplicate.json', 'mimeType': 'application/json', 'buffer': json.dumps(broken).encode()}
        )
    assert warning.value.type == 'alert'
    assert page.evaluate('JSON.stringify(localStorage)') == before
    page.evaluate('localStorage.clear()')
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
    for i in (2, 3):
        page.locator('#labTabs button').nth(i).click()
        expect(page.locator('#labBody')).not_to_be_empty()


def test_story(page: Page, url: str) -> None:
    page.set_default_timeout(7000)
    page.goto(url)
    expect(page.locator('#status')).to_have_text('Планировщик')
    page.select_option('#tier', index=2)
    page.locator('#steps button').nth(1).click()
    page.click('#stageChecks')
    record = page.locator('[data-stage="2_1"] [data-entry="n3007"]')
    record.click()
    expect(record).to_have_text('Найдено')
    second = page.locator('[data-stage="2_6"]')
    second.locator('summary').click()
    expect(second.locator('[data-entry="n3007"]')).to_have_text('Найдено')
    for n in range(305, 308):
        book = second.locator(f'[data-entry="b{n}"]')
        book.click()
        book.click()
    expect(second.locator('.satisfied')).to_have_count(2)
    page.click('#labClose')
    expect(page.locator('#steps input').nth(6)).not_to_be_checked()
    page.click('#journalBtn')
    page.fill('#term','n3007')
    expect(page.locator('#libRows article button')).to_have_text('Найдено')
    page.click('#libClose')
    page.click('#sendPlan')
    fragment = urlsplit(page.input_value('#shareUrl')).fragment[5:]
    shared = base64.urlsafe_b64decode(fragment + '===')
    assert b'n3007' not in shared and b'b307' not in shared
    page.click('#closeShare')
    page.select_option('#classPick','Hunter')
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    page.select_option('#labBody select',index=2)
    expect(record).to_have_text('Не найдено')
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    page.select_option('#classPick','BlackSmith')
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    page.select_option('#labBody select',index=2)
    expect(second.locator('.satisfied')).to_have_count(2)
    expect(second).to_contain_text('Great Engineer')


def test_live(page: Page) -> None:
    """Replay local game frames without opening a port or needing Unity."""
    page.set_default_timeout(7500)
    origin = 'http://127.0.0.1:19747/'
    frame = {
        'live': True, 'id': 72, 'tier': 2, 'frame': 0, 'x': 0, 'y': 0, 'z': 0,
        'dx': 1, 'dz': 0, 'events': ['YargeeBurried'], 'links': None,
        'hp': 10, 'maxHp': 24, 'sp': 3, 'maxSp': 4, 'kills': 0, 'secrets': 0,
        'total': 10, 'locks': 0, 'artifacts': 1,
        'quest': {}, 'progress': None, 'journal': None,
    }

    def serve(route):
        path = urlsplit(route.request.url).path.lstrip('/') or 'index.html'
        if path == 'state':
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
    burial = page.locator('#steps input').nth(7)
    expect(burial).to_be_checked()
    expect(burial).to_be_disabled()
    page.locator('#steps button').nth(3).click()
    page.click('#stageChecks')
    card = page.locator('[data-stage="1_3"]')
    expect(card.locator('[data-entry=n110]')).to_have_text('—')
    expect(card.locator('.textEntry b').first).to_have_text('—')
    frame.update(quest={'diary11': False}, journal={'found': {}, 'supplies': {'Монеты': 12}})
    expect(card.locator('.textEntry b').first).to_have_text('No')
    frame['quest'] = {'diary11': True}
    frame['journal']['found']['n110'] = 1
    expect(card.locator('.textEntry b').first).to_have_text('Yes')
    expect(card.locator('.satisfied')).to_have_count(1)
    expect(card.locator('button[data-entry]')).to_have_count(0)
    page.click('#labClose')
    expect(page.locator('#steps input').nth(3)).not_to_be_checked()
    frame['progress'] = {'class': 'Hunter', 'limit': 3, 'used': 0, 'queued': 0}
    page.click('#showTracker')
    page.locator('#tabsLive button').nth(7).click()
    expect(page.locator('#cards')).to_contain_text('Coins')
    frame.update(x=4, z=5)
    expect(page.locator('#status')).to_have_attribute('title', 'X 4   Y 0   Z 5')
    frame.update(id=73, events=[], x=1, z=1, quest=None, journal=None)
    expect(page.locator('#status')).to_contain_text('73')
    expect(page.locator('#tracker')).not_to_be_visible()
    expect(burial).not_to_be_checked()
    assert len(page.evaluate("JSON.parse(localStorage.getItem('sid-live04.72.trail'))")) >= 2
    frame.update(events=['YargeeBurried'])
    expect(burial).to_be_checked()
    frame.update(live=False)
    expect(burial).not_to_be_checked()
    expect(page.locator('#status')).to_have_attribute('title','')


def main() -> None:
    server = ProjectServer(('127.0.0.1', 0), ProjectHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
    errors: list[str] = []
    with sync_playwright() as p:
        engine = os.getenv('BROWSER','chromium')
        browser = getattr(p,engine).launch(executable_path=os.getenv('CHROMIUM') if engine=='chromium' else None)
        sender = browser.new_page()
        sender.on('pageerror', lambda err: errors.append(str(err)))
        link = test_site(sender, url, server)
        sender.close()
        guest = browser.new_page(viewport={'width': 390, 'height': 844})
        guest.on('pageerror', lambda err: errors.append(str(err)))
        guest.on('dialog', lambda dialog: dialog.accept())
        guest.goto(link)
        expect(guest.locator('#classPick')).to_have_value('Hunter')
        expect(guest.locator('#steps input').first).not_to_be_checked()
        expect(guest.locator('#pins')).to_contain_text('45')
        assert guest.url == url
        guest.click('#showTracker')
        expect(guest.locator('#cards .chosen')).to_have_count(1)
        guest.click('#closeTracker')
        legacy = json.loads(base64.urlsafe_b64decode(urlsplit(link).fragment[5:] + '==='))
        del legacy['config']
        legacy['class'] = 'Warrior'
        guest.locator('#planFile').set_input_files(
            {'name':'legacy.json','mimeType':'application/json','buffer':json.dumps(legacy).encode()}
        )
        expect(guest.locator('#classPick')).to_have_value('Warrior')
        guest.close()
        lab = browser.new_page(viewport={'width': 390, 'height': 844})
        lab.on('pageerror', lambda err: errors.append(str(err)))
        test_backup(lab, url)
        story = browser.new_page()
        story.on('pageerror', lambda err: errors.append(str(err)))
        test_story(story, url)
        story.close()
        live = browser.new_page()
        live.on('pageerror', lambda err: errors.append(str(err)))
        test_live(live)
        assert not errors, errors
        browser.close()
    server.shutdown()
    print('Passed under /spark-atlas/, offline reload, desktop and mobile plan transfer.')


if __name__ == '__main__':
    main()
