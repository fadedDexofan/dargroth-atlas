"""Retry is a user navigation, never permission to read the game."""

import argparse
import json
import os
import re
import sys
from collections.abc import Callable
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import BrowserContext, Route, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probes import expect_live_hero, script

MOD = 'http://127.0.0.1:19747/'
SITE = 'https://fadeddexofan.github.io/dargroth-atlas/'
LOCAL = 'http://localhost:8080/maps/atlas/'
RELEASE = 'https://github.com/fadedDexofan/dargroth-atlas/releases/tag/'


def separate(page, *selectors):
    boxes = [page.locator(selector).bounding_box() for selector in selectors]
    for i, a in enumerate(boxes):
        assert a, selectors[i]
        assert a['x'] >= 0 and a['y'] >= 0
        size = page.viewport_size
        assert a['x'] + a['width'] <= size['width'] and a['y'] + a['height'] <= size['height']
        for b in boxes[:i]:
            assert (
                a['x'] + a['width'] <= b['x']
                or b['x'] + b['width'] <= a['x']
                or a['y'] + a['height'] <= b['y']
                or b['y'] + b['height'] <= a['y']
            ), (selectors, boxes)


def check_hud(page, set_live_tier: Callable[[int], None], set_hp: Callable[[int | None], None]):
    page.set_viewport_size({'width': 390, 'height': 844})
    stats = page.locator('#liveDetails')
    metrics = page.locator('#metrics')
    center = page.locator('#loc')
    expect(page.locator('#mapHud #status')).to_contain_text('LIVE · Tier 1')
    expect(page.locator('#readout')).to_have_count(0)
    status = page.locator('#status')
    expect(status).to_have_attribute('title', 'X -57.61   Y 0   Z -177.75')
    status.hover()
    expect(stats).to_have_accessible_name('LIVE · Tier 1')
    expect(stats).to_have_text('LIVE · Tier 1')
    expect(page.get_by_role('button', name='Stats', exact=True)).to_have_count(0)
    expect(page.locator('#liveDot')).to_be_visible()
    expect(page.locator('#liveDot')).to_have_css('background-color', 'rgb(255, 119, 103)')
    box = stats.bounding_box()
    assert box and box['height'] >= 44, box
    expect(stats).to_have_attribute('aria-controls', 'metrics')
    expect(stats).to_have_attribute('aria-expanded', 'false')
    expect(metrics).to_be_hidden()
    expect(center).to_have_accessible_name('Center hero')
    expect(page.locator('#mapNav #loc')).to_be_visible()
    separate(page, '#liveHud', '#mapNav', '#scale')
    stats.press('Space')
    expect(stats).to_be_focused()
    expect(stats).to_have_attribute('aria-expanded', 'true')
    expect(metrics).to_be_visible()
    for value in ('HP 9 / 12', 'SP 4 / 8', 'Kills 3', 'Secrets 1 / 5', 'Locks 2', 'Artifacts 6'):
        expect(metrics).to_contain_text(value)
    separate(page, '#liveHud', '#mapNav', '#scale')
    assert metrics.evaluate(script('tests/session-probes.ts', 'tabIndex')) == -1
    page.set_viewport_size({'width': 390, 'height': 660})
    page.locator('#show').tap()
    page.locator('#mapLayers [data-frame-stats]').check()
    page.locator('#closeLayers').tap()
    page.locator('#directory').tap()
    page.locator('#term').fill('205877')
    page.locator('#libRows article').filter(has_text='#205877').get_by_role('button').tap()
    expect(page.locator('#info')).to_be_visible()
    page.locator('#marker').tap()
    expect(page.locator('#hint')).to_contain_text('Tap the map to add a marker')
    separate(page, '#liveHud', '#hint', '.surface .frameStats', '#mapNav', '#info')
    page.locator('#marker').tap()
    page.set_viewport_size({'width': 390, 'height': 460})
    expect(page.locator('#info')).to_be_visible()
    expect(page.locator('#mapNav #loc')).to_be_visible()
    separate(page, '#liveHud', '#mapNav', '#info')
    center.click(trial=True)
    page.locator('#info #close').click(trial=True)
    expect(metrics).to_have_attribute('tabindex', '0')
    stats.press('Tab')
    expect(metrics).to_be_focused()
    metrics.press('End')
    page.wait_for_function(script('tests/session-probes.ts', 'panelScrolled'), arg='#metrics')
    stats.tap()
    expect(metrics).to_be_hidden()
    separate(page, '#liveHud', '#mapNav', '#info')
    stats.tap()
    expect(metrics).to_have_attribute('tabindex', '0')
    stats.press('Tab')
    expect(metrics).to_be_focused()
    set_hp(None)
    expect(metrics).to_be_hidden()
    expect(status).to_be_focused()
    set_hp(9)
    expect(metrics).to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    expect(metrics).to_have_attribute('tabindex', '-1')
    page.set_viewport_size({'width': 390, 'height': 660})
    page.locator('#show').tap()
    page.locator('#mapLayers [data-frame-stats]').uncheck()
    page.locator('#closeLayers').tap()

    page.locator('#tier').select_option(index=1)
    page.locator('#show').tap()
    page.locator('#heightFilter').select_option(index=2)
    expect(page.locator('#follow')).not_to_be_checked()
    page.locator('#closeLayers').tap()
    expect(page.locator('#hint')).to_contain_text('Below')
    page.locator('#all').tap()
    fitted = page.locator('#scale').inner_text()
    center.press('Enter')
    expect(center).to_be_focused()
    expect(page.locator('#tier option:checked')).to_contain_text('Gates of Dargroth')
    expect(page.locator('#heightFilter option:checked')).to_have_text('All heights')
    expect(page.locator('#scale')).not_to_have_text(fitted)
    expect(page.locator('#follow')).not_to_be_checked()

    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#openRelief').press('Enter')
    page.wait_for_selector('#relief[open]')
    expect(page.locator('#reliefHud #liveHud')).to_be_visible()
    expect(page.locator('#sceneRail #loc')).to_be_visible()
    expect(stats).to_have_attribute('aria-expanded', 'true')
    separate(page, '#liveHud', '#sceneRail')
    center.press('Enter')
    expect(page.locator('#object3')).to_have_text('Hero')
    page.locator('#explore3').press('Enter')
    expect(page.locator('#exploreHud #liveHud')).to_be_visible()
    expect(page.locator('#exploreCenter #loc')).to_be_visible()
    page.wait_for_selector('#explorer[data-state=ready]', timeout=45000)
    separate(page, '#liveHud', '#exploreCenter', '#exMini')
    coords = page.locator('#exCoords')
    expect(coords).not_to_have_text('')
    hero_pose = coords.inner_text()
    page.locator('#exGoal').press('Enter')
    expect(coords).not_to_have_text(hero_pose)
    center.press('Enter')
    expect(coords).to_have_text(hero_pose)
    expect(center).to_be_focused()
    # An authentic snapshot changes only the tier; the old nested maps must close.
    set_live_tier(2)
    expect(page.locator('#explorer')).to_be_hidden()
    expect(page.locator('#relief')).to_be_hidden()
    expect(page.locator('#mapHud #status')).to_contain_text('LIVE · Tier 2')
    expect(page.locator('#mapNav #loc')).to_be_visible()
    set_live_tier(1)
    expect(page.locator('#mapHud #status')).to_contain_text('LIVE · Tier 1')
    expect(page.locator('#mapHud #liveHud')).to_be_visible()
    expect(page.locator('#mapNav #loc')).to_be_visible()
    expect(stats).to_have_attribute('aria-expanded', 'true')
    page.set_viewport_size({'width': 1280, 'height': 800})
    separate(page, '#liveHud', '#mapNav', '#scale')
    stats.press('Enter')
    expect(stats).to_be_focused()
    expect(stats).to_have_attribute('aria-expanded', 'false')
    expect(metrics).to_be_hidden()
    stats.press('Space')
    expect(metrics).to_be_visible()
    expect(stats).to_be_focused()
    set_hp(None)
    expect(stats).to_be_hidden()
    expect(status).to_be_focused()
    expect(status).to_have_text('LIVE · Tier 1')
    expect(page.locator('#liveDot')).to_be_visible()
    expect(metrics).to_be_hidden()
    expect(metrics.locator('b')).to_have_text([''] * 6)
    set_hp(9)
    expect(stats).to_be_visible()
    expect(stats).to_have_attribute('aria-expanded', 'true')
    expect(metrics).to_contain_text('HP 9 / 12')
    page.set_viewport_size({'width': 390, 'height': 744})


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
    expect(launcher.locator('#mapHud #status')).to_have_text('Planner')
    expect(launcher.locator('#liveDetails')).to_be_hidden()
    expect(launcher.locator('#liveDot')).to_be_hidden()
    launcher.click('#show')
    expect(launcher.locator('#connectLive')).to_have_attribute('href', target)
    missing = False
    launcher.click('#connectLive')
    expect(launcher.locator('#launchWeb')).to_be_enabled()
    assert not calls and not errors, errors
    with launcher.expect_popup() as launched:
        launcher.click('#launchWeb')
    live = launched.value
    live.locator('#wrap:not([inert])').wait_for(state='attached', timeout=60000)
    status = live.locator('#status')
    expect(status).to_have_text('Game disconnected')
    expect(live.locator('#loc')).to_be_disabled()
    expect(live.locator('#liveDetails')).to_be_hidden()
    expect(live.locator('#liveDot')).to_be_hidden()
    live.click('#show')
    expect(live.locator('#liveHelp')).to_be_visible()
    expect(live.locator('#connectLive')).to_have_text('Return to planner')
    assert calls and not errors, errors
    online = True
    expect_live_hero(live, 706)
    expect(status).to_have_text('LIVE · Tier 1')
    expect(live.locator('#loc')).to_be_enabled()
    expect(live.locator('#resetTrack')).to_be_enabled()
    expect(live.locator('#liveHelp')).to_be_hidden()
    expect(live.locator('#metrics b')).to_have_text([''] * 6)
    expect(live.locator('#liveDetails')).to_be_disabled()
    live.click('#closeLayers')
    state.update(
        x=-57.61,
        y=0,
        z=-177.75,
        hp=9,
        maxHp=12,
        sp=4,
        maxSp=8,
        kills=3,
        secrets=1,
        total=5,
        locks=2,
        artifacts=6,
    )
    expect(live.locator('#liveDetails')).to_be_visible()

    def set_live_tier(tier):
        state['tier'] = tier

    def set_hp(hp):
        state['hp'] = hp

    check_hud(live, set_live_tier, set_hp)
    note = 'private-note-706'
    live.once('dialog', lambda prompt: prompt.accept(note))
    live.click('#marker')
    live.locator('#map').click(position={'x': 164, 'y': 251})
    live.click('#show')
    live.locator('#groups [data-group="20"] input').check()
    expect(live.locator('#lootStatus')).to_be_visible()
    # The player can also follow Reconnect while the mod returns 503.
    live.click('#closeLayers')
    live.locator('#loc').focus()
    online = False
    expect(status).to_have_text('Game disconnected')
    expect(status).to_be_focused()
    expect(live.locator('#liveDetails')).to_be_hidden()
    expect(live.locator('#liveDot')).to_be_hidden()
    expect(live.locator('#metrics b')).to_have_text([''] * 6)
    expect(live.locator('#mapHud #status')).to_be_visible()
    expect(status).to_have_attribute('title', '')
    expect(live.locator('#loc')).to_be_hidden()
    live.click('#show')
    expect(live.locator('#backupLive')).to_be_visible()
    online = True
    expect_live_hero(live, 706)
    expect(live.locator('#liveDetails')).to_have_attribute('aria-expanded', 'true')
    expect(live.locator('#metrics')).to_contain_text('HP 9 / 12')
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
    retry = live.locator('#retryLive')
    target = MOD + 'connect.html?lang=en'
    expect(retry).to_have_attribute('href', target)
    assert note not in target
    expect(retry).to_be_visible()
    retry.focus()
    expect(retry).to_be_focused()
    # Verify the keyboard gesture and the navigation separately; no new consent is implied.
    retry.press('Enter', no_wait_after=True)
    live.wait_for_url(target, wait_until='commit')
    assert len(context.pages) == 2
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
    expect_live_hero(restored, 706)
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
    expect_live_hero(restored, 706)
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
    expect_live_hero(restored, 707)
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
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        recovery(
            browser.new_context(service_workers='block', has_touch=True),
            parser.parse_args().web.resolve(),
        )
        browser.close()
    print('Map recovery, explicit consent, automatic retry and stale status cleanup passed.')
