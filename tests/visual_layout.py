"""Check map captions, ruler contrast and short-screen container inspection in Chromium."""

import argparse
import functools
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from ui_review import Handler

# Measure the actual canvas caption backgrounds in map CSS coordinates, before
# the browser composites the zoom controls over them. Restore the context immediately.
CAPTIONS = """async canvas => {
    const {paint} = await import('./src/map.js');
    const ctx = canvas.getContext('2d'), boxes = [];
    const original = ctx.roundRect;
    ctx.roundRect = function(x, y, w, h, ...rest) {
        boxes.push([x, y, x+w, y+h]);
        return original.call(this, x, y, w, h, ...rest);
    };
    try { paint(false); } finally { delete ctx.roundRect; }
    const nav = document.querySelector('nav').getBoundingClientRect();
    const map = canvas.getBoundingClientRect();
    const covered = boxes.filter(([x,y,r,b]) =>
        x+map.left < nav.right && r+map.left > nav.left &&
        y+map.top < nav.bottom && b+map.top > nav.top);
    return {count: boxes.length, covered};
}"""

# Panning changes the floor under the translucent ruler. Bound the range
# of possible backdrop luminance, then use the least favorable contrast.
CONTRAST = """el => {
    const css = getComputedStyle(el);
    const rgb = s => s.match(/[0-9.]+/g).map(Number);
    const lum = color => color.slice(0,3).reduce((sum,v,i) => {
        const f = v/255;
        const linear = f <= .04045 ? f/12.92 : ((f+.055)/1.055)**2.4;
        return sum + linear * [.2126,.7152,.0722][i];
    }, .05);
    const fg = rgb(css.color), bg = rgb(css.backgroundColor), a = bg[3] ?? 1;
    const backdrop = floor => lum(bg.map(v => v*a + floor*(1-a)));
    return Math.max(1, lum(fg) / backdrop(255), backdrop(0) / lum(fg));
}"""

CARD = """card => {
    const body = card.querySelector('#exBody'), item = body.querySelector('.inventoryItem');
    const issues = [];
    const camera = document.querySelector('.cameraRow');
    if (camera.scrollWidth > camera.clientWidth + 1) issues.push(['camera controls overflow', camera.scrollWidth, camera.clientWidth]);
    for (const button of camera.querySelectorAll('button')) {
        if (button.scrollWidth > button.clientWidth + 1) issues.push(['clipped camera label', button.id]);
    }
    item.scrollIntoView({block:'center'});
    const row = item.getBoundingClientRect(), viewport = body.getBoundingClientRect();
    if (row.height < 1 || row.top < viewport.top - 1 || row.bottom > viewport.bottom + 1)
        issues.push(['clipped row', row.height, viewport.height]);
    if (card.scrollWidth > card.clientWidth + 1 || body.scrollWidth > body.clientWidth + 1)
        issues.push('horizontal scrolling');
    for (const el of card.querySelectorAll('.exLine button')) {
        if (!el.offsetWidth) continue;
        const b = el.getBoundingClientRect();
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 ||
            !el.contains(document.elementFromPoint(b.x+b.width/2, b.y+b.height/2)))
            issues.push(el.id);
    }
    const scene = document.querySelector('#exScene').getBoundingClientRect();
    if (card.contains(document.elementFromPoint(scene.x+scene.width/2, scene.y+scene.height/2)))
        issues.push('center covered');
    return issues;
}"""


def check_ruler(page, ruler, lang, errors):
    page.wait_for_selector(ruler)
    contrast = page.locator(ruler).evaluate(CONTRAST)
    if contrast < 4.5:
        errors.append((lang, ruler, 'contrast', contrast))


