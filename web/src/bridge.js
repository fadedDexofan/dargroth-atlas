// A user opens the official map from the mod's local consent page. Only this
// window pair gets a MessagePort. The mod's HTTP endpoints stay same-origin.
export const local = 'http://127.0.0.1:19747';

export const site = 'https://fadeddexofan.github.io/dargroth-atlas/';

export const hosted = new URL('../', import.meta.url).href === site;

export const webLive = hosted && new URLSearchParams(location.search).get('live') === '1';

export const handshake = 'dargroth-live-1';

let port;

export let ended = false;
let nextId = 0;
const pending = new Map();

function close() {
  port?.close();
  port = null;
  for (const { cancel } of pending.values()) cancel();
}

export function endSession() {
  ended = true;
  port?.postMessage({ kind: 'disconnect' });
  close();
}

function open() {
  if (!window.opener || window.opener.closed || window !== window.top) {
    ended = true;
    throw Error('Open Live through the mod');
  }

  const channel = new MessageChannel();
  port = channel.port1;
  port.onmessage = ({ data }) => {
    if (data.closed) {
      ended = true;
      close();
      window.dispatchEvent(new Event('atlas-disconnected'));

      return;
    }

    pending.get(data.id)?.finish(data.payload);
  };

  window.opener.postMessage(handshake, local, [channel.port2]);
}

export async function readLive(kind, mask, signal) {
  if (!webLive) {
    if (location.origin !== local) throw Error('Live is disabled');
    const response = await fetch(endpoint(kind, mask), {
      cache: 'no-store',
      signal,
      redirect: 'error',
    });
    if (!response.ok) throw Error('Live unavailable');

    return response.json();
  }

  if (ended) throw Error('Disconnected');
  if (!port) open();
  const id = ++nextId;

  return new Promise((resolve, reject) => {
    const finish = (payload) => {
      pending.delete(id);
      signal.removeEventListener('abort', cancel);
      if (payload == null) reject(Error('Live unavailable'));
      else resolve(payload);
    };

    const cancel = () => finish(null);
    if (signal.aborted) return cancel();
    pending.set(id, { finish, cancel });
    signal.addEventListener('abort', cancel, { once: true });
    port.postMessage({ id, kind, mask });
  });
}

// The remote tab never supplies a URL, headers or arbitrary query strings.
export function endpoint(kind, mask) {
  if (kind === 'loot') return './loot';
  if (kind !== 'state' || !Number.isInteger(mask) || mask < 0 || mask > 7)
    throw Error('Unknown Live request');
  const params = new URLSearchParams();
  if (mask & 3) params.set('loot', '1');
  if (mask & 4) params.set('creatures', '1');

  return mask ? './state?' + params : './state';
}

if (webLive) window.addEventListener('pagehide', close);
