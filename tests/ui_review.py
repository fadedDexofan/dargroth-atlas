"""Run from the repo root. Use BROWSER=webkit|firefox|chromium and optionally CHROMIUM."""

import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

SIZES = [
    (320, 568),
    (375, 667),
    (390, 844),
    (430, 932),
    (768, 1024),
    (1366, 768),
    (1920, 1080),
]
ENGINE = os.environ.get('BROWSER', 'chromium')
# Only flag controls clipped within their own boxes. Scrollable tabs, lists
# and ellipsized names are reported separately from viewport overflow.
PROBE = r"""state => {
 const root = document.querySelector('#explorer[open]') || document.querySelector('dialog[open]') || document.body;
 const issues = [], clips = [], strings = new Set();
 if(document.documentElement.scrollWidth>innerWidth+1) issues.push('page width');
 if(root.scrollWidth>root.clientWidth+1) issues.push(root.id+' width');
 const collect = s=>{if (s && /\p{Script=Cyrillic}/u.test(s)) strings.add(s.trim().slice(0,120))};
 let walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 if(document.documentElement.lang==='en'){
   while(walker.nextNode()){
     const n=walker.currentNode;
     if(!/\p{Script=Cyrillic}/u.test(n.nodeValue)||!n.parentElement.getClientRects().length) continue;
     collect(n.nodeValue);
   }
   for(const el of root.querySelectorAll('[title],[placeholder],[aria-label]')){
     if(!el.getClientRects().length) continue;
     for(const key of ['title','placeholder','aria-label']) collect(el.getAttribute(key));
   }
 }
 for(const el of root.querySelectorAll('button,summary,#toLive,#connectLive')){
   if(!el.clientWidth)continue;
   if(el.scrollWidth>el.clientWidth+2 || el.scrollHeight>el.clientHeight+2){
     let key=(el.id||el.className||el.tagName)+': '+el.innerText.slice(0,40);
     if(getComputedStyle(el).textOverflow==='ellipsis')clips.push(key);else issues.push(key);
   }
 }
 return {state, root:root.id || "map", issues:[...new Set(issues)], clips:[...new Set(clips)], ru:[...strings]};
}"""


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def review(page, url, lang, w, h):
    page.set_viewport_size({'width': w, 'height': h})
    page.goto(url + '?lang=' + lang)
    page.locator('#steps button').first.wait_for(state='attached')

    assert page.locator('html').get_attribute('lang') == lang
    failures = []

    def act(selector):
        page.locator(selector).click()

    def check(name):
        info = page.evaluate(PROBE, name)
        if info['issues']:
            failures.append((lang, w, h, name, info['issues']))
        print(
            json.dumps(
                dict(browser=ENGINE, lang=lang, width=w, height=h, **info),
                ensure_ascii=False,
            ),
            flush=True,
        )

    check('map')
    if w < 850:
        act('#guide')
    check('route')
    act('#closeRoute')
    for op, cl, tabs in [
        ('show', 'closeLayers', ''),
        ('runButton', 'closeRuns', ''),
        ('sendPlan', 'closeShare', ''),
        ('labButton', 'labClose', '#labTabs'),
        ('showTracker', 'closeTracker', '#tabsLive'),
        ('journalBtn', 'libClose', '#libSections'),
        ('directory', 'libClose', ''),
        ('reliefBtn', 'reliefClose', ''),
    ]:
        act('#' + op)
        if op == 'reliefBtn':
            # Opening the 3D dialog first loads the terrain asynchronously.
            page.locator('#explorer[open] #exExit').wait_for()
        if tabs:
            for i in range(page.locator(tabs + ' button').count()):
                btn = page.locator(tabs + ' button').nth(i)
                if not btn.is_visible():
                    continue
                btn.click()
                check(op + str(i))
        else:
            check(op)
        if op == 'reliefBtn':
            act('#exExit')
            page.locator('#explorer').wait_for(state='hidden')
            page.locator('#relief[open] #goal3').wait_for()
            check('relief')
            act('#goal3')
            act('#settings3')
            page.locator('#scenePanel').wait_for()
            check('settings3')
        act('#' + cl)
    return failures


if __name__ == '__main__':
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory='web')) as server,
        sync_playwright() as p,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = getattr(p, ENGINE).launch(
            **(
                {'executable_path': os.environ['CHROMIUM']}
                if ENGINE == 'chromium' and 'CHROMIUM' in os.environ
                else {}
            )
        )
        failures = []

        def report_error(error):
            failures.append(str(error))
            print(json.dumps({'error': str(error)}), flush=True)

        for lang in ['ru', 'en']:
            page = browser.new_page(has_touch=True, is_mobile=ENGINE != 'firefox')
            page.set_default_timeout(10000)
            page.on('pageerror', report_error)
            for w, h in SIZES:
                failures.extend(review(page, f'http://127.0.0.1:{server.server_port}/', lang, w, h))
            page.close()
        browser.close()
        server.shutdown()
        assert not failures, failures
