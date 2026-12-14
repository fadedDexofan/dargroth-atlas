"""Exercise run selection, rename, delete and failed storage writes with the keyboard."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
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
        return page.evaluate(
            '()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.includes("sid-live04.")||k.includes("atlas.active.")))'
        )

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
    # Deny switching to a new profile, while other writes still work.
    page.evaluate("""()=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v) {
            if (k.includes('atlas.active.')) throw new DOMException('Test quota', 'QuotaExceededError');
            write.call(this,k,v);
        };
        window.restoreStorage=()=>{Storage.prototype.setItem=write};
    }""")
    remove = True
    row.locator('button').last.press('Enter')
    assert dialogs[-1] == ('alert', tr('Browser storage unavailable.'))
    assert stored() == before, 'Failed switch erased the active run'
    expect(runs).to_be_visible()
    create('Other')
    assert stored() == before, 'Failed switch created an orphan run'
    page.evaluate('restoreStorage()')
    create('   ')
    assert not field.evaluate('input=>input.validity.valid')
    expect(field).to_be_focused()
    create('Second')
    expect(launcher).to_contain_text('Second')
    open_runs()
    expect(rows).to_have_count(3)
    expect(page.locator('#runList [aria-current="true"]')).to_contain_text('Second')
    current = rows.filter(has_text='Second')
    rename = 'W' * 42
    active_edit = current.locator('button').nth(1)
    active_edit.press('Enter')
    expect(launcher).to_have_accessible_name(tr('Runs') + ' · ' + rename)
    expect(page.locator('#runList [aria-current="true"]')).to_contain_text(rename)
    assert page.locator('#runList').evaluate('list=>list.scrollWidth<=list.clientWidth+1')
    rename = 'Second'
    page.keyboard.press('Enter')
    expect(active_edit).to_be_focused()
    first = rows.filter(has_text='First')
    run_id = first.locator('[data-run]').get_attribute('data-run')
    edit = rows.filter(has=page.locator(f'[data-run="{run_id}"]')).locator('button').nth(1)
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
    assert not errors, errors
    print(lang, 'validated input, focus, storage failure, cancellation and deletion', flush=True)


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
