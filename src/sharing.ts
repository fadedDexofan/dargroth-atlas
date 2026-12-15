import { webLive, connectUrl } from './bridge.js';
import { translate } from './language.js';
import { snapshot, usePlan as apply } from './profiles.js';
import { planClass, $, standalone } from './ui.js';

export function initSharing() {
  const dialog = $('share');
  const fileFirst = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const copy = $('copyLink');
  const download = $('exportPlan');
  const link = $('shareUrl');
  const status = $('shareInfo');
  copy.classList.toggle('primary', !fileFirst);
  download.classList.toggle('primary', fileFirst);

  download.onclick = () => {
    const data = snapshot();
    if (!data) return unavailable();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      }),
    );
    a.download = 'Dargroth-' + planClass() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const picker = $('planFile');
  $('importPlan').onclick = () => picker.click();
  picker.onchange = async () => {
    const f = picker.files?.[0];
    picker.value = '';
    if (!f) return;
    try {
      if (f.size > 65536) throw Error();
      if (apply(JSON.parse(await f.text()))) dialog.close();
    } catch {
      invalid();
    }
  };

  function invalid() {
    alert(translate('Could not open this plan. Select a JSON file exported from Share. For a backup, open My builds.'));
  }

  function shareHint() {
    if (!standalone && !webLive)
      return translate(
        'This link needs the Live mod on this computer. To share the plan, export it and send the file.',
      );
    if (fileFirst)
      return translate('This link works only on this computer. To share the plan, export it and send the file.');
    if (webLive) return translate('This link opens the planner without connecting to your game.');
    return translate('Anyone with this link can open the plan. To use it in Live, load a character of the same class.');
  }
  function unavailable() {
    link.value = '';
    $('toLive').href = connectUrl(document.documentElement.lang);
    $('shareActions').hidden = link.hidden = true;
    status.textContent = translate('To share a plan, connect Live and load a character.');
    if (!dialog.open) dialog.showModal();
  }

  function showShare() {
    const plan = snapshot();
    if (!plan) return unavailable();
    $('shareActions').hidden = link.hidden = false;
    const url = new URL(location.href);
    url.search = document.documentElement.lang === 'en' ? '' : '?lang=' + document.documentElement.lang;
    url.hash = 'plan=' + btoa(JSON.stringify(plan)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    link.value = url.href;
    $('toLive').hidden = !standalone;
    $('toLive').href = connectUrl(document.documentElement.lang) + url.hash;
    status.textContent = shareHint();
    if (!dialog.open) dialog.showModal();
    // On short screens, focusing the file actions skips the privacy summary.
    const body = dialog.querySelector('.dialogBody');
    if (body && body.scrollHeight > body.clientHeight) {
      body.scrollTop = 0;
      $('closeShare').focus();
    } else if (fileFirst) download.focus();
    else link.select();
  }

  $('sendPlan').onclick = showShare;

  copy.onclick = async () => {
    const value = link.value;
    try {
      await navigator.clipboard.writeText(value);
      if (link.value !== value) return;
      status.textContent = translate('Link copied.') + ' ' + shareHint();
    } catch {
      if (link.value !== value) return;
      link.select();
      status.textContent = translate('Copy the selected link manually.') + ' ' + shareHint();
    }
  };

  $('closeShare').onclick = () => dialog.close();

  function loadLink() {
    if (!location.hash.startsWith('#plan=')) return;
    if (!standalone && !planClass()) return;
    const code = location.hash.slice(6);
    history.replaceState(null, '', location.pathname + location.search);
    try {
      if (code.length > 90000) throw Error();
      apply(JSON.parse(atob(code.replaceAll('-', '+').replaceAll('_', '/'))));
    } catch {
      invalid();
    }
  }

  loadLink();
  window.addEventListener('hashchange', loadLink);
  if (!standalone) {
    window.addEventListener('hero-ready', () => {
      loadLink();
      if (dialog.open && link.hidden) showShare();
    });
    window.addEventListener('atlas-position', () => {
      if (dialog.open && !planClass() && !link.hidden) unavailable();
    });
  }
}
