import { local, site, mapAddress, handshake, endpoint } from './bridge.js';
import { locale, switchLanguage, translate } from './language.js';

const launch = document.getElementById('launchWeb') as HTMLButtonElement;
const stop = document.getElementById('stopWeb') as HTMLButtonElement;
const status = document.getElementById('connection') as HTMLElement;
const language = document.getElementById('language') as HTMLButtonElement;
const useSite = document.getElementById('useSite') as HTMLButtonElement;
const consent = document.getElementById('consent') as HTMLElement;
const address = document.getElementById('mapAddress') as HTMLInputElement;

let mapWindow: Window | null;

let session: { port: MessagePort; requests: Map<number, AbortController> } | null;

let monitor: ReturnType<typeof setInterval>;

let reminder: ReturnType<typeof setTimeout>;

let targetOrigin: string | null;

function feedback(message: string, warning = false) {
  status.className = warning ? 'warning' : '';
  status.textContent = translate(message);
}

function validate() {
  const target = mapAddress(address.value.trim());
  useSite.hidden = target === site;
  launch.disabled = !target;
  address.ariaInvalid = String(!target);
  if (target) feedback('');
  else feedback('Enter the Atlas URL on GitHub Pages or a local address such as http://127.0.0.1:8080/.');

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
  if (!mapWindow) return;
  const paired = !!session;
  const restore = document.activeElement === stop;
  disconnect();
  mapWindow = null;
  targetOrigin = null;
  address.readOnly = false;
  clearInterval(monitor);
  clearTimeout(reminder);
  launch.hidden = language.hidden = consent.hidden = false;
  stop.hidden = true;
  validate();
  if (paired) feedback('Disconnected. Connect again to open a new map tab.');
  if (restore) launch.focus();
}

function start() {
  if (mapWindow || location.origin !== local || window !== window.top) return;
  const target = validate();
  if (!target) return;
  address.value = target;
  const plan = /^#plan=[A-Za-z0-9_-]{1,90000}$/.test(location.hash) ? location.hash : '';
  mapWindow = window.open(target + '?live=1&lang=' + locale + plan, '_blank');
  if (!mapWindow) {
    feedback('Allow pop-ups for 127.0.0.1 in your browser, then try again.', true);

    return;
  }

  targetOrigin = new URL(target).origin;
  const restore = document.activeElement === launch || document.activeElement === address;
  launch.hidden = language.hidden = consent.hidden = useSite.hidden = true;
  address.readOnly = true;
  stop.textContent = translate('Cancel');
  stop.hidden = false;
  feedback('Opening the map…');
  if (restore) stop.focus();
  // A slow first load can still finish. Cancellation revokes the old window's consent.
  reminder = setTimeout(() => {
    feedback('The map hasn’t responded. Check the new tab. If the address is wrong, cancel and try again.', true);
  }, 12000);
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
  clearTimeout(reminder);
  stop.textContent = translate('Disconnect');
  feedback('Connected. Keep this tab open while you play.');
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
  const controls = document.getElementById('connectionControls') as HTMLElement;
  controls.hidden = false;
  address.after(status);
  const requested = new URL(location.href).searchParams.get('map');
  address.value = requested ?? site;
  language.onclick = () => {
    // Keep the selected destination and plan when changing language. Never put
    // arbitrary pasted text or credentials into the loopback URL.
    const url = new URL(location.href);
    const target = mapAddress(address.value.trim());
    if (target === site) url.searchParams.delete('map');
    else url.searchParams.set('map', target ?? '');
    history.replaceState(null, '', url);
    switchLanguage();
  };
  address.addEventListener('input', validate);
  controls.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    // Focus moves from the address to Connect, then between Connect and
    // Cancel or Disconnect. A held key must never activate the next button.
    if (event.repeat || event.isComposing || event.keyCode === 229) {
      if (event.target instanceof HTMLButtonElement) event.preventDefault();
      return;
    }
    if (event.target === address) {
      event.preventDefault();
      if (!mapWindow && validate()) launch.focus();
    }
  });
  useSite.onclick = () => {
    address.value = site;
    validate();
    address.focus();
  };
  validate();
  launch.onclick = start;
  stop.onclick = end;
} else status.textContent = translate('Start Live from the mod on the computer running the game.');
