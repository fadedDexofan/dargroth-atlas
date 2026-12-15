// Simulate the browser rejecting a single request to open a tab.
export function blockPopup() {
  const open = window.open;
  window.open = () => {
    window.open = open;

    return null;
  };
}

// Send a delayed handshake from an actual tab, without loading the full map.
// A stale window must never be able to replace the current connection.
export function lateHandshake() {
  const channel = new MessageChannel();
  window.opener.postMessage('dargroth-live-1', 'http://127.0.0.1:19747', [channel.port2]);
  channel.port1.postMessage({ kind: 'state', id: 1, mask: 0 });
}
