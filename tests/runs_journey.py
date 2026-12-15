"""Exercise run selection, rename, delete and failed storage writes with the keyboard."""

import json
import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def check(page, url, lang):
    errors = []
    dialogs = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def respond(dialog):
        dialogs.append((dialog.type, dialog.message))
        if dialog.type == 'prompt':
            dialog.accept(rename)
        elif dialog.type == 'confirm' and not remove:
            dialog.dismiss()
        else:
            dialog.accept()

    page.on('dialog', respond)

    def tr(key):
        return RU[key] if lang == 'ru' else key

    def stored():
        return page.evaluate(script('tests/guide-probes.ts', 'runState'))

    page.goto(url + '?lang=' + lang)
    page.wait_for_selector('#steps button', state='attached')
    launcher = page.locator('#runButton')
    field = page.locator('#runName')
    runs = page.locator('#runs')
    rows = page.locator('#runList .line')

    def create(text):
        field.fill(text)
        field.press('Enter')

    def open_runs():
        launcher.press('Enter')
        expect(runs).to_be_visible()

    open_runs()
    field.focus()
    page.keyboard.press('Tab')
    expect(page.locator('#copyBuild')).to_be_focused(timeout=1000)
    page.keyboard.press('Tab')
    expect(page.locator('#createRun button')).to_be_focused()
    create(' First ')
    expect(launcher).to_contain_text('First')
    if page.viewport_size['width'] < 850:
        page.locator('#guide').press('Enter')
    expect(page.locator('#complete')).to_be_visible()
    page.locator('#complete').press('Enter')
    if page.viewport_size['width'] < 850:
        page.locator('#closeRoute').press('Enter')
    open_runs()
    row = rows.nth(1)
    before = stored()
    assert any(k.endswith('.done') for k in before)
    duplicate = 'A run with this name already exists for this class. Choose another name.'
    for name in ('  FIRST ', tr('Default')):
        create(name)
        expect(runs).to_be_visible()
        expect(field).to_be_focused()
        assert not field.evaluate(script('tests/guide-probes.ts', 'validInput'))
        assert stored() == before

    # Deny switching to a new profile, while other writes still work.
    page.evaluate(script('tests/guide-probes.ts', 'denyWrites'), 'runs')
    remove = True
    row.locator('button').last.press('Enter')
    assert dialogs[-1] == ('alert', tr('Browser storage unavailable.'))
    assert stored() == before, 'Failed switch erased the active run'
    expect(runs).to_be_visible()
    create('Other')
    assert stored() == before, 'Failed switch created an orphan run'
    page.evaluate(script('tests/guide-probes.ts', 'restoreStorage'))
    create('   ')
    assert not field.evaluate(script('tests/guide-probes.ts', 'validInput'))
    expect(field).to_be_focused()
    create('Second')
    expect(launcher).to_contain_text('Second')
    open_runs()
    expect(rows).to_have_count(3)
    # Reopen a scrolled dialog on a short viewport. The introduction should be visible.
    viewport = page.viewport_size
    page.set_viewport_size({'width': 320, 'height': 320})
    body = page.locator('#runs .dialogBody')
    field.scroll_into_view_if_needed()
    assert body.evaluate(script('tests/guide-probes.ts', 'scrollTop')) > 0
    page.keyboard.press('Escape')
    open_runs()
    assert body.evaluate(script('tests/guide-probes.ts', 'scrollTop')) == 0
    expect(page.locator('#runHelp')).to_be_in_viewport()
    page.set_viewport_size(viewport)
    expect(page.locator('#runList [aria-current="true"]')).to_contain_text('Second')
    current = rows.filter(has_text='Second')
    rename = 'W' * 42
    active_edit = current.locator('button').nth(1)
    active_edit.press('Enter')
    expect(launcher).to_have_accessible_name(tr('Runs') + ' · ' + rename)
    expect(page.locator('#runList [aria-current="true"]')).to_contain_text(rename)
    expect(page.locator('#runList [aria-current="true"]')).to_have_accessible_name(rename)
    assert page.locator('#runList').evaluate(script('tests/guide-probes.ts', 'fits'))
    rename = 'Second'
    page.keyboard.press('Enter')
    expect(active_edit).to_be_focused()
    first = rows.filter(has_text='First')
    run_id = first.locator('[data-run]').get_attribute('data-run')
    edit = rows.filter(has=page.locator(f'[data-run="{run_id}"]')).locator('button').nth(1)
    before = stored()
    rename = ' second '
    edit.press('Enter')
    assert dialogs[-1] == ('alert', tr(duplicate))
    assert stored() == before
    expect(edit).to_be_focused()
    for rename in ['  ', 'x' * 43, 'Renamed <slot>']:
        edit.press('Enter')
        expect(edit).to_be_focused()
        if len(rename) > 42 or not rename.strip():
            assert dialogs[-1] == ('alert', tr('Enter a run name of up to 42 characters.'))
            expect(first).to_be_visible()
    renamed = rows.filter(has_text='Renamed <slot>')
    delete = renamed.locator('button.danger')
    expect(delete).to_have_accessible_name(tr('Delete') + ' · Renamed <slot>')
    remove = False
    before = stored()
    delete.press('Enter')
    assert dialogs[-1] == ('confirm', tr('Delete this run and all its progress?') + '\nRenamed <slot>')
    assert stored() == before
    expect(delete).to_be_focused()
    remove = True
    delete.press('Enter')
    expect(rows).to_have_count(2)
    assert not any(run_id in key for key in stored())
    assert page.locator('#runList [data-run]:focus').count() == 1
    expect(launcher).to_contain_text('Second')
    page.locator('#runList button.danger').press('Enter')
    expect(runs).not_to_be_visible()
    expect(launcher).to_be_focused()
    open_runs()
    expect(rows).to_have_count(1)
    expect(page.locator('#runList [aria-current="true"]')).to_contain_text(tr('Default'))
    page.keyboard.press('Escape')
    expect(launcher).to_be_focused()
    # Backups can contain separate runs with the same name. Neither run
    # should be lost or renamed merely by opening the dialog.
    keys = ['sid-live04.plan-BlackSmith-' + digit * 24 + '.name' for digit in '12']
    backup = {'format': 'dargroth-local-1', 'entries': [[key, 'Twin'] for key in keys]}
    page.click('#labButton')
    page.locator('#labTabs button').nth(1).click()
    with page.expect_event('framenavigated'):
        page.locator('#labBody input[type=file]').set_input_files(
            {
                'name': 'runs.json',
                'mimeType': 'application/json',
                'buffer': json.dumps(backup).encode(),
            }
        )
    page.wait_for_selector('#steps button', state='attached')
    before = stored()
    open_runs()
    expect(rows).to_have_count(3)
    twins = rows.filter(has_text='Twin')
    expect(twins.locator('[data-run]')).to_have_text(['Twin · 1', 'Twin · 2'])
    assert stored() == before
    rename = 'Different'
    twins.last.locator('button').nth(1).press('Enter')
    expect(twins.locator('[data-run]')).to_have_text('Twin')
    expect(rows.filter(has_text=rename).locator('button').nth(1)).to_be_focused()
    expect(rows).to_have_count(3)
    page.keyboard.press('Escape')

    # A malformed record must not lock the player out of healthy runs or
    # rewrite private progress. Damage only one name in this test profile.
    key = next(
        k for k, value in stored().items() if k.endswith('.name') and json.loads(value) == rename
    )
    page.evaluate(script('tests/session-probes.ts', 'damageRunName'), key)
    before = stored()
    open_runs()
    expect(rows).to_have_count(2)
    expect(twins.locator('[data-run]')).to_have_text('Twin')
    assert stored() == before
    twins.locator('[data-run]').press('Enter')
    expect(launcher).to_contain_text('Twin')
    assert stored()[key] == '{'
    # A short screen should open Share on the privacy explanation, even
    # after scrolling to the local file actions on a previous visit.
    page.set_viewport_size({'width': 640, 'height': 320})
    for _ in range(2):
        page.locator('#sendPlan').press('Enter')
        expect(page.locator('#share .shareSummary')).to_be_in_viewport(ratio=1)
        page.locator('#exportPlan').scroll_into_view_if_needed()
        page.keyboard.press('Escape')
        expect(page.locator('#sendPlan')).to_be_focused()
    assert not errors, errors
    print(lang, 'validated input, focus, storage failure, cancellation and duplicate names', flush=True)


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for lang, width in [('ru', 320), ('en', 1280)]:
            page = browser.new_page(viewport={'width': width, 'height': 640}, service_workers='block')
            check(page, f'http://127.0.0.1:{server.server_port}{PREFIX}', lang)
            page.close()
        browser.close()


if __name__ == '__main__':
    main()
