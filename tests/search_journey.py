"""Find a specific chest and follow it through the three map views."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def check_collections(page):
    page.wait_for_selector('header:not([inert])')
    opener = page.locator('#journalBtn')
    opener.press('Enter')
    status = page.locator('#libRows article > button')
    term = page.locator('#term')
    size = page.viewport_size
    for kind in ['ach', 'beasts', '']:
        page.select_option('#kind', kind)
        term.fill('' if kind else 'n1017')
        for width, height in [(320, 280), (390, 260), (568, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert status.first.evaluate("""button=>{
              const r=button.getBoundingClientRect();
              const list=button.closest('#libRows').getBoundingClientRect();
              return r.top>=list.top && r.bottom<=list.bottom && r.height>=36
                && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;
            }"""), (kind, width, height, 'Collection action clipped above keyboard')
    page.set_viewport_size(size)
    metadata = page.locator('#libRows article small').inner_text().split(' · ')
    assert metadata[0] != metadata[1], metadata
    term.fill('')
    for kind in ['ach', 'beasts', '']:
        page.select_option('#kind', kind)
        entry = status.nth(13)
        entry.focus()
        before = entry.inner_text()
        scroll = page.locator('#libRows').evaluate('el=>el.scrollTop')
        page.keyboard.press('Enter')
        expect(entry).not_to_have_text(before)
        expect(entry).to_be_focused()
        assert page.locator('#libRows').evaluate('el=>el.scrollTop') == scroll
    # A status change can remove the only matching row.
    term.fill('n1017')
    page.select_option('#which', '0')
    status.press('Enter')
    expect(status).to_have_count(0)
    expect(term).to_be_focused()
    page.select_option('#which', '')
    note = page.locator('#libRows .locateNote')
    name = page.locator('#libRows .bookName').inner_text()
    assert name in note.get_attribute('aria-label')
    note.press('Enter')
    expect(page.locator('#info h3')).to_be_focused()
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()
    expect(page.locator('#info')).to_be_hidden()


def check(page, url, mobile):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url + ('?lang=ru' if mobile else '?lang=en'))
    page.set_default_timeout(30000)
    check_collections(page)
    opener = page.locator('#directory')
    term = page.locator('#term')
    dialog = page.locator('#library')

    def activate(button):
        if mobile:
            button.tap()
        else:
            button.press('Enter')

    activate(opener)
    expect(term).to_be_focused()
    expect(dialog).to_have_accessible_name(RU['Map search'] if mobile else 'Map search')
    expect(page.locator('#libInfo')).to_have_role('status')
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()
    activate(opener)
    # Copy the identifier exactly as it appears in the row. A different
    # tier must be an explicit choice and must keep the type and query.
    page.select_option('#kind', 'scene')
    term.fill('#205877')
    expect(page.locator('#libRows article[data-group]')).to_have_count(1)
    expect(page.locator('#libRows .resultMarker svg path')).to_have_count(1)
    assert page.locator('#libRows .resultStock').evaluate("""stock=>{
      const rect=stock.getBoundingClientRect();
      const action=stock.parentElement.querySelector('button').getBoundingClientRect();
      return rect.top >= action.bottom && rect.right >= action.right - 1;
    }""")
    term.fill('#328587')
    expect(page.locator('#libRows article[data-group]')).to_have_count(0)
    expand = page.locator('#libRows .expandSearch')
    expect(expand).to_be_visible()
    expand.focus()
    page.evaluate("window.dispatchEvent(new Event('atlas-loot'))")
    expect(expand).to_be_focused()
    activate(expand)
    expect(term).to_be_focused()
    expect(term).to_have_value('#328587')
    expect(page.locator('#which')).to_have_value('')
    expect(page.locator('#kind')).to_have_value('scene')
    expect(page.locator('#libRows article')).to_have_count(1)
    expect(page.locator('#libRows article')).to_contain_text('#328587')
    term.fill('#32858')
    expect(page.locator('#libRows article[data-group]')).to_have_count(0)
    expect(expand).to_have_count(0)
    term.press('End')
    term.press('7')
    expect(page.locator('#libRows article[data-group]')).to_have_count(1)
    page.select_option('#kind', '')
    page.select_option('#which', '0')
    term.fill('')
    rows = page.locator('#libRows article[data-group]')
    first = rows.first.element_handle()
    term.fill('205877')
    page.evaluate("window.dispatchEvent(new Event('atlas-loot'))")
    expect(page.locator('#libInfo')).to_contain_text(
        '1 ' + (RU[' of '].strip() if mobile else 'of') + ' 982'
    )
    term.fill('')
    assert first.evaluate('row=>row===document.querySelector("#libRows article")')
    term.fill('2')
    expect(rows).to_have_count(712)
    term.fill('20')
    expect(rows).to_have_count(279)
    term.press('Enter')
    expect(term).to_be_focused()
    term.fill('205877')
    result = page.locator('#libRows article > button')
    expect(result).to_have_count(1)
    if mobile:
        # A reduced viewport approximates the space above a software keyboard.
        for width, height in [(320, 280), (390, 260), (568, 320), (640, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert result.evaluate("""button=>{
              const box=button.getBoundingClientRect();
              const list=document.querySelector('#libRows');
              const area=list.getBoundingClientRect();
              return box.top>=area.top && box.bottom<=area.bottom &&
                box.width>=36 && box.height>=36 && list.scrollWidth<=list.clientWidth &&
                document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===button;
            }"""), (width, height, 'search action clipped')
    else:
        for state in [{'isComposing': True}, {'keyCode': 229}, {'repeat': True}]:
            term.dispatch_event('keydown', {'key': 'Enter', **state})
            expect(term).to_be_focused()
    title = page.locator('#libRows article b').first.text_content()
    action = 'Show on map'
    expect(result).to_have_accessible_name(
        (RU[action] if mobile else action)
        + ' · '
        + title
        + ' · '
        + (RU['Tier '] if mobile else 'Tier ')
        + '1 · #205877'
    )
    if mobile:
        result.tap()
        page.set_viewport_size({'width': 390, 'height': 740})
    else:
        term.press('Enter')
        expect(page.locator('#info h3')).to_be_focused()
        page.keyboard.press('Escape')
        expect(opener).to_be_focused()
        activate(opener)
        term.fill('205877')
        result.press('Enter')
        expect(page.locator('#info h3')).to_be_focused()
    expect(dialog).not_to_be_visible()
    expect(page.locator('#info details')).to_contain_text('#205877')
    for selector, content in [
        ('#openRelief', '#read3'),
        ('#explore3', '#exCard'),
        ('#exPlan', '#info'),
    ]:
        activate(page.locator(selector))
        panel = page.locator(content)
        expect(panel).to_be_visible(timeout=30000)
        expect(panel.locator('.inventory [role="listitem"]')).to_have_count(2)
        expect(panel.locator('.inventory strong')).to_have_text('×5')
    expect(page.locator('#info details')).to_contain_text('#205877')
    assert not errors, errors
    print(
        'Touch' if mobile else 'Keyboard',
        'chest 205877 retained through 2D, relief, 3D and 2D',
        flush=True,
    )


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        for mobile in [True, False]:
            page = browser.new_page(
                viewport={'width': 390 if mobile else 1280, 'height': 740 if mobile else 720},
                has_touch=mobile,
                is_mobile=mobile,
                service_workers='block',
            )
            check(page, f'http://127.0.0.1:{server.server_port}{PREFIX}', mobile)
            page.close()
        browser.close()


if __name__ == '__main__':
    main()
