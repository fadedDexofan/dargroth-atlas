"""Follow all 47 objectives with a keyboard and with a narrow touch screen."""

import json
import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ROOT, RU, ProjectHandler, ProjectServer


def check(page, url, mobile, lang, places):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url + '?lang=' + lang)
    page.set_default_timeout(8000)
    # Press can dispatch Enter before async startup removes the inert state.
    page.locator('#wrap:not([inert])').wait_for(state='attached')

    def label(text):
        return RU[text] if lang == 'ru' else text

    def activate(control):
        if mobile:
            control.tap()
        else:
            control.press('Enter')

    def walkthrough():
        if mobile:
            activate(page.locator('#guide'))
        activate(page.locator('#walkthrough'))

    walkthrough()
    note_stage = page.locator('[data-stage="0_1"]')
    activate(note_stage.locator('summary').first)
    entry = note_stage.locator('.textEntry').first
    assert entry.evaluate(script('tests/guide-probes.ts', 'noteActions')), (
        'Note location and status must form a single action group'
    )
    activate(note_stage.locator('summary').first)
    # Marking a later entry must leave the keyboard on the same action,
    # even though the recommendation and prerequisite buttons can change.
    late = page.locator('[data-stage="0_11"]')
    activate(late.locator(':scope > details > summary'))
    mark = late.locator('.stageMark')
    for text in ('Mark incomplete', 'Complete step'):
        mark.press('Enter')
        assert mark.inner_text() == label(text)
        expect(mark).to_have_attribute('aria-pressed', str(text == 'Mark incomplete').lower())
        assert mark.evaluate(script('tests/guide-probes.ts', 'focused')), (lang, text, 'lost focus')
    page.locator('#labClose').click()
    if mobile:
        page.tap('#guide')

    visited = 0
    for tier, order in enumerate(places['routeOrder']):
        rows = {r[6]: r for r in places['routes'][tier]}
        for step, key in enumerate(order):
            x, z, name, _, instruction = rows[key][:5]
            walkthrough()
            if page.locator('#labBody select').input_value() != str(tier):
                page.select_option('#labBody select', index=tier)
            current = page.locator(f'[data-stage="{tier}_{step}"]')
            summary = current.locator(':scope > details > summary')
            if current.locator(':scope > details').evaluate(
                script('tests/guide-probes.ts', 'expanded')
            ):
                activate(summary)
            assert current.evaluate(script('tests/guide-probes.ts', 'collapsedActions')), (
                lang,
                tier,
                key,
                'collapsed actions',
            )
            activate(summary)
            title = f'{step + 1} · {label(name)}'
            assert summary.inner_text().endswith(title), (lang, tier, key)
            assert current.locator(':scope > details > p').first.text_content() == label(instruction)
            link = current.locator('.stageMap')
            assert link.get_attribute('aria-label') == label('Show on map') + ' · ' + label(name)
            link.scroll_into_view_if_needed()
            assert current.evaluate(script('tests/guide-probes.ts', 'expandedActions')), (
                lang,
                tier,
                key,
                'overlap or clipped',
            )
            activate(link)
            assert page.evaluate(
                script('tests/guide-probes.ts', 'destination'),
                [tier, step + 1, title, x, z],
            ), (lang, tier, key, 'destination')
            visited += 1
        print(
            lang,
            'tier',
            tier + 1,
            'verified',
            len(order),
            'objective cards and destinations',
            flush=True,
        )
    assert visited == 47 and not errors, errors
    walkthrough()
    assert page.locator('[data-stage="3_15"] > details > summary').evaluate(
        script('tests/guide-probes.ts', 'focused')
    )


def route_focus(page, url, lang, mobile):
    """Keep a keyboard user on the visible action even when the panel or list is rebuilt."""
    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('#steps button', state='attached')
    guide = page.locator('#guide')
    brief = page.locator('#brief')
    walkthrough = page.locator('#walkthrough')
    if mobile:
        guide.press('Enter')
    walkthrough.press('Enter')
    page.locator('[data-stage="0_6"] .stageMap').press('Enter')
    if mobile:
        expect(brief).to_be_focused()
        page.keyboard.press('Enter')
    else:
        expect(walkthrough).to_be_focused()
    active = page.locator('#steps [aria-current=step] span')
    expect(active).to_have_text('7')
    last = page.locator('#steps input').last
    last.focus()
    expect(last).to_be_in_viewport(ratio=1)
    for _ in range(2):
        page.keyboard.press('Space')
        expect(last).to_be_focused()
        expect(last).to_be_in_viewport(ratio=1)
        expect(active).to_have_text('7')
    expect(last).not_to_be_checked()
    if mobile:
        page.locator('#steps button').first.press('Enter')
        expect(brief).to_be_focused()
        page.keyboard.press('Enter')
        expect(active).to_have_text('1')
    page.locator('#closeRoute').press('Enter')
    expect(brief if mobile else guide).to_be_focused()
    expect(page.locator('#route')).to_be_hidden()