def check_fallback(page, lang, errors):
    # Exercise the real fallback through the modal, without disabling the
    # independent renderer for 2.5D. Keep the chest selected across views.
    page.click('#exExit')
    page.evaluate("""() => {
      const canvas = document.querySelector('#exScene');
      canvas.getContext = () => null;
    }""")
    page.click('#explore3')
    page.wait_for_selector('#explorer[data-state="unsupported"]')
    for w, h in [(480, 320), (320, 320), (844, 390), (320, 568), (1280, 760)]:
        page.set_viewport_size({'width': w, 'height': h})
        issues = page.locator('#exStatus').evaluate("""status=>{
            const rect = id => document.querySelector(id).getBoundingClientRect();
            const s = status.getBoundingClientRect(), card = rect('#exCard');
            const issues=[];
            if(!s.width || s.left<0 || s.right>innerWidth || s.top < 0 || s.bottom>innerHeight ||
               (s.right > card.left && s.left < card.right && s.bottom > card.top && s.top < card.bottom))
                issues.push('3D message obscured');
            if(rect('#exMini').width || rect('#exVisit').width || rect('.cameraRow').width)
                issues.push('unavailable controls');
            for (const id of ['#exPlan','#exExit','#exLocate']) {
              const b = rect(id);
              if(!document.querySelector(id).contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))
                 issues.push(id);
            }
            return issues;
        }""")
        if issues:
            errors.append((lang, w, h, issues))
    page.click('#exExit')
    page.wait_for_selector('#read3 .inventory')
    page.click('#reliefClose')
    assert '#205877' in page.locator('#info details').text_content()


def review(page, url, lang, errors):
    page.goto(url + '?lang=' + lang)
    page.locator('#steps button').first.wait_for(state='attached')
    assert page.locator('html').get_attribute('lang') == lang
    page.evaluate('document.fonts.ready')
    for tier in range(4):
        page.select_option('#tier', index=tier)
        result = page.locator('#map').evaluate(CAPTIONS)
        if result['covered'] or (tier == 2 and result['count'] < 2):
            errors.append((lang, 'tier', tier + 1, result))
    page.select_option('#tier', index=0)
    page.set_viewport_size({'width': 1280, 'height': 760})
    page.locator('#steps button').first.click()
    check_ruler(page, '#scale', lang, errors)

    page.click('#directory')
    page.fill('#term', '205877')
    page.locator('#libRows article button').first.click()
    page.click('#openRelief')
    page.wait_for_selector('#read3 .inventory')
    check_ruler(page, '#scale3', lang, errors)
    page.click('#explore3')
    page.wait_for_selector('#exCard .inventoryItem')
    for w, h in [
        (320, 320),
        (360, 320),
        (390, 320),
        (460, 320),
        (480, 320),
        (568, 320),
        (700, 320),
        (844, 390),
        (320, 568),
        (390, 844),
        (1280, 760),
    ]:
        page.set_viewport_size({'width': w, 'height': h})
        # Exercise a wider fallback face as well as the platform UI font.
        if w == 320 and h == 568:
            wide = page.add_style_tag(
                content='#explorer .exModes button {font-family: "DejaVu Sans", sans-serif; letter-spacing: 0.5px}'
            )
            issues = page.locator('#exCard').evaluate(CARD)
            if issues:
                errors.append((lang, w, h, 'wide font', issues))
            wide.evaluate('style => style.remove()')
        issues = page.locator('#exCard').evaluate(CARD)
        if issues:
            errors.append((lang, w, h, issues))

    check_fallback(page, lang, errors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web', type=Path, default=Path('web'))
    args = parser.parse_args()
    errors = []
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=args.web)) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-accelerated-2d-canvas',
            ],
        )
        for lang in ('ru', 'en'):
            page = browser.new_page(
                viewport={'width': 390, 'height': 844},
                has_touch=True,
                is_mobile=True,
                service_workers='block',
            )
            page.set_default_timeout(90000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            review(page, f'http://127.0.0.1:{server.server_port}/', lang, errors)
            page.close()
        browser.close()
        server.shutdown()
    assert not errors, errors
    print('Passed caption, ruler and container card checks in RU and EN')


if __name__ == '__main__':
    main()
