"""Retry is a user navigation, never permission to read the game."""

import argparse
import json
import os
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
    online = False
    state = dict(live=True, id=706, tier=1, frame=0, x=1, y=2, z=3, dx=0, dz=1)

    def serve(route: Route) -> None:
        request = route.request
        prefix = next((p for p in (SITE, MOD, LOCAL) if request.url.startswith(p)), None)
        if not prefix or request.method != 'GET':
            errors.append(request.url)
            route.abort()
            return
        name = urlsplit(request.url[len(prefix) :]).path or 'index.html'
        if name in ('state', 'loot'):
            if prefix != MOD or request.frame != launcher.main_frame or name != 'state':
                errors.append(request.url)
            calls.append(request.url)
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
        launcher.click('#show')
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

    launcher.goto(SITE + '?lang=en')
    launcher.click('#show')
    expect(launcher.locator('#retryLive')).to_be_hidden()
    install = launcher.locator('#liveHelp a[target="_blank"]')
    expect(install).to_be_visible()
    expect(install).to_have_attribute('rel', 'noreferrer')
    assert install.get_attribute('href').startswith(RELEASE)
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
    launcher.click('#stopWeb')
    expect(status).to_have_text('Game disconnected')
    expect(status).to_have_attribute('title', '')
    expect(live.locator('#loc')).to_be_disabled()
    expect(live.locator('#resetTrack')).to_be_disabled()
    expect(live.locator('#lootStatus')).to_be_hidden()
    expect(live.locator('#retryLive')).to_be_visible()
    expect(live.locator('#liveHelp span')).to_contain_text('Guide → My builds → Download backup')
    count = len(calls)
    # The browser may not clone this tab's session when the player reconnects.
    # The private export must remain useful even with no hero loaded.
    live.click('#closeLayers')
    live.click('#labButton')
    live.get_by_role('tab', name='My builds').click()
    with live.expect_download() as downloaded:
        live.get_by_text('Download backup', exact=True).click()
    entries = dict(json.loads(downloaded.value.path().read_bytes())['entries'])
    assert entries['sid-live04.706.notes'][0][3] == note
    assert entries['sid-live04.706.trail'][0][0] == 1
    live.click('#labClose')
    live.click('#show')
    assert note not in live.locator('#retryLive').get_attribute('href')
    live.locator('#retryLive').press('Enter')
    expect(live.locator('#mapAddress')).to_have_value(SITE)
    expect(live.locator('#launchWeb')).to_be_enabled()
    assert len(calls) == count and not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--web', type=Path, default=Path(__file__).resolve().parents[2] / 'web')
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        recovery(browser.new_context(service_workers='block'), parser.parse_args().web.resolve())
        browser.close()
    print('Map recovery, explicit consent, automatic retry and stale status cleanup passed.')
