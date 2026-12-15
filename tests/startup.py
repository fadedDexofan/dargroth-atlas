"""Recover from a failed first visit without losing the requested URL."""

import base64
import hashlib
import json
import os
import re
import threading
from contextlib import suppress
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ROOT, RU, ProjectHandler, ProjectServer


def check(browser, base, resource, lang, size):
    page = browser.new_page(
        viewport={'width': size[0], 'height': size[1]}, service_workers='block', has_touch=lang == 'ru'
    )
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    url = f'{base}?lang={lang}&from=test#shared-point'
    pattern = '**/' + resource

    def fail(route):
        if resource == 'interactions.json':
            # An older file parses successfully, then fails the join after Promise.all.
            data = route.fetch().json()
            del data[0]['pouches']
            route.fulfill(json=data)
        else:
            route.fulfill(status=503)

    page.route(pattern, fail)
    page.goto(url)
    text = 'Could not load the map. Check your connection.'
    expect(page.locator('#startup [role="alert"]')).to_have_text(RU[text] if lang == 'ru' else text)
    retry = page.get_by_role('button', name=RU['Reload'] if lang == 'ru' else 'Reload')
    expect(retry).to_be_in_viewport(ratio=1)
    expect(retry).to_be_focused()
    assert retry.bounding_box()['height'] >= 44
    expect(page.locator('#startup [role="status"]')).to_be_hidden()
    expect(page.locator('#loc')).to_be_disabled()
    expect(page.locator('header[inert], #wrap[inert]')).to_have_count(2)
    page.unroute(pattern)
    if lang == 'ru':
        retry.tap()
    else:
        retry.press('Enter')
    expect(page.locator('header[inert], #wrap[inert], #startup')).to_have_count(0, timeout=30000)
    expect(page).to_have_url(url)
    expect(page.locator('html')).to_have_attribute('lang', lang)
    page.click('#showHelp')
    expect(page.locator('#helpDialog')).to_be_visible()
    assert not errors, errors
    page.close()
    print(lang, resource, 'recovered')


def check_without_three(browser, base):
    page = browser.new_page(service_workers='block')
    errors = []
    requests = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def fail(route):
        requests.append(route.request.url)
        route.fulfill(status=503)

    page.route('**/src/three.js', fail)
    page.goto(base + '?lang=en')
    expect(page.locator('#startup')).to_have_count(0, timeout=15000)
    page.click('#directory')
    page.fill('#term', '205877')
    page.locator('#libRows article > button').click()
    expect(page.locator('#info details')).to_contain_text('#205877')
    page.click('#openRelief')
    expect(page.locator('#terrain[data-renderer]')).to_be_visible()
    expect(page.locator('#read3')).to_contain_text('Grindstone')
    # Only the preload should have requested Three before the first 3D visit.
    assert len(requests) == 1, requests
    page.click('#explore3')
    expect(page.locator('#explorer[open][data-state="error"]')).to_be_visible()
    expect(page.locator('#exStatus')).to_contain_text('Could not load the scene')
    expect(page.locator('#exStatus')).to_be_visible()
    page.click('#exPlan')
    expect(page.locator('#info details')).to_contain_text('#205877')
    expect(page.locator('#openRelief')).to_be_focused()
    # Chromium can retry a failed preload when the module is first imported.
    assert len(requests) <= 2, requests
    assert not errors, errors
    page.close()
    print('A missing 3D engine leaves the plan, search and relief usable')


def integrity(data):
    return b'sha256-' + base64.b64encode(hashlib.sha256(data).digest())


WORKER_MODULES = {'floor-worker.js': 'viewport.js', 'room-worker.js': 'rooms.js'}


class OfflineServer(ProjectServer):
    fail_notice = True
    candidate = ''
    failures = 0
    locale_sent: threading.Event
    mixed_index = False
    recovered = False
    stale_validators = 0


