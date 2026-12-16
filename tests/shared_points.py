"""Search and follow points that share a transform with another action."""

import json
import os
import threading
from collections import Counter

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ROOT, ProjectHandler, ProjectServer, library_record_counts


def main():
    scenes = json.loads((ROOT / 'data/v0.4/places.json').read_text())['poi']
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        page = browser.new_page()
        failures = []
        page.on('pageerror', lambda e: failures.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        page.wait_for_selector('#steps button', state='attached')
        for tier, rows in enumerate(scenes):
            counts = Counter(row[9] for row in rows)
            page.select_option('#tier', index=tier)
            page.click('#show')
            for group in (10, 11, 12):
                page.check(f'#groups [data-group="{group}"] input')
            page.click('#closeLayers')
            for row in rows:
                group, identifier = row[0], row[9]
                if counts[identifier] == 1:
                    continue
                page.click('#directory')
                page.fill('#term', str(identifier))
                result = page.locator(f'#libRows article[data-group="{group}"]')
                expected = result.locator('b').text_content()
                result.locator('button').click()
                expect(page.locator('#info details')).to_contain_text(f'#{identifier}')
                actual = page.locator('#info h3').inner_text()
                if not expected or actual != expected:
                    failures.append((tier + 1, identifier, group, expected, actual))
                page.click('#close')
        page.click('#directory')
        page.select_option('#which', '')
        expect(page.locator('#kind option[value="9"]')).to_have_count(0)
        for identifier in (244817, 323033, 281865, 364373):
            page.fill('#term', str(identifier))
            expect(page.locator('#libRows article[data-group="9"]')).to_have_count(0)
        page.fill('#term', '')
        entries = page.locator('#libRows article')
        _, total = library_record_counts()
        expect(entries).to_have_count(total)
        expect(page.locator('#libInfo')).to_contain_text(str(total))
        last = entries.last
        expected = last.locator('b').text_content()
        last.locator('button').click()
        expect(page.locator('#info h3')).to_have_text(expected)
        expect(entries).to_have_count(0)
        page.click('#close')
        page.click('#show')
        page.check('#veil')
        page.click('#closeLayers')
        page.click('#directory')
        for group in (4, 10, 11, 13, 15, 19, 20, 21, 22, 23):
            expect(page.locator(f'#kind option[value="{group}"]')).to_have_count(0)
            expect(page.locator(f'#libRows article[data-group="{group}"]')).to_have_count(0)
        browser.close()
        assert not failures, failures


if __name__ == '__main__':
    main()
