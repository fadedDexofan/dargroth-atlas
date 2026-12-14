import { local, site, handshake, endpoint } from './bridge.js';
import { locale, switchLanguage, translate } from './language.js';

const launch = document.getElementById('launchWeb');
const stop = document.getElementById('stopWeb');
const status = document.getElementById('connection');
const language = document.getElementById('language');
let mapWindow, session, monitor;

function disconnect() {
  if (!session) return;
  session.controller.abort();
  session.port.postMessage({ closed: true });
  session.port.close();
  session = null;
}

function end() {
  disconnect();
  mapWindow = null;
  clearInterval(monitor);
  launch.hidden = language.hidden = false;
  stop.hidden = true;
  status.textContent = translate('Disconnected');
}

function start() {
  if (location.origin !== local || window !== window.top) return;
  const plan = /^#plan=[A-Za-z0-9_-]{1,90000}$/.test(location.hash) ? location.hash : '';
  mapWindow = window.open(site + '?live=1&lang=' + locale + plan, '_blank');
  if (!mapWindow) {
    status.textContent = translate('Allow the mod to open a new tab, then try again.');

    return;
  }

  launch.hidden = language.hidden = true;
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
    event.origin !== new URL(site).origin ||
    event.data !== handshake ||
    event.ports.length !== 1
  )
    return;
  disconnect();
  const [port] = event.ports;
  const controller = new AbortController();
  session = { port, controller };
  status.textContent = translate('Connected. Keep this tab open while you play.');
  port.onmessage = async ({ data }) => {
    const { id, kind, mask } = data ?? {};
    if (controller.signal.aborted) return;
    if (kind === 'disconnect') {
      end();

      return;
    }

    if (!Number.isSafeInteger(id)) return;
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
    }

    if (!controller.signal.aborted) port.postMessage({ id, payload });
  };
});
window.addEventListener('pagehide', end);

language.onclick = switchLanguage;
if (location.origin === local && window === window.top) {
  launch.disabled = false;
  launch.onclick = start;
  stop.onclick = end;
} else status.textContent = translate('Start Live from the mod on the computer running the game.');
