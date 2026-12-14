"""Exercise real WebGL 2 draws, picking, cache invalidation and context loss on CI."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer

COMPARE = """async () => {
  const {data,terrainMask,surveys,interiors,containers,loadBacking,routes}=await import('./src/catalog.js');
  const {schematic,raster}=await import('./src/surface.js');
  const {createReliefGPU}=await import('./src/relief-gpu.js');
  const gpu=createReliefGPU(()=>{},true);
  if (!gpu) throw Error('WebGL 2 unavailable');
  const gl=gpu.canvas.getContext('webgl2');
  let submitted=0;
  const indexed=gl.drawElements.bind(gl), direct=gl.drawArrays.bind(gl);
  gl.drawElements=(...args)=>{submitted+=args[1]/3; return indexed(...args)};
  gl.drawArrays=(...args)=>{if(args[2]>3)submitted+=args[2]/3; return direct(...args)};
  const ctx=()=> {
    const c=document.createElement('canvas');
    c.width=384;c.height=240;
    return c.getContext('2d',{willReadFrequently:true});
  };
  const cpu=ctx(), capture=ctx();
  const rows=[];
  for (let i=0;i<4;i++) {
    const scene=schematic(data[i],terrainMask[i],surveys[i],interiors[i].props,
                          containers[i],await loadBacking(i));
    for (let mode=0;mode<4;mode++) {
      const [ox,oy]=routes[i][0], yaw=.46*mode-.72, pitch=[.8,Math.PI/2,.49,.98][mode];
      const view={X:192,Y:120,ox,oy,scale:[11,4,15,18][mode],
         stretch:1+.5*mode,cos:Math.cos(yaw),sin:Math.sin(yaw),
         tilt:Math.sin(pitch),rise:Math.cos(pitch)};
      if(mode===2) view.detailScale=32;
      const args=[scene,view,mode===3?0:10,mode!==1,mode!==3];
      submitted=0;
      const before=raster(cpu,...args),after=gpu.draw(...args);
      const total=((args[4]?scene.faces.length:scene.propStart)-(args[3]?0:scene.propStart-scene.wallStart))/4;
      capture.clearRect(0,0,384,240);
      capture.drawImage(gpu.canvas,0,0);
      const a=cpu.getImageData(0,0,384,240).data;
      const b=capture.getImageData(0,0,384,240).data;
      let covered=0, boundary=0, error=0, samples=0, wrong=0;
      for(let k=0;k<a.length;k+=4){
        if(a[k+3]||b[k+3])covered++;
        if(a[k+3]!==b[k+3])boundary++;
        for(let c=0;c<3;c++)error+=Math.abs(a[k+c]-b[k+c]);
      }
      // Compare stable interiors. GL uses a half-open rule for shared edges.
      for(let y=12;y<240;y+=41)for(let x=10;x<384;x+=47){
        const hit=before(x,y);
        if(!hit||[[0,1],[1,0],[0,-1],[-1,0]].some(([dx,dy])=>{
          const neighbour=before(x+dx,y+dy);
          return !neighbour||Math.abs(hit[2]-neighbour[2])>.01;
        }))continue;
        samples++;
        const other=after(x,y);
        if(!other||hit.some((v,j)=>Math.abs(v-other[j])>.002))wrong++;
      }
      rows.push({tier:i+1,mode,total,submitted,covered,boundary,error:error/(3*covered),samples,wrong});
    }
  }
  gpu.release();
  return rows;
}"""

INSTRUMENT = """() => {
  const canvas=document.querySelector('#reliefGround');
  const gl=canvas.getContext('webgl2');
  window.ops={};
  for(const name of ['bufferData','drawArrays','readPixels']){
    const original=gl[name].bind(gl);
    ops[name]=0;
    gl[name]=(...args)=>{ops[name]++;return original(...args);};
  }
}"""


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        p = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        source = (
            Path('docs/src/relief.js')
            .read_text()
            .replace('createReliefGPU(lost)', 'createReliefGPU(lost,true)')
        )
        p.route('**/relief.js', lambda r: r.fulfill(content_type='text/javascript', body=source))
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.wait_for_selector('#steps button', state='attached')
        rows = p.evaluate(COMPARE)
        for row in rows:
            print(row, flush=True)
        assert len(rows) == 16
        assert all(r['covered'] and r['boundary'] < r['covered'] * 0.01 for r in rows)
        assert all(r['error'] < 3 for r in rows)
        assert all(0 < r['submitted'] <= r['total'] for r in rows)
        assert sum(r['submitted'] for r in rows) < sum(r['total'] for r in rows)
        assert sum(r['samples'] for r in rows) > 100
        assert not any(r['wrong'] for r in rows)

        p.click('#directory')
        p.fill('#term', '205877')
        p.locator('#libRows article button').click()
        p.click('#openRelief')
        surface = p.locator('#terrain')
        expect(surface).to_have_attribute('data-renderer', 'webgl2')
        p.click('#settings3')
        p.check('#scenePanel [data-frame-stats]')
        p.click('#closeSettings3')
        expect(p.locator('.frameStats span')).to_have_text('WebGL 2')
        expect(p.locator('.frameStats small')).to_have_text('Rust/WASM')
        expect(p.locator('.frameStats')).to_have_attribute('data-state', 'paused', timeout=30000)
        p.evaluate(INSTRUMENT)
        p.click('#top3')
        for _ in range(5):
            p.click('#plus3')
        p.wait_for_timeout(500)
        ops = p.evaluate('ops')
        assert ops['drawArrays'] > 0 and ops['bufferData'] == ops['readPixels'] == 0, ops
        p.evaluate("""async()=>{
           window.dispatchEvent(new Event('atlas-position'));
           await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        }""")
        assert p.evaluate('ops') == ops
        for dx, dy in [(0, 100), (36, 0)]:
            box = surface.bounding_box()
            p.mouse.click(box['x'] + box['width'] / 2 + dx, box['y'] + box['height'] / 2 + dy)
            if dy:
                expect(p.locator('#read3')).not_to_contain_text('×5')
                expect(p.locator('#read3')).not_to_contain_text('Y -0.00')
            else:
                expect(p.locator('#read3')).to_contain_text('×5')
        assert p.evaluate('ops.readPixels') == 2
        p.evaluate("""document.querySelector('#reliefGround').getContext('webgl2')
                    .getExtension('WEBGL_lose_context').loseContext()""")
        expect(surface).to_have_attribute('data-renderer', 'wasm')
        expect(p.locator('.frameStats span')).to_have_text('Rust · WASM')
        expect(p.locator('.frameStats small')).to_have_text('CPU')
        expect(p.locator('#reliefGround')).to_have_count(0)
        p.click('#iso3')
        expect(p.locator('#read3')).to_contain_text('×5')
        p.click('#reliefClose')
        expect(p.locator('#info details')).to_contain_text('205877')
        expect(p.locator('.surface .frameStats span')).to_have_text('Canvas 2D')
        assert not errors, errors
        browser.close()
        print('WebGL relief, Live overlay and context loss passed')


if __name__ == '__main__':
    main()