def storage_failures(page, url, lang, mobile):
    """A rejected write must not change progress, including on the next successful write."""
    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('#steps button', state='attached')
    reject = script('tests/session-probes.ts', 'failNextWrite')
    if mobile:
        page.click('#guide')
    complete = page.locator('#complete')
    checkbox = page.locator('#steps input').first
    failure = page.locator('#route [role=alert]')
    page.evaluate(reject, '.done')
    complete.press('Enter')
    expect(checkbox).not_to_be_checked(timeout=1000)
    expect(failure).to_be_visible()
    complete.press('Enter')
    expect(checkbox).to_be_checked()
    expect(failure).to_be_hidden()
    page.evaluate(reject, '.done')
    checkbox.press('Space')
    expect(checkbox).to_be_checked()
    expect(checkbox).to_be_focused()
    expect(failure).to_be_visible()
    checkbox.press('Space')
    expect(checkbox).not_to_be_checked()
    expect(failure).to_be_hidden()
    if mobile:
        page.click('#closeRoute')

    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    warning = page.locator('#labBody [role=alert]')
    tier = page.locator('#labBody select')

    def stage(key):
        section = page.locator(f'[data-stage="{key}"]')
        if not section.locator(':scope > details').evaluate(
            script('tests/guide-probes.ts', 'expanded')
        ):
            section.locator(':scope > details > summary').click()
        return section

    mark = stage('0_0').locator('.stageMark')
    page.evaluate(reject, '.done')
    mark.press('Enter')
    expect(mark).to_have_attribute('aria-pressed', 'false', timeout=1000)
    expect(mark).to_be_focused()
    expect(warning).to_be_visible()
    mark.press('Enter')
    expect(mark).to_have_attribute('aria-pressed', 'true')
    expect(warning).to_be_hidden()

    # A failed edit must not advance either copy of the same diary entry.
    tier.select_option(index=2)
    first = stage('2_1').locator('[data-entry=n3007]')
    second = stage('2_6').locator('[data-entry=n3007]')
    before = first.inner_text()
    page.evaluate(reject, '.archive')
    first.press('Enter')
    expect(first).to_have_text(before)
    expect(second).to_have_text(before)
    expect(warning).to_be_visible()
    first.press('Enter')
    found = RU['Found'] if lang == 'ru' else 'Found'
    expect(first).to_have_text(found)
    expect(second).to_have_text(found)
    expect(warning).to_be_hidden()

    # Roll back to the last saved choice, even when it was made after opening the panel.
    tier.select_option(index=1)
    branch = stage('1_3').locator('.branches')
    peace = branch.locator('[value=peace]')
    curse = branch.locator('[value=curse]')
    clear = branch.locator('button')
    page.evaluate(reject, '.outcomes')
    peace.click()
    expect(peace).not_to_be_checked()
    expect(warning).to_be_visible()
    peace.click()
    expect(peace).to_be_checked()
    expect(warning).to_be_hidden()
    page.evaluate(reject, '.outcomes')
    curse.click()
    expect(peace).to_be_checked()
    expect(curse).not_to_be_checked()
    expect(warning).to_be_visible()
    curse.click()
    expect(curse).to_be_checked()
    expect(warning).to_be_hidden()
    page.evaluate(reject, '.outcomes')
    clear.click()
    expect(curse).to_be_checked()
    expect(warning).to_be_visible()
    clear.click()
    expect(curse).not_to_be_checked()
    expect(warning).to_be_hidden()

    # Reload the guide from storage, independently of the previous controls.
    page.reload()
    page.click('#labButton')
    page.locator('#labTabs button').nth(3).click()
    expect(stage('0_0').locator('.stageMark')).to_have_attribute('aria-pressed', 'true')
    tier.select_option(index=1)
    expect(stage('1_3').locator('input:checked')).to_have_count(0)
    tier.select_option(index=2)
    expect(stage('2_1').locator('[data-entry=n3007]')).to_have_text(found)


def mobile_brief_spoilers(page, url, lang):
    guide, title = 'Guide', 'Crimson Swords camp'
    if lang == 'ru':
        guide, title = RU[guide], RU[title]
    brief = page.locator('#brief')
    route = page.locator('#route')
    page.goto(url + '?lang=' + lang)
    expect(brief).to_be_visible()
    expect(brief).to_have_text(f'1 · {title}')
    expect(route).to_be_hidden()
    expect(page.locator('#veil')).not_to_be_checked()

    page.locator('#show').tap()
    page.locator('#veil').check()
    page.locator('#closeLayers').tap()
    expect(route).to_be_hidden()
    expect(brief).to_be_visible()
    expect(brief).to_have_text(guide)

    page.reload()
    expect(page.locator('#veil')).to_be_checked()
    expect(route).to_be_hidden()
    expect(brief).to_be_visible()
    expect(brief).to_have_text(guide)
    brief.press('Enter')
    close = page.locator('#closeRoute')
    expect(route).to_be_visible()
    expect(page.locator('#detail h2')).to_have_text(title)
    expect(close).to_be_focused()
    close.press('Enter')
    expect(route).to_be_hidden()
    expect(brief).to_have_text(guide)
    expect(brief).to_be_focused()

    page.locator('#show').tap()
    page.locator('#veil').uncheck()
    page.locator('#closeLayers').tap()
    expect(brief).to_have_text(f'1 · {title}')


def main():
    places = json.loads((ROOT / 'data/v0.4/places.json').read_text())
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for mobile, lang in [(False, 'en'), (True, 'ru')]:
            page = browser.new_page(
                viewport={'width': 320 if mobile else 1280, 'height': 568 if mobile else 720},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
            check(page, url, mobile, lang, places)
            route_focus(page, url, lang, mobile)
            storage_failures(page, url, lang, mobile)
            page.close()
        for lang in ('en', 'ru'):
            page = browser.new_page(
                viewport={'width': 320, 'height': 568},
                has_touch=True,
                is_mobile=True,
                service_workers='block',
            )
            mobile_brief_spoilers(page, url, lang)
            page.close()
        browser.close()


if __name__ == '__main__':
    main()
