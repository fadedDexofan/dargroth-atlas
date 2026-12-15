import { local, site, mapAddress, handshake, endpoint } from './bridge.js';
import { locale, switchLanguage, translate } from './language.js';

const launch = document.getElementById('launchWeb') as HTMLButtonElement;
const stop = document.getElementById('stopWeb') as HTMLButtonElement;
const status = document.getElementById('connection') as HTMLElement;
const language = document.getElementById('language') as HTMLButtonElement;
const address = document.getElementById('mapAddress') as HTMLInputElement;

let mapWindow: Window | null;

let session: { port: MessagePort; requests: Map<number, AbortController> } | null;

let monitor: ReturnType<typeof setInterval>;

let targetOrigin: string | null;

function validate() {
  const target = mapAddress(address.value.trim());
  launch.disabled = !target;
  address.ariaInvalid = String(!target);
  status.textContent = target
    ? ''
    : translate('Enter the Atlas URL on GitHub Pages or a local address such as http://127.0.0.1:8080/.');

  return target;
}

function disconnect() {
  if (!session) return;
  for (const controller of session.requests.values()) controller.abort();
  session.requests.clear();
  session.port.postMessage({ closed: true });
  session.port.close();
  session = null;
}

function end() {
  disconnect();
  mapWindow = null;
  targetOrigin = null;
  address.readOnly = false;
  clearInterval(monitor);
  launch.hidden = language.hidden = false;
  stop.hidden = true;
  status.textContent = translate('Disconnected');
}

function start() {
  if (location.origin !== local || window !== window.top) return;
  const target = validate();
  if (!target || mapWindow) return;
  targetOrigin = new URL(target).origin;
  address.value = target;
  const plan = /^#plan=[A-Za-z0-9_-]{1,90000}$/.test(location.hash) ? location.hash : '';
  mapWindow = window.open(target + '?live=1&lang=' + locale + plan, '_blank');
  if (!mapWindow) {
    status.textContent = translate('Allow the mod to open a new tab, then try again.');

    return;
  }

  launch.hidden = language.hidden = true;
  address.readOnly = true;
  stop.hidden = false;
  status.textContent = translate('Opening the map…');
  monitor = setInterval(() => {
    if (mapWindow?.closed) end();
  }, 1000);
}

window.addEventListener('message', (event) => {
  if (
    !mapWindow ||
    event.source !== mapWindow ||
    event.origin !== targetOrigin ||
    event.data !== handshake ||
    event.ports.length !== 1
  )
    return;
  const [port] = event.ports;
  if (!port) return;
  disconnect();

  const requests: Map<number, AbortController> = new Map();
  session = { port, requests };
  status.textContent = translate('Connected. Keep this tab open while you play.');
  port.onmessage = async ({ data }: MessageEvent<unknown>) => {
    if (session?.port !== port || !data || typeof data !== 'object') return;
    const kind = 'kind' in data ? data.kind : undefined;
    if (kind === 'disconnect') {
      end();

      return;
    }

    const id = 'id' in data ? data.id : undefined;
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return;
    if (kind === 'cancel') {
      requests.get(id)?.abort();

      return;
    }

    if (requests.has(id)) return;
    const controller = new AbortController();
    requests.set(id, controller);
    let payload: unknown = null;
    try {
      const mask = kind === 'loot' ? 0 : 'mask' in data ? data.mask : undefined;
      if (typeof kind !== 'string' || typeof mask !== 'number') throw Error('Invalid Live request');
      const response = await fetch(endpoint(kind, mask), {
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (response.ok) payload = await response.json();
    } catch {
      // The game may have been closed. Never pass HTTP details to the page.
    } finally {
      requests.delete(id);
    }

    if (!controller.signal.aborted) port.postMessage({ id, payload });
  };
});
window.addEventListener('pagehide', end);

language.onclick = switchLanguage;
if (location.origin === local && window === window.top) {
  (document.getElementById('connectionControls') as HTMLElement).hidden = false;
  address.after(status);
  const requested = new URL(location.href).searchParams.get('map');
  address.value = requested ?? site;
  address.addEventListener('input', validate);
  validate();
  launch.onclick = start;
  stop.onclick = end;
} else status.textContent = translate('Start Live from the mod on the computer running the game.');
