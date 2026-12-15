export function initChangelog(button: HTMLButtonElement, dialog: HTMLDialogElement, standalone: boolean) {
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
    document.getElementById('labHelp')?.before(copy);
  }

  if (!standalone || !version || location.hash || new URLSearchParams(location.search).has('live')) return;
  try {
    const previous = localStorage.getItem(key);
    if (previous === version) return;
    if (previous === null) {
      localStorage.setItem(key, version);
      return;
    }
  } catch {
    return;
  }

  if (!document.querySelector('dialog[open]')) open();
}
