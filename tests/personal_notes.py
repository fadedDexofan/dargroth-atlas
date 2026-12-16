"""Check that the map, a private backup and storage agree after edits and failed writes."""

import json
import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_notes(page, url):
    prompts = []
    alerts = []
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def respond(dialog):
        if dialog.type == 'prompt':
            prompts.append(dialog.default_value)
            if answer is None:
                dialog.dismiss()
            else:
                dialog.accept(answer)
        else:
            if dialog.type == 'alert':
                alerts.append(dialog.message)
            dialog.accept()

    def notes():
        state = page.evaluate(script('tests/session-probes.ts', 'noteState'))
        assert state['visible'] == state['saved'], state
        return state['visible']

    page.on('dialog', respond)
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    canvas = page.locator('#map')

    answer = None

    def tap(x, response):
        nonlocal answer
        answer = response
        canvas.click(position={'x': x, 'y': 335})

    for x, answer in [(550, 'First'), (564, 'Second')]:
        page.click('#marker')
        tap(x, answer)
    assert prompts == ['', '']
    before = notes()
    assert [row[3] for row in before] == ['First', 'Second']
    tap(562, None)
    assert prompts[-1] == 'Second', prompts
    assert notes() == before

    for answer in ('Renamed', ''):
        alerts.clear()
        page.evaluate(script('tests/session-probes.ts', 'failNextWrite'), '.notes')
        tap(564, answer)
        assert notes() == before
        assert len(alerts) == 1, alerts
    tap(564, 'Renamed')
    edited = notes()
    assert edited == [before[0], [*before[1][:3], 'Renamed']]

    page.click('#labButton')
    page.locator('#labTabs button').nth(1).click()
    with page.expect_download() as event:
        page.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    data = event.value.path().read_bytes()
    assert dict(json.loads(data)['entries'])['sid-live04.plan-BlackSmith.notes'] == edited
    page.click('#labClose')
    tap(564, '   ')
    assert notes() == [before[0]]
    page.reload()
    expect(page.locator('#status')).to_have_text('Planner')
    assert notes() == [before[0]]

    page.click('#labButton')
    page.locator('#labTabs button').nth(1).click()
    with page.expect_navigation():
        page.locator('#labBody input[type=file]').set_input_files(
            {'name': 'notes.json', 'mimeType': 'application/json', 'buffer': data}
        )
    expect(page.locator('#status')).to_have_text('Planner')
    assert notes() == edited
    assert not errors, errors


def check_builds(page, url):
    alerts = []

    def respond(dialog):
        if dialog.type == 'prompt':
            dialog.accept(name)
        else:
            if dialog.type == 'alert':
                alerts.append(dialog.message)
            dialog.accept()

    page.on('dialog', respond)
    page.goto(url + '?lang=en')
    expect(page.locator('#status')).to_have_text('Planner')
    page.click('#labButton')
    page.locator('#labTabs button').nth(1).click()
    for name in ['First', 'Second']:
        page.get_by_text('Save current build', exact=True).click()
        expect(page.locator('.savedBuild b').last).to_have_text(name)
    titles = page.locator('.savedBuild b')
    expect(titles).to_have_text(['First', 'Second'])
    page.evaluate(script('tests/session-probes.ts', 'failNextWrite'), 'atlas.shelf')
    remove = page.locator('.savedBuild .danger').first
    remove.click()
    assert len(alerts) == 1
    expect(titles).to_have_text(['First', 'Second'])
    remove.click()
    expect(titles).to_have_text(['Second'])
    backup = page.evaluate(script('tests/session-probes.ts', 'backup'))
    assert [row['name'] for row in dict(backup['entries'])['atlas.shelf']] == ['Second']


def check_two_tabs(page, url):
    other = page.context.new_page()
    alerts = []

    def answer(dialog, name):
        if dialog.type == 'alert':
            alerts.append(dialog.message)
        if dialog.type == 'prompt':
            dialog.accept(name)
        else:
            dialog.accept()

    for tab, name in [(page, 'First'), (other, 'Second')]:
        tab.on('dialog', lambda dialog, label=name: answer(dialog, label))
        tab.goto(url + '?lang=en')
        tab.click('#labButton')
        tab.locator('#labTabs button').nth(1).click()
        tab.get_by_text('Save current build', exact=True).click()

    def saved():
        entries = page.evaluate(script('tests/session-probes.ts', 'backup'))['entries']
        return [row['name'] for row in dict(entries)['atlas.shelf']]

    assert saved() == ['First', 'Second']
    page.locator('.savedBuild .danger').first.click()
    assert saved() == ['Second'], 'Deleting First lost a build saved in another tab'
    expect(page.locator('.savedBuild b')).to_have_text(['Second'])
    # The old first row in the other tab now points at a different build.
    other.locator('.savedBuild .danger').first.click()
    assert saved() == ['Second']
    assert len(alerts) == 1 and 'another tab' in alerts[0]
    expect(other.locator('.savedBuild b')).to_have_text(['Second'])
    expect(other.locator('.savedBuild .danger')).to_be_focused()
    other.close()


def check_waiting(page, url):
    # A Live tab with no hero has no profile to attach a note to.
    dialogs = []

    def respond(dialog):
        dialogs.append((dialog.type, dialog.message))
        if dialog.type == 'prompt':
            dialog.accept('Unowned note')
        else:
            dialog.accept()

    page.on('dialog', respond)
    page.goto(url + '?lang=en&live=1')
    expect(page.locator('#status')).to_have_text('Game disconnected')
    page.click('#marker')
    if not dialogs:
        page.locator('#map').click(position={'x': 550, 'y': 335})
    state = page.evaluate(script('tests/session-probes.ts', 'noteState'))
    assert state == {'visible': [], 'saved': []}, state
    assert dialogs == [('alert', 'Load a hero first.')], dialogs


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for check in (check_waiting, check_notes, check_builds, check_two_tabs):
            context = browser.new_context(service_workers='block')
            check(context.new_page(), url)
            context.close()
            print(check.__name__, 'passed')
        browser.close()


if __name__ == '__main__':
    main()
