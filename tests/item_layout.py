"""Check real item rows, keyboard return and the two-action shopping list."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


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
    cols = page.locator('.armorCard').evaluate_all(script('tests/item-probes.ts', 'armorColumns'))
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
    if page.locator('.itemStats').evaluate_all(script('tests/item-probes.ts', 'rawEnhancements')):
        errors.append((lang, width, 'raw enhancement id'))
    labels = RU if lang == 'ru' else {}
    weight = labels.get('Weight', 'Weight')
    size = labels.get('Size', 'Size')
    for group, item, value, code in [
        ('key', 'key_bronze', '0', 'XS'),
        ('light', 'lamp_white', '0.6', 'S'),
        ('tool', 'trap_bear', '0.5', 'M'),
    ]:
        value = value.replace('.', ',') if lang == 'ru' else value
        text = f'{weight} {value} · {size} {code}'
        category.select_option(group)
        card = page.locator(f'.itemGrid [data-item="{item}"]')
        expect(card.locator('.itemStats')).to_contain_text(text)
        card.scroll_into_view_if_needed()
        capture(group)
    expect(page.locator('.itemGrid [data-item="trap_usual"] .itemStats')).not_to_contain_text(weight)
    category.select_option('ring')
    page.locator('.itemGrid .subCard:has(.itemMap) [data-want]').first.click()
    tabs.nth(4).click()
    row = page.locator('.gearList .subCard:has(.itemMap)').first
    expect(row.locator('button')).to_have_count(2)
    row.scroll_into_view_if_needed()
    capture('list')
    if not row.evaluate(script('tests/item-probes.ts', 'readableListTitle')):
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
