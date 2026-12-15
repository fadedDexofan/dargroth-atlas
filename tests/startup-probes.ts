// Trigger a real update while the previously installed worker controls this tab.
export async function updateResult() {
  const registration = await navigator.serviceWorker.ready;
  const previous = registration.active;
  const state = await new Promise<ServiceWorkerState>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('No service worker update')), 15000);
    registration.addEventListener(
      'updatefound',
      () => {
        const candidate = registration.installing;
        if (!candidate) return;
        const finish = () => {
          if (candidate.state === 'redundant' || candidate.state === 'activated') {
            clearTimeout(timer);
            resolve(candidate.state);
          }
        };
        candidate.addEventListener('statechange', finish);
        finish();
      },
      { once: true },
    );
    void registration.update().catch(reject);
  });

  const active = registration.active;
  if (!previous || active?.state !== 'activated') throw Error('No active service worker');
  if (state === 'redundant' && previous === active) return 'rejected';
  if (state === 'activated' && previous !== active) return 'updated';
  throw Error('Inconsistent update state');
}

export function controlledNetwork() {
  if (navigator.serviceWorker.controller?.state !== 'activated') throw Error('No active service worker');
  return navigator.onLine;
}

export async function tierFourBackingLength() {
  const { loadBacking } = await import('./src/catalog.js');
  return (await loadBacking(3)).length;
}

export function markUpdatedModule() {
  Object.defineProperty(globalThis, 'updatedModule', { value: true });
}

export async function startRoomWorker() {
  const { createRoomLoader } = await import('./src/room-worker.js');
  const loader = createRoomLoader(1, new AbortController().signal);
  await loader.section([], 0);
}

export async function workerVersion(module: string) {
  const response = await fetch(new URL(module, location.href), { cache: 'no-store' });
  const bytes = await response.arrayBuffer();
  return { updated: 'updatedModule' in globalThis, length: bytes.byteLength };
}
