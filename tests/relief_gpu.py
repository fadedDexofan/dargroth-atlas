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
  let submitted=0, uploaded=0;
  const upload=gl.bufferSubData.bind(gl);
  gl.bufferSubData=(target,offset,data,start,count)=>{
    if(target===gl.ELEMENT_ARRAY_BUFFER)uploaded+=data.BYTES_PER_ELEMENT*(count??data.length);
    return upload(target,offset,data,start,count);
  };
  const indexed=gl.drawElements.bind(gl), direct=gl.drawArrays.bind(gl);
  gl.drawElements=(...args)=>{submitted+=args[1]/3; return indexed(...args)};
  gl.drawArrays=(...args)=>{if(gl.isEnabled(gl.DEPTH_TEST))submitted+=args[2]/3; return direct(...args)};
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
      const pixels=()=>{
        capture.clearRect(0,0,384,240);
        capture.drawImage(gpu.canvas,0,0);
        return capture.getImageData(0,0,384,240).data;
      };
      uploaded=0;
      gpu.draw(...args);
      const fresh=pixels(), initialBytes=uploaded;
      // Shift the camera by ten pixels along the projected horizontal axis.
      // The next frame returns to the reference pose using both retained ranges.
      gpu.draw(scene,{...view,ox:ox+10*view.cos/view.scale,oy:oy-10*view.sin/view.scale},...args.slice(2));
      submitted=uploaded=0;
      const before=raster(cpu,...args),after=gpu.draw(...args);
      const total=((args[4]?scene.faces.length:scene.propStart)-(args[3]?0:scene.propStart-scene.wallStart))/4;
      const a=cpu.getImageData(0,0,384,240).data, b=pixels();
      if(!fresh.every((value,i)=>value===b[i]))throw Error('Cached draw changed pixels');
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
      rows.push({tier:i+1,mode,total,submitted,initialBytes,uploaded,covered,boundary,error:error/(3*covered),samples,wrong});
    }
  }
  // The middle eight triangles form a single visible range at a nonzero offset.
  const diagram=new Float32Array([100,100,0,101,100,0,101,101,0,-2,-2,0,2,-2,0,0,2,0]);
  const faces=new Uint32Array(24*4);
  for(let i=0;i<24;i++)faces.set(i>=8&&i<16?[3,4,5,0]:[0,1,2,0],i*4);
  submitted=uploaded=0;
  const pick=gpu.draw({diagram,faces,sections:[]},
    {X:192,Y:120,ox:0,oy:0,scale:10,stretch:1,cos:1,sin:0,tilt:1,rise:0},10,true,true);
  if(submitted!==8||uploaded||!pick(192,120))throw Error('Contiguous triangle range did not draw directly');
  // Each original group of eight crosses a 100 m gap. Only the central pair
  // in each group is visible. The final group is incomplete.
  const split=new Uint32Array(21*4);
  for(let i=0;i<21;i++)split.set(i%8===3 || i%8===4?[3,4,5,0]:[0,1,2,0],i*4);
  const mixed={diagram:diagram.slice(),faces:split,sections:[],wallStart:4*4,propStart:12*4};
  const view={X:192,Y:120,ox:0,oy:0,scale:10,stretch:1,cos:1,sin:0,tilt:1,rise:0};
  for(const [walls,decor,want] of [[true,true,6],[false,true,4],[false,false,1],[true,false,3]]) {
    submitted=uploaded=0;
    const sample=gpu.draw(mixed,view,10,walls,decor);
    if(submitted!==want||!sample(192,120))
      throw Error('Separated surfaces: expected '+want+' triangles, drew '+submitted);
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

ZOOM_LIMITS = """async canvas => {
  const frame=()=>new Promise(requestAnimationFrame);
  const settle=async()=>{
    await new Promise(r=>setTimeout(r,300));
    await frame();
    await frame();
  };
  const wheel=deltaY=>canvas.dispatchEvent(new WheelEvent('wheel',{deltaY,cancelable:true}));
  const ctx=canvas.getContext('2d'), clear=ctx.clearRect;
  let paints=0;
  ctx.clearRect=(...args)=>{paints++;return clear.apply(ctx,args)};
  try {
    for(const sign of [1,-1]){
      // Travel from one extreme to the other, then continue scrolling past it.
      const draws=ops.drawArrays;
      wheel(sign*5000);
      await settle();
      if(ops.drawArrays===draws)throw Error('Zoom did not move away from previous limit');
      paints=0;
      for(let i=0;i<8;i++){
        wheel(sign*20);
        await frame();
      }
      await settle();
      if(paints!==0)throw Error('Extra paints at zoom limit: '+paints);
    }
  } finally {ctx.clearRect=clear}
}"""


# The player can tap before the high-resolution frame arrives. Check the
# texel sampled by the real depth shader against the visible canvas bounds.
DRAG_PICK = """async canvas=>{
  const terrain=document.querySelector('#reliefGround');
  const gl=terrain.getContext('webgl2');
  const frame=()=>new Promise(requestAnimationFrame);
  const event=(offsetX,offsetY)=>({offsetX,offsetY,pointerId:1,button:0,buttons:1,shiftKey:true});
  const original=gl.uniform2i.bind(gl);
  let sample;
  gl.uniform2i=(location,x,y)=>{sample=[x,y];original(location,x,y)};
  try{
    canvas.onpointerdown(event(120,240));
    const move=async(x,y)=>{canvas.onpointermove(event(120+x,240+y));await frame()};
    await move(10,10);
    const before=ops.drawArrays;
    await move(23,18);
    if(ops.drawArrays!==before)throw Error('Redrew terrain inside the pan margin');
    await move(140,40);
    if(ops.drawArrays===before)throw Error('Did not refill the pan margin');
    await move(27,12);
    await move(18,6);
    canvas.onpointerup(event(138,246));
    const r=canvas.getBoundingClientRect(),g=terrain.getBoundingClientRect();
    const x=r.width/2+36+18, y=r.height/2+6;
    const wantX=Math.floor((r.left+x-g.left)*terrain.width/g.width);
    const wantY=terrain.height-1-Math.floor((r.top+y-g.top)*terrain.height/g.height);
    canvas.onpointerdown(event(x,y));
    canvas.onpointerup(event(x,y));
    if(!sample||sample[0]!==wantX||sample[1]!==wantY)
      throw Error('Wrong terrain pick '+JSON.stringify({sample,wantX,wantY}));
    await new Promise(r=>setTimeout(r,400));
    await frame();
    if(terrain.style.transform)throw Error('Translated terrain after settling');
    canvas.onpointerdown(event(120,240));
    canvas.onpointermove({...event(130,240),shiftKey:false});
    await frame();
    const w=terrain.width;
    await move(23,18);
    if(terrain.width!==w)throw Error('Reallocated terrain while switching from rotation to pan');
    canvas.onpointercancel(event(143,258));
    await new Promise(r=>setTimeout(r,400));
    await frame();
  }finally{delete gl.uniform2i;}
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
            Path('web/src/relief.js')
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
        assert sum(r['initialBytes'] for r in rows) > 0
        assert all(r['uploaded'] == 0 for r in rows)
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
        surface.evaluate(DRAG_PICK)
        expect(p.locator('#read3')).to_contain_text('×5')
        surface.evaluate(ZOOM_LIMITS)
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
