// The panel of ChairDestroyed_Part01_028ATL (#433360, tier III) has
// coincident wood and metal passes. Look straight down at its centre.
export async function chairPanel() {
  const { installArt } = await import('./src/art.js');
  const { dungeon } = await import('./src/dungeon.js');
  installArt({ models: true, world: true, sprites: [], keys: {} });
  const canvas = document.querySelector('canvas');
  if (!canvas) throw Error('Missing room canvas');
  const states: string[] = [];
  const scene = dungeon(
    canvas,
    3,
    { xyz: [], faces: [], floorCount: 0, wallStart: 0, propStart: 0 },
    () => {},
    (s) => states.push(s),
    () => 0,
    [],
    null,
  );
  try {
    await scene.start();
    scene.setSourceOnly(true);
    const deadline = performance.now() + 7000;
    do {
      if (performance.now() > deadline || states.at(-1) === 'missing') throw Error('Chair failed to stream');
      await new Promise(requestAnimationFrame);
      scene.draw([87.01, 0.65, 119.31], 0, -Math.PI / 2, 1, false, false, false, false, true);
    } while (states.at(-1) !== 'ready' || scene.streaming);
    // The final decoded texture may still be waiting for a deferred repaint.
    scene.draw([87.01, 0.65, 119.31], 0, -Math.PI / 2, 1, false, false, false, false, true);
    const hit = scene.pick(0, 0);
    if (!hit || Math.abs(hit[1] - 0.017) > 0.001) throw Error('Missed chair panel');
    const gl = canvas.getContext('webgl2');
    if (!gl) throw Error('Missing WebGL');
    const pixels = new Uint8Array(16 * 16 * 4);
    gl.readPixels(canvas.width / 2 - 8, canvas.height / 2 - 8, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  } finally {
    scene.dispose();
  }
}
