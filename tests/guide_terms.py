"""Check the displayed route corpus, diary alternatives and small screen navigation."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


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
            page.click('#openRelief')
            page.click('#goal3')
            term = page.locator('#read3 strong.gameTerm').first
            expect(term).to_have_css('display', 'inline')
            page.click('#reliefClose')
            page.click('#labButton')
            page.locator('#labTabs button').nth(3).click()
            assert page.locator('#labTabs').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            total = 0
            for i in range(4):
                page.select_option('#labBody select', index=i)
                rows = page.locator('.stage')
                total += rows.count()
                assert page.evaluate("""async()=>{
                   const {originalRoutes}=await import('./src/ui.js');
                   return Array.from(document.querySelectorAll('.stage')).every(section=>{
                     const [tier,step]=section.dataset.stage.split('_');
                     const p=section.querySelector('details > p');
                     return p.textContent===originalRoutes[tier][step][4] &&
                            p.querySelector('strong[data-term]') && !p.querySelector('strong strong');
                   });
                }""")
            assert total == 47
            page.select_option('#labBody select', index=1)
            entry = page.locator('[data-stage="1_3"]')
            entry.locator('details > summary').first.click()
            pages = entry.locator('.diaryPages')
            expect(pages).to_have_count(1)
            expect(pages.locator('button[data-entry]')).to_have_count(9)
            pages.locator('summary').click()
            labels = pages.locator('[data-entry]').evaluate_all(
                "rows=>rows.map(b=>b.getAttribute('aria-label'))"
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
