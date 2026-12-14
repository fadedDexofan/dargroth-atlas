"""Pan real map markers into the ruler, then select badges on the plan."""

import os
import threading

from playwright.sync_api import sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer

PLAN = """async () => {
  const {paint,focus,fit,zoom} = await import('./src/map.js');
  const {atlasState:s,c} = await import('./src/ui.js');
  const {routes} = await import('./src/catalog.js');
  const map = c.getBoundingClientRect();
  const scale = document.querySelector('#scale');
  const errors = [];
  const overlap = (x,y,r,control) => {
    const b = control.getBoundingClientRect();
    return b.width && b.height && Math.hypot(Math.max(b.left-x,0,x-b.right),Math.max(b.top-y,0,y-b.bottom)) < r;
  };
  fit(true);
  zoom(12/s.zoom);
  paint(false);
  const b = scale.getBoundingClientRect();
  // Short landscape layouts hide the ruler.
  const left = b.width ? (b.left+b.right)/2-map.left : 42;
  const top = b.height ? (b.top+b.bottom)/2-map.top : map.height-34;
  const point = routes[s.tier][s.step];
  focus(point[0],point[1],left,top);
  paint(false);
  // PNG export uses the same plan positions without the on-screen ruler or
  // hint. A shifted badge must retain every row in its original group.
  const groups = () => JSON.stringify(s.bins.map(b=>b.rows.map(r=>[r[0],r[9]])));
  const inspect = () => {
    const current=groups();
    paint(true);
    if (groups()!==current) errors.push('lost or regrouped markers');
    paint(false);
    const targets = [...s.spots.map(([u,v,i])=>[u,v,s.step===i?18:12,'step '+(i+1)]),
      ...s.bins.map(({u,v,rows})=>[u,v,rows.length===1?11:13,'id '+rows[0][9]])];
    for (const [u,v,r,id] of targets) {
      for (const ctl of document.querySelectorAll('.surface nav,#hint,#scale,.surface .frameStats')) {
        if (overlap(u+map.left,v+map.top,r,ctl)) errors.push([ctl.id||ctl.tagName,id]);
      }
    }
  };
  // Suppress the download while exercising the real export handler.
  await new Promise(requestAnimationFrame);
  const download = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = () => {};
  try {
    document.querySelector('#png').click();
    await new Promise(requestAnimationFrame);
  } finally {
    HTMLAnchorElement.prototype.click = download;
  }
  if (b.width && s.spots.some(([u,v])=>overlap(u+map.left,v+map.top,12,scale))) errors.push('ruler after export');
  inspect();
  if (!s.spots.some(p=>p[2]===s.step)) errors.push('selected step missing');
  const marker = document.querySelector('#marker');
  marker.click();
  paint(false);
  const hint=document.querySelector('#hint').getBoundingClientRect();
  focus(point[0],point[1],(hint.left+hint.right)/2-map.left,(hint.top+hint.bottom)/2-map.top);
  paint(false);
  inspect();
  if (!s.spots.some(p=>p[2]===s.step)) errors.push('step missing near hint');
  marker.click();
  const {visible} = await import('./src/markers.js');
  const id = [184130,314650,257906,305250][s.tier];
  const row = visible().find(r=>r[9]===id);
  if (!row) throw Error('Expected marker '+id);
  focus(row[1],row[2],left,top);
  paint(false);
  inspect();
  const pin=s.bins.find(t=>t.rows.includes(row));
  if (!pin) throw Error('Missing marker '+row[9]);
  return {errors, x:pin.u+map.left, y:pin.v+map.top,ids:pin.rows.map(r=>[r[0],r[9]])};
}"""


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        failures = []
        for lang, w, h in [('en', 1280, 800), ('ru', 390, 844), ('en', 844, 390), ('ru', 1280, 800)]:
            touch = w < 850
            page = browser.new_page(
                viewport={'width': w, 'height': h},
                has_touch=touch,
                is_mobile=touch,
                service_workers='block',
            )
            press = page.touchscreen.tap if touch else page.mouse.click
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            page.evaluate('document.fonts.ready')
            for tier in range(4):
                page.select_option('#tier', index=tier)
                plan = page.evaluate(PLAN)
                press(plan['x'], plan['y'])
                actual = page.evaluate("""async () => {
                  const {atlasState:s,info}=await import('./src/ui.js');
                  return info.hidden ? null : [s.inspected[0],s.inspected[9]];
                }""")
                if actual not in plan['ids']:
                    failures.append((lang, w, tier + 1, 'plan hit', plan, actual))
                page.keyboard.press('Escape')
                if plan['errors']:
                    failures.append((lang, w, tier + 1, plan['errors']))
            page.close()
        browser.close()
        assert not failures, failures


if __name__ == '__main__':
    main()
