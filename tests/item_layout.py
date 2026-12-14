"""Check real item rows, keyboard return and the two-action shopping list."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def check(browser, url, lang, width, errors):
    page = browser.new_page(
        viewport={'width': width, 'height': 800}, service_workers='block', has_touch=width < 500
    )
    page.set_default_timeout(5000)
    page.goto(url + '?lang=' + lang)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()

    def capture(view):
        if output := os.getenv('ITEM_SHOTS'):
            page.screenshot(path=Path(output) / f'{lang}-{width}-{view}.png')

    capture('armor')
    cols = page.locator('.armorCard').evaluate_all(
        'cards=>new Set(cards.map(c=>c.getBoundingClientRect().left)).size'
    )
    if width == 1280 and cols < 3:
        errors.append((lang, width, 'armor columns', cols))
    page.locator('.armorCard .itemActions button').nth(1).press('Enter')
    expect(tabs.first).to_be_focused()
    page.keyboard.press('ArrowRight')
    page.keyboard.press('ArrowRight')
    expect(tabs.nth(2)).to_be_focused()
    category = page.locator('#labBody select')
    category.select_option('effect')
    capture('effects')
    if page.locator('.itemStats').evaluate_all("stats=>stats.some(s=>s.textContent.includes('Buff_'))"):
        errors.append((lang, width, 'raw enhancement id'))
    category.select_option('ring')
    page.locator('.itemGrid .subCard:has(.itemMap) [data-want]').first.click()
    tabs.nth(4).click()
    row = page.locator('.gearList .subCard:has(.itemMap)').first
    expect(row.locator('button')).to_have_count(2)
    row.scroll_into_view_if_needed()
    capture('list')
    if not row.evaluate("""row=>{
        const title=row.querySelector('label').getBoundingClientRect();
        const buttons=[...row.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
        return row.scrollWidth<=row.clientWidth+1 && title.width>=180 &&
          (innerWidth>500 || buttons.every(b=>b.top>=title.bottom));
    }"""):
        errors.append((lang, width, 'compressed list title'))
    page.close()


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        errors = []
        for language in ('en', 'ru'):
            for size in (1280, 390, 320):
                check(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', language, size, errors)
        browser.close()
        assert not errors, errors