class OfflineHandler(ProjectHandler):
    server: OfflineServer
    locale_path = 'data/v0.4/ru.json'
    locale = json.dumps({**RU, 'Planner': 'New release'}, ensure_ascii=False).encode()

    restored_notice = (ROOT / 'NOTICE.txt').read_bytes() + b'\nUpdated notice\n'

    def send_asset(self, data, mime, policy='no-store'):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', policy)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        name = urlsplit(self.path).path.removeprefix(PREFIX)
        if self.server.fail_notice and name == 'NOTICE.txt':
            self.server.failures += 1
            return self.send_error(503)
        candidate = self.server.candidate
        if candidate and name == 'sw.js':
            # Change the worker bytes and namespace without relying on a specific revision.
            source = (Path(self.directory) / name).read_bytes()
            data, count = re.subn(
                rb'(const cacheKey = [^;\n]+);', rb"\1 + ':" + candidate.encode() + b"';", source
            )
            assert count == 1
            if candidate == 'mixed':
                original = (Path(self.directory) / self.locale_path).read_bytes()
                assert data.count(integrity(original)) == 1
                data = data.replace(integrity(original), integrity(self.locale))
            if candidate == 'restored':
                previous = integrity((ROOT / 'NOTICE.txt').read_bytes())
                assert data.count(previous) == 1
                data = data.replace(previous, integrity(self.restored_notice))
            return self.send_asset(data, 'text/javascript')
        if candidate == 'restored' and name == 'NOTICE.txt':
            # Extracting a new local map can restore an older modification time.
            # A timestamp-only server then validates bytes from the previous version.
            if 'If-Modified-Since' in self.headers:
                self.server.stale_validators += 1
                self.send_response(304)
                self.end_headers()
                return
            return self.send_asset(self.restored_notice, 'text/plain; charset=utf-8')
        # Chromium can cancel sibling requests after a 503 or a digest mismatch.
        with suppress(BrokenPipeError, ConnectionResetError):
            if self.server.recovered and not name:
                return self.send_error(503)
            if name.removeprefix('src/') in WORKER_MODULES.values():
                data = (Path(self.directory) / name).read_bytes()
                if self.server.recovered:
                    data += (
                        '\n' + script('tests/startup-probes.ts', 'markUpdatedModule') + '();'
                    ).encode()
                return self.send_asset(data, 'text/javascript')
            if name == 'data/v0.4/backing-4.json':
                data = b'[]' if self.server.recovered else (Path(self.directory) / name).read_bytes()
                return self.send_asset(data, 'application/json')
            if candidate == 'mixed' and name == self.locale_path:
                self.send_asset(self.locale, 'application/json', 'public, max-age=3600')
                self.server.locale_sent.set()
                return
            if candidate == 'mixed' and name == 'index.html':
                # The new translation has a valid digest. Only the HTML is inconsistent.
                self.server.mixed_index = self.server.locale_sent.wait(timeout=10)
                data = (Path(self.directory) / name).read_bytes() + b'<!-- mixed -->'
                return self.send_asset(data, 'text/html')
            super().do_GET()


def stop_workers(page):
    session = page.context.new_cdp_session(page)
    try:
        session.send('ServiceWorker.enable')
        session.send('ServiceWorker.stopAllWorkers')
    finally:
        session.detach()


def check_worker_versions(page):
    workers = {worker.url.rsplit('/', 1)[-1]: worker for worker in page.workers}
    assert WORKER_MODULES.keys() <= workers.keys(), workers.keys()
    versions = {
        key: workers[key].evaluate(script('tests/startup-probes.ts', 'workerVersion'), module)
        for key, module in WORKER_MODULES.items()
    }
    assert versions == {
        key: {'updated': False, 'length': (ROOT / 'src' / module).stat().st_size}
        for key, module in WORKER_MODULES.items()
    }, versions


