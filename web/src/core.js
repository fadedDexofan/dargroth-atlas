const url = new URL('./layout.wasm', import.meta.url);
const bytes =
  url.protocol === 'file:'
    ? await (await import('node:fs/promises')).readFile(url)
    : await (await fetch(url)).arrayBuffer();
const module = await WebAssembly.compile(bytes);

// Each subsystem can grow its own memory independently of other views.
export const createCore = () => new WebAssembly.Instance(module).exports;
