"""Keep route numbers readable under connector lines and clear of the map toolbar."""

import os
import threading

import smoke
from playwright.sync_api import sync_playwright

CHECK = """async () => {
  const {paint} = await import('./src/map.js');
  const {atlasState, g} = await import('./src/ui.js');
  const original = g.fillText;
  const marks = [];
  g.fillText = function(text, x, y, ...args) {
    original.call(this,text,x,y,...args);
    if ((typeof text === 'number' || /^[1-9][0-9]*$/.test(text)) && this.font.includes('12px')) {
      const point = this.getTransform().transformPoint(new DOMPoint(x,y));
      const read = () => this.getImageData(Math.floor(point.x)-7,Math.floor(point.y)-7,14,14).data;
      marks.push({text:Number(text),read,snapshot:read()});
    }
  };
  try {paint(false)} finally {g.fillText=original}
  const covered = marks.filter(({read,snapshot}) => read().some((v,i)=>v!==snapshot[i]));
  return {expected:atlasState.spots.map(s=>s[2]+1),labels:marks.map(m=>m.text),
    covered:covered.map(m=>m.text)};
}"""


def main():
    with smoke.ProjectServer(('127.0.0.1', 0), smoke.ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        page = browser.new_page(
            viewport={'width': 390, 'height': 844}, has_touch=True, service_workers='block'
        )
        page.set_default_timeout(90000)
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}?lang=ru')
        page.wait_for_selector('#steps button', state='attached')
        page.evaluate('document.fonts.ready')
        result = page.evaluate(CHECK)
        print(result)
        assert len(result['expected']) >= 3
        assert result['labels'] == result['expected']
        assert not result['covered'], result
        for width, height in [(460, 320), (568, 320), (844, 390), (390, 844)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.wait_for_function('document.querySelector("#map").clientWidth === innerWidth')
            page.evaluate(
                '() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'
            )
            result = page.evaluate("""async () => {
              const {paint} = await import('./src/map.js');
              const {atlasState} = await import('./src/ui.js');
              paint(false);
              const box = document.querySelector('nav').getBoundingClientRect();
              const map = document.querySelector('#map').getBoundingClientRect();
              const overlap = atlasState.spots.filter(([x,y,i]) => {
                const r = i === atlasState.step ? 18 : 13;
                return x + map.left + r > box.left && y + map.top + r > box.top &&
                  x + map.left - r < box.right && y + map.top - r < box.bottom;
              });
              return {steps: atlasState.spots.map(s=>s[2]), covered: overlap.map(s=>s[2]+1)};
            }""")
            assert sorted(result['steps']) == list(range(14)), (width, height, result)
            assert not result['covered'], (width, height, result)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
