"""Keyboard navigation in the item guide and the private shopping list."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, RU, ProjectHandler, ProjectServer


def armor_layout(page, search, language):
    # In 0.26.5 the last word of "Rusty armor of the Crimson Swords"
    # shared a line with the action. Compare every row, including absent art.
    for query, count in [('', 110), ('das', 27)]:
        search.fill(query)
        cards = page.locator('.itemGrid .subCard')
        if language == 'en' or not query:
            expect(cards).to_have_count(count)
        if language == 'en' and query:
            expect(cards.first.locator('b').first).to_have_text('Rusty armor of the Crimson Swords')
        for width in [320, 390, 768, 1050, 1280]:
            page.set_viewport_size({'width': width, 'height': 720})
            assert cards.evaluate_all("""cards=>{
                const rows = new Map();
                for(const card of cards) {
                    const name = card.querySelector('b');
                    const info = card.querySelector('div');
                    const buttons = Array.from(card.querySelectorAll('button'), x=>x.getBoundingClientRect());
                    const rect = card.getBoundingClientRect();
                    const [first,second] = buttons;
                    if (buttons.length!==2 || name.getBoundingClientRect().bottom>info.getBoundingClientRect().top
                        || first.top<info.getBoundingClientRect().bottom || first.top!==second.top
                        || first.right>second.left || second.right>rect.right || card.scrollWidth>card.clientWidth+1)
                        return false;
                    if(!name.querySelector('img') && getComputedStyle(name,'::before').content==='none')
                        return false;
                    const coords = [info.getBoundingClientRect().top,first.top,second.bottom];
                    if(rows.has(rect.top) && rows.get(rect.top).some((y,i)=>Math.abs(coords[i]-y)>1)) return false;
                    rows.set(rect.top,coords);
                }
                return cards.length>0;
            }"""), (language, query, width)
    search.fill('')
    page.set_viewport_size({'width': 410, 'height': 660})


def journey(browser, url, language):
    page = browser.new_page(viewport={'width': 410, 'height': 660}, service_workers='block')
    page.set_default_timeout(5000)
    page.goto(url + '?lang=' + language)
    page.click('#labButton')
    tabs = page.locator('#labTabs button')
    tabs.nth(2).click()
    search = page.locator('#labBody input[type=search]')
    # Clearing a search should restore the same controls in catalog order.
    original = page.locator('.itemGrid').evaluate_handle('list => [...list.children]')
    armor_layout(page, search, language)
    assert page.locator('.itemGrid').evaluate(
        '((list, cards) => cards.length===list.children.length && cards.every((card,i)=>list.children[i]===card))',
        original,
    ), 'Filtering rebuilt existing item cards'
    original.dispose()
    # A Live change while filtered must also invalidate the detached cards.
    held = page.locator('.itemGrid .subCard').first
    item_id = held.get_attribute('data-item')
    inventory = RU['✓ In inventory'] if language == 'ru' else '✓ In inventory'
    for active in (True, False):
        search.fill('xyzzy-nonexistent')
        page.evaluate(
            """async id => {
            const {atlasState} = await import('./src/ui.js');
            atlasState.live = id ? {quest: {items: [id]}} : null;
            window.dispatchEvent(new Event('live-update'));
        }""",
            item_id if active else None,
        )
        search.fill('')
        if active:
            expect(held).to_contain_text(inventory)
        else:
            expect(held).not_to_contain_text(inventory)
    category = page.locator('#labBody select')
    category.select_option('ring')
    expect(page.locator('.armorCard')).to_have_count(0)
    category.select_option('armor')
    expect(page.locator('.armorCard')).to_have_count(110)
    search.fill('xyzzy-nonexistent')
    expect(page.locator('.itemGrid .subCard')).to_have_count(0)
    empty = page.locator('.itemGrid').inner_text()
    search.fill('')
    buttons = page.locator('[data-want]')
    ids = buttons.evaluate_all('rows => rows.slice(0,16).map(row => row.dataset.want)')
    assert len(ids) == 16
    for i, key in enumerate(ids):
        action = buttons.nth(i)
        action.focus()
        page.keyboard.press('Enter')
        expect(action).to_be_focused()
        expect(action).to_have_attribute('aria-pressed', 'true')
        assert action.get_attribute('data-want') == key
    toggle = buttons.nth(15)
    toggle.press('Space')
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    toggle.press('Space')
    expect(toggle).to_have_attribute('aria-pressed', 'true')

    search.fill('xyzzy-nonexistent')
    search.fill('')
    expect(toggle).to_have_attribute('aria-pressed', 'true')
    toggle.focus()

    # Replay the guide's real Live refresh event. A user can scroll away
    # from a focused card without moving keyboard focus.
    body = page.locator('#labBody')
    body.evaluate('node => { node.scrollTop = 120; }')
    page.evaluate("""async () => {
      const {atlasState} = await import('./src/ui.js');
      atlasState.live = {quest: {items: ['ring_avallor']}};
      window.dispatchEvent(new Event('live-update'));
    }""")
    expect(toggle).to_be_focused()
    assert body.evaluate('node => node.scrollTop') == 120
    tabs.nth(4).click()
    missing = page.locator('#labBody .labRow').first.locator('input[type=checkbox]')
    missing.check()
    checks = page.locator('[data-gear]')
    expect(checks).to_have_count(16)
    checks.nth(10).press('Space')
    expect(checks).to_have_count(15)
    assert page.evaluate('document.activeElement.dataset.gear') == ids[11], (
        'Focus skipped the next missing item'
    )
    assert page.locator('#labBody').evaluate('node=>node.scrollTop') > 0
    missing.uncheck()
    remove = page.locator('.gearList .subCard button')
    remove.nth(10).press('Enter')
    expect(checks).to_have_count(15)
    expect(remove.nth(10)).to_be_focused()
    page.keyboard.press('Enter')
    expect(checks).to_have_count(14)
    expect(remove.nth(10)).to_be_focused()
    assert page.locator('#labBody').evaluate('node=>node.scrollTop') > 0
    remove.last.press('Enter')
    expect(remove.last).to_be_focused()
    message = 'No matches. Try a different filter.'
    assert empty == (RU[message] if language == 'ru' else message)
    page.close()


if __name__ == '__main__':
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        for lang in ('en', 'ru'):
            journey(browser, f'http://127.0.0.1:{server.server_port}{PREFIX}', lang)
        browser.close()
