// Atlas 0.26.1 and earlier cached the site but had no version preference.
// Limit this first-visit check to workers for this exact project URL.
async function usedEarlierMap(root: URL) {
  try {
    const prefix = 'dargroth:' + root.href + ':';
    return (await caches.keys()).some((key) => {
      if (!key.startsWith(prefix)) return false;
      const generation = Number(key.slice(prefix.length));
      return Number.isInteger(generation) && generation > 0 && generation < 50;
    });
  } catch {
    return false;
  }
}

export async function initChangelog(button: HTMLButtonElement, dialog: HTMLDialogElement, standalone: boolean) {
  const version = button.querySelector('.atlasVersion')?.textContent?.trim();
  const root = new URL('../', import.meta.url);
  const key = 'dargroth:' + root.pathname + ':seenVersion';

  function open() {
    dialog.showModal();
    const notes = dialog.querySelector('.dialogBody');
    if (notes) notes.scrollTop = 0;
    if (!version) return;
    try {
      localStorage.setItem(key, version);
    } catch {
      // The button still works if storage is blocked.
    }
  }

  button.onclick = open;
  const copy = button.cloneNode(true);
  if (copy instanceof HTMLButtonElement) {
    copy.removeAttribute('id');
    copy.onclick = open;
    document.getElementById('labClose')?.before(copy);
  }

  if (!standalone || !version || location.hash || new URLSearchParams(location.search).has('live')) return;
  let previous: string | null;
  try {
    previous = localStorage.getItem(key);
    if (previous === version) return;
    if (previous === null) {
      const returning = await usedEarlierMap(root);
      // Someone may have opened the notes manually or in another tab while waiting.
      if (localStorage.getItem(key) === version) return;
      if (!returning) {
        localStorage.setItem(key, version);
        return;
      }
    }
  } catch {
    return;
  }

  if (!location.hash && !document.querySelector('dialog[open]')) open();
}
