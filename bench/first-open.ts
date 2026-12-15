// Inject before navigation so polling cannot skew the observed startup time.
export function watchFirstMap() {
  performance.setResourceTimingBufferSize(1000);
  const observer = new MutationObserver(() => {
    if (!document.querySelector('header:not([inert])') || !document.querySelector('#wrap:not([inert])')) return;
    observer.disconnect();
    const unlocked = performance.now();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const painted = performance.now();
        const canvas = document.querySelector<HTMLCanvasElement>('#map');
        const gfx = canvas?.getContext('2d');
        if (!canvas || !gfx) throw Error('No 2D map');
        const { width, height } = canvas;
        const pixels = gfx.getImageData(0, 0, width, height).data;
        const colors = new Set<number>();
        let lit = 0;
        let hash = 0;
        for (let i = 0; i < pixels.length; i += 4 * 79) {
          const r = pixels[i]!,
            g = pixels[i + 1]!,
            b = pixels[i + 2]!;
          const rgb = (r << 16) + (g << 8) + b;
          colors.add(rgb);
          if (r > 120 && g > 120) lit++;
          hash = (Math.imul(hash, 31) ^ rgb) >>> 0;
        }
        const entries = performance
          .getEntries()
          .filter(
            (entry): entry is PerformanceResourceTiming =>
              entry instanceof PerformanceResourceTiming && entry.responseEnd <= painted,
          );
        const resources = entries.map((e) => ({
          path: new URL(e.name).pathname,
          type: e.initiatorType,
          protocol: e.nextHopProtocol,
          start: e.startTime,
          end: e.responseEnd,
          encoded: e.encodedBodySize,
          decoded: e.decodedBodySize,
          transfer: e.transferSize,
        }));
        Object.assign(window, {
          firstMap: {
            unlocked,
            painted,
            width,
            height,
            lit,
            hash,
            colors: colors.size,
            resources,
            lang: document.documentElement.lang,
            tiers: document.querySelectorAll('#tier option').length,
            visible: canvas.clientWidth > 0 && canvas.clientHeight > 0 && !document.querySelector('#startup'),
          },
        });
      }),
    );
  });
  observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['inert'] });
}

export function firstMap() {
  return Reflect.get(window, 'firstMap') as unknown;
}
