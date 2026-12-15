"""Exercise the calculator with real gear, a saved comparison and unavailable storage."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def check(page, url, lang):
    page.goto(url + '?lang=' + lang)
    page.click('#labButton')
    tier = page.locator('.settings select').nth(1)
    expect(tier).to_be_disabled(timeout=1000)
    page.select_option('#armorPick', index=9)
    expect(tier).to_be_enabled()
    form = page.locator('.settings')
    form.locator('input[type=number]').nth(2).fill('100')
    name = 'A' * 64
    page.once('dialog', lambda dialog: dialog.accept(name))
    page.click('#labBody .primary')
    page.select_option('.buildTools select', index=1)
    # With 100% resistance neither build reaches 80% Darkness. No numerical
    # difference exists, even when comparing a finite time to an infinite one.
    stats = page.locator('.metricsGrid')
    expect(stats).not_to_contain_text('NaN', timeout=1000)
    expect(stats.locator('.stat')).to_have_count(15)
    time = stats.locator('[data-metric=time80]')
    expect(time.locator('b')).to_have_text(RU['Never'] if lang == 'ru' else 'Never')
    expect(time.locator('span')).to_be_hidden()
    expect(page.locator('.armorComparison tbody tr').last).to_contain_text(name)
    resist = form.locator('input[type=number]').nth(2)
    resist.fill('0')
    expect(time.locator('span')).to_be_hidden()
    page.select_option('.buildTools select', index=0)
    page.select_option('#armorPick', index=0)
    expect(tier).to_be_disabled()
    cargo = form.locator('input[type=number]').first
    stable = stats.element_handle()
    cargo.fill('80')
    assert stable.evaluate(script('tests/guide-probes.ts', 'connected'))
    expect(stats.locator('[data-metric=capacity] b')).to_have_text('-52')
    expect(stats.locator('[data-metric=burden] b')).to_have_text('3')
    page.select_option('.buildTools select', index=1)
    expect(page.locator('.armorComparison')).to_be_visible()
    for width, height in [(820, 680), (320, 568), (390, 740), (1280, 720)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert page.locator('#labBody').evaluate(script('tests/guide-probes.ts', 'calculatorLayout')), (
            width,
            lang,
        )
    page.evaluate(script('tests/guide-probes.ts', 'denyWrites'), 'calculator')
    cargo.fill('5')
    expect(cargo).to_have_value('80')
    expect(stats.locator('[data-metric=capacity] b')).to_have_text('-52')
    expect(page.locator('#labBody [role=alert]')).to_be_visible()
    page.locator('#labTabs button').nth(2).click()
    page.locator('.armorCard .itemActions button').nth(1).click()
    expect(page.locator('#labBody [role=alert]')).to_be_visible()
    expect(page.locator('.itemGrid')).to_be_visible()
    wanted = page.locator('.armorCard [data-want]').first
    wanted.click()
    expect(wanted).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#labBody [role=alert]')).to_be_hidden()
    page.evaluate(script('tests/guide-probes.ts', 'denyWrites'), 'all')
    wanted.click()
    expect(wanted).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#labBody [role=alert]')).to_be_visible()
    page.locator('#labTabs button').nth(4).click()
    entry = page.locator('.gearList [data-gear]').first
    entry.click()
    expect(entry).not_to_be_checked()
    expect(page.locator('#labBody [role=alert]')).to_be_visible()
    page.locator('.gearList [data-remove]').first.click()
    expect(entry).to_be_visible()
    page.reload()
    page.click('#labButton')
    page.set_viewport_size({'width': 390, 'height': 740})
    page.click('#labClose')
    page.click('#labButton')
    expect(page.locator('.armorComparison')).to_be_hidden()
    expect(stats).to_be_in_viewport()
    tier = page.locator('.settings select').nth(1)
    expect(tier).to_be_disabled(timeout=1000)
    page.select_option('#armorPick', index=9)
    expect(tier).to_be_enabled()
    expect(page.locator('.armorComparison')).to_be_in_viewport()
    page.locator('.settings summary').click()
    expect(resist).to_be_visible()
    page.locator('.toResults').press('Enter')
    expect(page.locator('.armorComparison')).to_be_focused()
    expect(page.locator('.armorComparison')).to_be_in_viewport()

    page.locator('#labTabs button').nth(1).click()
    page.once('dialog', lambda dialog: dialog.accept('Second'))
    page.click('#labBody .primary')
    expect(page.locator('.savedBuild').last.locator('button').first).to_be_focused()
    confirmations = []

    def confirm(dialog):
        confirmations.append(dialog.message)
        dialog.accept()

    remove = page.locator('.savedBuild .danger')
    expect(remove.last).to_have_accessible_name(
        ('Delete' if lang == 'en' else RU['Delete']) + ' · Second'
    )
    page.once('dialog', confirm)
    remove.last.click()
    assert confirmations[-1].endswith('\nSecond')
    expect(page.locator('.savedBuild .danger')).to_be_focused()
    expect(page.locator('.savedBuild')).to_contain_text(name)

    # Keep both snapshots with the same name. Their actions, prompts and
    # comparison entries should identify which one the player is using.
    page.once('dialog', lambda dialog: dialog.accept(name))
    page.click('#labBody .primary')
    expect(page.locator('.savedBuild b')).to_have_text([name + ' · 1', name + ' · 2'])
    apply = page.locator('.savedBuild').first.locator('button').first
    expect(apply).to_have_accessible_name(
        ('Apply' if lang == 'en' else RU['Apply']) + ' · ' + name + ' · 1'
    )
    page.once('dialog', lambda dialog: dialog.dismiss())
    apply.press('Enter')
    expect(apply).to_be_focused()
    page.once('dialog', confirm)
    apply.press('Enter')
    assert confirmations[-1].endswith('\n' + name + ' · 1')
    expect(page.locator('#labTabs button').first).to_be_focused()
    expect(time.locator('b')).to_have_text(RU['Never'] if lang == 'ru' else 'Never')
    options = page.locator('.buildTools select option')
    for index in [1, 2]:
        expect(options.nth(index)).to_contain_text(name + ' · ' + str(index))

    # Hand-written suffixes stay unambiguous in the delete prompt too.
    page.locator('#labTabs button').nth(1).click()
    for label in ['Anna', 'Anna', 'Anna · 1']:
        page.once('dialog', lambda dialog, label=label: dialog.accept(label))
        page.click('#labBody .primary')
    expect(page.locator('.savedBuild b').filter(has_text='Anna')).to_have_text(
        ['Anna · 2', 'Anna · 3', 'Anna · 1']
    )


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as srv, sync_playwright() as pw:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for lang in ('en', 'ru'):
            page = browser.new_page(service_workers='block')
            check(page, f'http://127.0.0.1:{srv.server_port}{PREFIX}', lang)
            page.close()
        browser.close()
        srv.shutdown()
