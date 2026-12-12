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
        guest.close()
        lab = browser.new_page(viewport={'width': 390, 'height': 844})
        lab.on('pageerror', lambda err: errors.append(str(err)))
        test_backup(lab, url)
        assert not errors, errors
        browser.close()
    server.shutdown()
    print('Passed under /spark-atlas/, offline reload, desktop and mobile plan transfer.')


if __name__ == '__main__':
    main()