def check_failed_install(browser):
    with OfflineServer(('127.0.0.1', 0), OfflineHandler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        badge = page.locator('#offlineStatus')
        page.goto(url + '?lang=en')
        expect(page.locator('#status')).to_have_text('Planner')
        expect(badge).to_have_text('Offline cache unavailable', timeout=15000)
        assert server.failures
        page.context.set_offline(True)
        expect(page.locator('#connectionWarning')).to_have_text('Offline')
        page.context.set_offline(False)
        expect(page.locator('#connectionWarning')).to_have_text('')
        expect(badge).to_have_text('Offline cache unavailable')

        # A fresh registration can succeed after the same user reloads.
        server.fail_notice = False
        page.reload()
        expect(badge).to_have_text('Available offline', timeout=30000)

        # An interrupted upgrade must not invalidate that working installation.
        server.candidate = 'interrupted'
        server.fail_notice = True
        failures = server.failures
        assert page.evaluate(script('tests/startup-probes.ts', 'updateResult')) == 'rejected'
        assert server.failures > failures
        expect(badge).to_have_text('Available offline')
        # A mixed release can return 200 for every file and still fail installation.
        server.fail_notice = False
        server.locale_sent = threading.Event()
        server.candidate = 'mixed'
        failures = server.failures
        result = page.evaluate(script('tests/startup-probes.ts', 'updateResult'))
        assert server.mixed_index and server.failures == failures
        assert result == 'rejected', 'A worker with mismatched HTML replaced the working installation'
        expect(badge).to_have_text('Available offline')
        server.offline = True
        page.context.set_offline(True)
        expect(badge).to_have_text('Offline')
        response = page.goto(url + '?lang=ru#from-cache')
        assert response and response.from_service_worker
        assert response.body() == (ROOT / 'index.html').read_bytes()
        expect(page.locator('#status')).to_have_text(RU['Planner'], timeout=15000)
        expect(page.locator('header[inert], #wrap[inert], #startup')).to_have_count(0)
        # Headless Shell 151 resets navigator.onLine on navigation even while
        # requests stay blocked. Check the new document, then drive both states
        # without navigating. The origin stays down throughout these checks.
        network = script('tests/startup-probes.ts', 'controlledNetwork')

        def check_connection(online):
            expect(page.locator('#connectionWarning')).to_have_text('' if online else RU['Offline'])
            expect(badge).to_have_text(RU['Available offline' if online else 'Offline'])
            assert page.evaluate(network) is online

        check_connection(page.evaluate(network))
        for online in (True, False, True):
            page.context.set_offline(not online)
            check_connection(online)

        # A server outage leaves navigator.onLine true. A fresh HTTP-cached translation
        # from the rejected update must not leak into the previous offline page.
        response = page.goto(url + 'index.html?lang=ru#server-down')
        assert response and response.from_service_worker
        assert response.body() == (ROOT / 'index.html').read_bytes()
        assert page.evaluate(network) is True
        expect(page.locator('#status')).to_have_text(RU['Planner'], timeout=15000)
        expect(page.locator('header[inert], #wrap[inert], #startup')).to_have_count(0)
        # Simulate an idle worker restart after fallback. When the server returns with
        # different geometry, a late 2.5D request still belongs to the saved document.
        server.recovered = True
        server.offline = False
        stop_workers(page)
        expected = len(json.loads((ROOT / 'data/v0.4/backing-4.json').read_bytes()))
        size = page.evaluate(script('tests/startup-probes.ts', 'tierFourBackingLength'))
        assert size == expected, (size, expected)

        # Only the document returns 503. Its dedicated workers have different
        # client IDs and must not mix modules from the reachable next release.
        server.candidate = ''
        response = page.goto(url + '?lang=en&workers')
        assert response and response.from_service_worker
        expect(page.locator('#startup')).to_have_count(0, timeout=15000)
        page.evaluate(script('tests/startup-probes.ts', 'startRoomWorker'))
        check_worker_versions(page)
        stop_workers(page)
        check_worker_versions(page)

        server.recovered = False
        server.candidate = 'restored'
        result = page.evaluate(script('tests/startup-probes.ts', 'updateResult'))
        assert result == 'updated', ('Restored update failed', server.stale_validators)
        server.offline = True
        response = page.goto(url + 'NOTICE.txt')
        assert response and response.from_service_worker
        body = response.body()
        assert body == OfflineHandler.restored_notice, (response.status, len(body), body[-56:])
        assert not errors, errors
        page.close()
        print('Offline recovery passed for failed installs, interrupted updates and mixed releases')


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        check(browser, base, 'layout.wasm', 'en', (1280, 800))
        check(browser, base, 'interactions.json', 'ru', (320, 568))
        check(browser, base, 'app.js', 'ru', (568, 320))
        check(browser, base, 'guides.json', 'en', (390, 844))
        check_without_three(browser, base)
        check_failed_install(browser)
        browser.close()


if __name__ == '__main__':
    main()
