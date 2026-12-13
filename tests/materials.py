"""Render the production shader on material samples with a controlled lamp."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

PROBE = r"""source => {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const gl=canvas.getContext('webgl2',{antialias:false});
  const program=gl.createProgram();
  function compile(type,text){
    const s=gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n'+text);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  compile(gl.VERTEX_SHADER,`
    uniform float kind;
    out vec3 pos;
    out float mat;
    void main(){
      vec2 xy=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
      gl_Position=vec4(xy,0.,1.);
      mat=kind;
      pos=vec3(xy,0.);
    }`);
  compile(gl.FRAGMENT_SHADER,`
    #define varying in
    #define texture2D texture
    #define gl_FragColor color
    out vec4 color;
    uniform vec3 cameraPosition;
    `+source);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u=name=>gl.getUniformLocation(program,name);
  gl.uniform3f(u('cameraPosition'),0,0,2);
  gl.uniform1f(u('cut'),10);
  gl.uniform1f(u('reach'),35);
  // Zero lightVP isolates the material from the separate shadow pass.
  function sample(x,light){
    gl.uniform3f(u('lamp'),x,0,1);
    gl.uniform1f(u('light'),light);
    gl.drawArrays(gl.TRIANGLES,0,3);
    const pixels=new Uint8Array(64*64*4);
    gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    if(gl.getError()!==gl.NO_ERROR)throw Error('Readback failed');
    return pixels;
  }
  const stats=[];
  for(const id of [0,2,3,4,5,9,10,11]){
    gl.uniform1f(u('kind'),id);
    const a=sample(-1,0),b=sample(1,0),c=sample(-1,4),d=sample(1,4);
    stats.push([id,a.some((n,i)=>n!==b[i]),c.some((n,i)=>n!==d[i])]);
  }
  return stats;
}"""


if __name__ == '__main__':
    shader = (Path(__file__).resolve().parents[1] / 'docs/src/dungeon.js').read_text()
    fragment = shader.split('const fragmentShader = `')[1].split('`;')[0]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        )
        samples = browser.new_page().evaluate(PROBE, fragment)
        browser.close()
        print('Material, responds to unlit lamp, responds to lit lamp', samples)
        assert all(lit for _, _, lit in samples)
        assert not any(off for _, off, _ in samples), 'Moving an unlit lamp changes the material'
