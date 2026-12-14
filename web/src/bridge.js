// A user opens a chosen map from the mod's local consent page. Only this
// window pair gets a MessagePort. The mod's HTTP endpoints stay same-origin.
export const local = 'http://127.0.0.1:19747';

export const site = 'https://fadeddexofan.github.io/dargroth-atlas/';

// Check the literal authority before URL parsing normalizes aliases such as 127.1.
/** @param {string} raw */
export function mapAddress(raw) {
  if (raw === site) return site;
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{3,4}(?:\/[^?#\\\s]*)?$/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (Number(url.port) < 1024 || url.port === '19747') return null;
    if (url.pathname.endsWith('/index.html')) return new URL('.', url).href;

    return url.href.endsWith('/') ? url.href : url.href + '/';
  } catch {
    return null;
  }
}

export const mapRoot = new URL('../', import.meta.url).href;

export const hosted = !!mapAddress(mapRoot);

/** @param {string} lang */
export function connectUrl(lang) {
  const url = new URL('/connect.html', local);
  url.searchParams.set('lang', lang);
  if (hosted && mapRoot !== site) url.searchParams.set('map', mapRoot);

  return url.href;
}

export const webLive = hosted && new URLSearchParams(location.search).get('live') === '1';

export const handshake = 'dargroth-live-1';

/** @type {MessagePort | null} */
let port;

export let ended = false;
let nextId = 0;
/** @type {Map<number, {finish: (data:unknown)=>void, cancel:()=>void}>} */
const pending = new Map();

function close() {
  for (const { cancel } of pending.values()) cancel();
  port?.close();
  port = null;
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

/**
 * @param {'state'|'loot'} kind
 * @param {number} mask
 * @param {AbortSignal} signal
 * @returns {Promise<unknown>}
 */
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
  if (signal.aborted) throw Error('Live unavailable');
  if (!port) open();
  const channel = port;
  if (!channel) throw Error('Missing Live port');
  const id = ++nextId;

  return new Promise((resolve, reject) => {
    /** @param {unknown} payload */
    const finish = (payload) => {
      pending.delete(id);
      signal.removeEventListener('abort', cancel);
      if (payload == null) reject(Error('Live unavailable'));
      else resolve(payload);
    };

    const cancel = () => {
      channel.postMessage({ kind: 'cancel', id });
      finish(null);
    };

    pending.set(id, { finish, cancel });
    signal.addEventListener('abort', cancel, { once: true });
    channel.postMessage({ id, kind, mask });
  });
}

// The remote tab never supplies a URL, headers or arbitrary query strings.
/** @param {string} kind @param {number} mask */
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
