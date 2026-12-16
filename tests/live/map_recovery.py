"""Retry is a user navigation, never permission to read the game."""

import argparse
import json
import os
import re
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import BrowserContext, Route, expect, sync_playwright

MOD = 'http://127.0.0.1:19747/'
SITE = 'https://fadeddexofan.github.io/dargroth-atlas/'
LOCAL = 'http://localhost:8080/maps/atlas/'
RELEASE = 'https://github.com/fadedDexofan/dargroth-atlas/releases/tag/'


def recovery(context: BrowserContext, root: Path) -> None:
    calls = []
    errors = []
    held: list[Route] = []
    hold = False
    online = False
    missing = False
    state = dict(live=True, id=706, tier=1, frame=0, x=1, y=2, z=3, dx=0, dz=1)

    def serve(route: Route) -> None:
        request = route.request
        prefix = next((p for p in (SITE, MOD, LOCAL) if request.url.startswith(p)), None)
        if not prefix or request.method != 'GET':
            errors.append(request.url)
            route.abort()
            return
        name = urlsplit(request.url[len(prefix) :]).path or 'index.html'
        if missing and prefix == MOD and name == 'connect.html':
            route.abort('connectionrefused')
            return
        if name in ('state', 'loot'):
            if prefix != MOD or request.frame != launcher.main_frame or name != 'state':
                errors.append(request.url)
            calls.append(request.url)
            if hold and not held:
                held.append(route)
                return
            if online:
                state['frame'] += 1
                route.fulfill(json=state)
            else:
                route.fulfill(status=503)
            return
        path = (root / name).resolve()
        if path.is_file() and (root in path.parents or (root / 'data').resolve() in path.parents):
            route.fulfill(path=path)
        else:
            route.fulfill(status=404)

    context.route('**/*', serve)
    context.on('weberror', lambda error: errors.append(str(error.error)))
    launcher = context.new_page()
    ru = json.loads((root / 'data/v0.4/ru.json').read_text())
    for site, lang, label in [(SITE, 'en', 'Reconnect'), (LOCAL, 'ru', ru['Reconnect'])]:
        launcher.set_viewport_size(
            {'width': 320, 'height': 568} if lang == 'en' else {'width': 568, 'height': 320}
        )
        launcher.goto(site + '?lang=' + lang + '&live=1')
        launcher.click('#showHelp')
        topic = launcher.locator('[data-topic=live]')
        topic.locator('summary').click()
        text = topic.inner_text()
        assert (
            label in text and (ru['Download backup'] if lang == 'ru' else 'Download backup') in text
        ), text
        assert (ru['Connect to Live'] if lang == 'ru' else 'Connect to Live') not in text, text
        launcher.click('#closeHelp')
        launcher.click('#show')
        expect(launcher.locator('#liveHelp a[target="_blank"]')).to_be_hidden()
        retry = launcher.locator('#retryLive')
        expect(retry).to_be_visible()
        expect(launcher.locator('#loc')).to_be_disabled()
        expect(launcher.locator('#resetTrack')).to_be_disabled()
        expect(retry).to_have_text(label)
        hint = 'Confirm the connection again on the mod page.'
        expect(launcher.locator('#liveHelp span')).to_have_text(hint if lang == 'en' else ru[hint])
        expect(retry).to_have_attribute('rel', 'noreferrer')
        recovery_url = retry.get_attribute('href')
        assert recovery_url.startswith(MOD + 'connect.html?')
        expected = {'lang': [lang]}
        if site == LOCAL:
            expected['map'] = [site]
        assert parse_qs(urlsplit(recovery_url).query) == expected
        assert not calls and not errors, errors
        retry.click()
        expect(launcher.locator('#mapAddress')).to_have_value(site)
        assert len(context.pages) == 1 and not calls and not errors, errors

    launcher.set_viewport_size({'width': 390, 'height': 744})
    launcher.goto(SITE + '?lang=en')
    launcher.click('#showHelp')
    topic = launcher.locator('[data-topic=live]')
    topic.locator('summary').click()
    expect(topic.locator('a')).to_be_visible()
    expect(topic.locator('summary')).to_be_in_viewport(ratio=0.99)
    expect(topic.locator('a')).to_be_in_viewport(ratio=0.99, timeout=3000)
    help_link = topic.locator('a').bounding_box()
    assert help_link and help_link['height'] >= 44, help_link
    assert 'Connect to Live' in topic.inner_text() and 'Map address' in topic.inner_text()
    launcher.click('#closeHelp')
    launcher.click('#show')
    expect(launcher.locator('#retryLive')).to_be_hidden()
    install = launcher.locator('#liveHelp a[target="_blank"]')
    expect(install).to_be_visible()
    expect(launcher.locator('#liveHelp span')).to_contain_text('Keep both tabs open')
    expect(launcher.locator('#liveHelp span')).to_contain_text('go back to the planner')
    expect(launcher.locator('#backupLive')).to_be_hidden()
    layer_link = install.bounding_box()
    assert layer_link and layer_link['height'] >= 44, layer_link
    expect(install).to_have_attribute('rel', 'noreferrer')
    version = re.fullmatch(r'Live (\d+\.\d+\.\d+) · Download and setup', install.inner_text())
    assert version, f'Unexpected Live setup label: {install.inner_text()!r}'
    expect(install).to_have_attribute('href', RELEASE + 'live-v' + version[1])
    target = MOD + 'connect.html?lang=en'
    connect = launcher.locator('#connectLive')
    expect(connect).to_have_attribute('href', target)
    missing = True
    with launcher.expect_event(
        'requestfailed', predicate=lambda request: request.url == target
    ) as refused:
        connect.click()
    assert refused.value.failure == 'net::ERR_CONNECTION_REFUSED', refused.value.failure
    assert len(context.pages) == 1 and not calls and not errors, errors
    launcher.go_back()
    expect(launcher.locator('#map')).to_be_visible()
    expect(launcher.locator('#status')).to_have_text('Planner')
    launcher.click('#show')
    expect(launcher.locator('#connectLive')).to_have_attribute('href', target)
    missing = False
    launcher.click('#connectLive')
    expect(launcher.locator('#launchWeb')).to_be_enabled()
    assert not calls and not errors, errors
    with launcher.expect_popup() as launched:
        launcher.click('#launchWeb')
    live = launched.value
    status = live.locator('#status')
    expect(status).to_have_text('Game disconnected')
    expect(live.locator('#loc')).to_be_disabled()
    live.click('#show')
    expect(live.locator('#liveHelp')).to_be_visible()
    expect(live.locator('#connectLive')).to_have_text('Return to planner')
    assert calls and not errors, errors
    online = True
    expect(status).to_contain_text('706')
    expect(live.locator('#loc')).to_be_enabled()
    expect(live.locator('#resetTrack')).to_be_enabled()
    expect(live.locator('#liveHelp')).to_be_hidden()
    expect(live.locator('#metrics')).to_have_text('')
    live.click('#closeLayers')
    note = 'private-note-706'
    live.once('dialog', lambda prompt: prompt.accept(note))
    live.click('#marker')
    live.locator('#map').click(position={'x': 164, 'y': 251})
    live.click('#show')
    live.locator('#groups [data-group="20"] input').check()
    expect(live.locator('#lootStatus')).to_be_visible()
    # The player can also follow Reconnect while the mod returns 503.
    online = False
    expect(status).to_have_text('Game disconnected')
    expect(live.locator('#backupLive')).to_be_visible()
    online = True
    expect(status).to_contain_text('706')
    expect(live.locator('#liveHelp')).to_be_hidden()
    launcher.click('#stopWeb')
    expect(status).to_have_text('Game disconnected')
    expect(status).to_have_attribute('title', '')
    expect(live.locator('#loc')).to_be_disabled()
    expect(live.locator('#resetTrack')).to_be_disabled()
    expect(live.locator('#lootStatus')).to_be_hidden()
    expect(live.locator('#retryLive')).to_be_visible()
    expect(live.locator('#backupLive')).to_be_visible()
    count = len(calls)
    # The browser may not clone this tab's session when the player reconnects.
    # The private export must remain useful even with no hero loaded.
    with live.expect_download() as downloaded:
        live.locator('#backupLive').click()
    expect(live.locator('#liveHelp')).to_be_visible()
    entries = dict(json.loads(downloaded.value.path().read_bytes())['entries'])
    assert entries['sid-live04.706.notes'][0][3] == note
    assert entries['sid-live04.706.trail'][0][0] == 1
    assert note not in live.locator('#retryLive').get_attribute('href')
    live.locator('#retryLive').press('Enter')
    expect(live.locator('#mapAddress')).to_have_value(SITE)
    expect(live.locator('#launchWeb')).to_be_enabled()
    assert len(calls) == count and not errors, errors

    # Change position to distinguish a restored trail from its first new sample.
    state.update(x=75, z=36)
    # A fresh launcher has no opener from which to inherit the old tab's private data.
    launcher = context.new_page()
    launcher.goto(SITE + '?lang=en')
    launcher.click('#show')
    launcher.click('#connectLive')
    expect(launcher.locator('#launchWeb')).to_be_enabled()
    assert len(calls) == count
    with launcher.expect_popup() as launched:
        launcher.click('#launchWeb')
    restored = launched.value
    expect(restored.locator('#status')).to_contain_text('706')
    restored.click('#labButton')
    restored.get_by_role('tab', name='My builds').click()
    with restored.expect_download() as empty:
        restored.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    fresh = dict(json.loads(empty.value.path().read_bytes())['entries'])
    assert 'sid-live04.706.notes' not in fresh
    assert fresh['sid-live04.706.trail'][0] != entries['sid-live04.706.trail'][0]
    prompts = []

    def accept(dialog):
        prompts.append(dialog.message)
        dialog.accept()

    restored.on('dialog', accept)
    with restored.expect_file_chooser() as upload:
        restored.get_by_text('Restore backup', exact=True).click()
    # Keep one real snapshot outstanding until pagehide. The bridge rejects
    # that request when closing the old document, after the import commits.
    hold = True
    launcher.wait_for_event('request', predicate=lambda req: req.url.startswith(MOD + 'state'))
    with restored.expect_event('domcontentloaded'):
        upload.value.set_files(
            {
                'name': 'Dargroth-private.json',
                'mimeType': 'application/json',
                'buffer': downloaded.value.path().read_bytes(),
            }
        )
    assert len(held) == 1
    held[0].abort()  # Release the intercepted request after the old document is gone.
    assert len(prompts) == 1 and 'Restore backup?' in prompts[0], prompts
    expect(restored.locator('#status')).to_contain_text('706')
    expect(restored.locator('#loc')).to_be_enabled()
    expect(launcher.locator('#stopWeb')).to_have_text('Disconnect')
    restored.click('#labButton')
    restored.get_by_role('tab', name='My builds').click()
    with restored.expect_download() as exported:
        restored.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    result = dict(json.loads(exported.value.path().read_bytes())['entries'])
    assert result['sid-live04.706.notes'] == entries['sid-live04.706.notes']
    assert result['sid-live04.706.trail'][0] == entries['sid-live04.706.trail'][0]
    assert result['sid-live04.706.trail'][-1] == fresh['sid-live04.706.trail'][-1]
    assert len(calls) > count and not errors, errors

    # A player can tick off a step, erase the trail and then disconnect. Other
    # profiles and manual progress still belong to this tab.
    restored.click('#labClose')
    restored.set_viewport_size({'width': 1280, 'height': 800})
    state.update(id=707)
    expect(restored.locator('#status')).to_contain_text('707')
    restored.click('#complete')
    restored.click('#show')
    held.clear()
    launcher.wait_for_event('request', predicate=lambda req: req.url.startswith(MOD + 'state'))
    restored.click('#resetTrack')
    expect(restored.locator('#resetTrack')).to_be_enabled()
    launcher.click('#stopWeb')
    expect(restored.locator('#status')).to_have_text('Game disconnected')
    expect(restored.locator('#backupLive')).to_be_visible()
    assert len(held) == 1
    held[0].abort()
    restored.click('#closeLayers')
    restored.click('#labButton')
    restored.get_by_role('tab', name='My builds').click()
    with restored.expect_download() as progress:
        restored.locator('.backups').get_by_role('button', name='Download backup', exact=True).click()
    saved = dict(json.loads(progress.value.path().read_bytes())['entries'])
    assert saved['sid-live04.707.trail'] == []
    assert any(saved['sid-live04.707.done'].values())
    assert saved['sid-live04.706.notes'] == entries['sid-live04.706.notes']

    # Reloading without a launcher loses the hero, but not the saved tab.
    launcher.close()
    restored.goto(SITE + '?lang=ru&live=1')
    restored.click('#show')
    expect(restored.locator('#backupLive')).to_have_text(ru['Download backup'])
    with restored.expect_download() as again:
        restored.locator('#backupLive').click()
    expect(restored.locator('#liveHelp')).to_be_visible()
    assert dict(json.loads(again.value.path().read_bytes())['entries']) == saved
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--web', type=Path, default=Path(__file__).resolve().parents[2] / 'web')
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        recovery(browser.new_context(service_workers='block'), parser.parse_args().web.resolve())
        browser.close()
    print('Map recovery, explicit consent, automatic retry and stale status cleanup passed.')
