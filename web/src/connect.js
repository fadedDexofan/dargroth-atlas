import { local, site, mapAddress, handshake, endpoint } from './bridge.js';
import { locale, switchLanguage, translate } from './language.js';

const launch = /** @type {HTMLButtonElement} */ (document.getElementById('launchWeb'));
const stop = /** @type {HTMLButtonElement} */ (document.getElementById('stopWeb'));
const status = /** @type {HTMLElement} */ (document.getElementById('connection'));
const language = /** @type {HTMLButtonElement} */ (document.getElementById('language'));
const address = /** @type {HTMLInputElement} */ (document.getElementById('mapAddress'));
/** @type {Window | null} */
let mapWindow;
/** @type {{port: MessagePort,requests: Map<number, AbortController>} | null} */
let session;
/** @type {ReturnType<typeof setInterval>} */
let monitor;
/** @type {string | null} */
let targetOrigin;

function validate() {
  const target = mapAddress(address.value.trim());
  launch.disabled = !target;
  status.textContent = target
    ? ''
    : translate('Use the official map or a local Atlas address such as http://127.0.0.1:8080/.');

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
  disconnect();
  const [port] = event.ports;
  /** @type {Map<number, AbortController>} */
  const requests = new Map();
  session = { port, requests };
  status.textContent = translate('Connected. Keep this tab open while you play.');
  port.onmessage = async ({ data }) => {
    const { id, kind, mask } = data ?? {};
    if (session?.port !== port) return;
    if (kind === 'disconnect') {
      end();

      return;
    }

    if (!Number.isSafeInteger(id)) return;
    if (kind === 'cancel') {
      requests.get(id)?.abort();

      return;
    }

    if (requests.has(id)) return;
    const controller = new AbortController();
    requests.set(id, controller);
    let payload = null;
    try {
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
  const requested = new URL(location.href).searchParams.get('map');
  address.value = requested ?? site;
  address.addEventListener('input', validate);
  validate();
  launch.onclick = start;
  stop.onclick = end;
} else status.textContent = translate('Start Live from the mod on the computer running the game.');
