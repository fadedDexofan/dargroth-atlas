import { webLive, connectUrl } from './bridge.js';
import { translate } from './language.js';
import { snapshot, usePlan as apply } from './profiles.js';
import { planClass, $, standalone } from './ui.js';

export function initSharing() {
  $('exportPlan').onclick = () => {
    const data = snapshot();
    if (!data) return;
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
    alert(
      translate(
        'Could not open this plan. Select a JSON file exported from Share. For a backup, open My builds.',
      ),
    );
  }

  const dialog = $('share');
  const shareHint = () =>
    webLive
      ? translate('This link opens the planner without connecting to your game.')
      : standalone
        ? translate(
            'Running locally? Use Export plan to share the file with a friend. To import into Live, load a character of the same class.',
          )
        : translate(
            'This link requires the mod. To share with someone who plays without it, export the plan and open it on the website.',
          );
  $('sendPlan').onclick = () => {
    const plan = snapshot();
    if (!plan) return;
    const url = new URL(location.href);
    url.search = document.documentElement.lang === 'en' ? '' : '?lang=' + document.documentElement.lang;
    url.hash =
      'plan=' + btoa(JSON.stringify(plan)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    $('shareUrl').value = url.href;
    $('toLive').hidden = !standalone;
    $('toLive').href = connectUrl(document.documentElement.lang) + url.hash;
    $('shareInfo').textContent = shareHint();
    dialog.showModal();
    $('shareUrl').select();
  };

  $('copyLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('shareUrl').value);
      $('shareInfo').textContent = translate('Link copied.') + ' ' + shareHint();
    } catch {
      $('shareUrl').select();
      $('shareInfo').textContent = translate('Copy the selected link manually.') + ' ' + shareHint();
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
  if (!standalone) window.addEventListener('hero-ready', loadLink);
}
