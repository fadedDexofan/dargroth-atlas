"""Check the displayed route corpus, diary alternatives and small screen navigation."""

import json
import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_versions(page, parent):
    versions = page.locator(parent + ' .versions')
    expect(versions).to_be_visible()
    package = Path(__file__).resolve().parents[1] / 'package.json'
    version = json.loads(package.read_text())['version']
    expect(versions.locator('.atlasVersion')).to_have_text(version)
    expect(versions.locator('.gameVersion')).to_have_text('0.4.0.2')
    assert versions.evaluate(script('tests/guide-probes.ts', 'versionLabels'))


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for lang in ('en', 'ru'):
            page = browser.new_page(
                viewport={'width': 390, 'height': 844},
                service_workers='block',
                has_touch=True,
                is_mobile=True,
            )
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            wide = page.add_style_tag(
                content='header * { font-family: "DejaVu Sans", sans-serif !important }'
            )
            for width, height in [(320, 568), (386, 844), (844, 390), (1280, 800), (390, 844)]:
                page.set_viewport_size({'width': width, 'height': height})
                check_versions(page, 'header')
                assert page.locator('header').evaluate(script('tests/guide-probes.ts', 'headerWidth'))
            wide.evaluate(script('tests/guide-probes.ts', 'removeElement'))
            assert page.evaluate(script('tests/guide-probes.ts', 'ropeHints'))
            page.click('#openRelief')
            page.click('#goal3')
            term = page.locator('#read3 strong.gameTerm').first
            expect(term).to_have_css('display', 'inline')
            page.click('#reliefClose')
            page.click('#labButton')
            check_versions(page, '#lab')
            page.locator('#labTabs button').nth(3).click()
            assert page.locator('#labTabs').evaluate(script('tests/guide-probes.ts', 'fits'))
            total = 0
            for i in range(4):
                page.select_option('#labBody select', index=i)
                rows = page.locator('.stage')
                total += rows.count()
                assert page.evaluate(script('tests/guide-probes.ts', 'routeTerms'))
            assert total == 47
            page.select_option('#labBody select', index=1)
            entry = page.locator('[data-stage="1_3"]')
            entry.locator('details > summary').first.click()
            pages = entry.locator('.diaryPages')
            expect(pages).to_have_count(1)
            expect(pages.locator('button[data-entry]')).to_have_count(9)
            pages.locator('summary').click()
            labels = pages.locator('[data-entry]').evaluate_all(
                script('tests/guide-probes.ts', 'ariaLabels')
            )
            assert len(set(labels)) == 9
            pages.locator('[data-entry=n110]').click()
            expect(entry.locator('.satisfied')).to_have_count(1)
            expect(entry.locator('.satisfied')).to_contain_text('1 / 1')
            expect(page.locator('#steps input:checked')).to_have_count(0)
            page.close()
            print(lang, '47 hints and nine diary pages verified')
        browser.close()


if __name__ == '__main__':
    main()
