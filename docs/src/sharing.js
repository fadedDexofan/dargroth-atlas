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
  $('importPlan').onclick = () => $('planFile').click();
  $('planFile').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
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
        'Не удалось открыть план. Выбери JSON из раздела «Обмен». Для резервной копии открой «Мои билды».',
      ),
    );
  }
  const dialog = $('share');
  const shareHint = () =>
    standalone
      ? translate(
          'Если атлас запущен локально, отправь другу файл через «Скачать план». Для переноса в Live загрузи героя того же класса.',
        )
      : translate(
          'Ссылка работает только с модом. Чтобы поделиться планом без мода, скачай JSON и открой его на сайте.',
        );
  $('sendPlan').onclick = () => {
    const plan = snapshot();
    if (!plan) return;
    const url = new URL(location.href);
    url.search = document.documentElement.lang === 'en' ? '?lang=en' : '';
    url.hash =
      'plan=' +
      btoa(JSON.stringify(plan)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    $('shareUrl').value = url.href;
    $('toLive').hidden = !standalone;
    $('toLive').href = 'http://127.0.0.1:19747/' + url.search + url.hash;
    $('shareInfo').textContent = shareHint();
    dialog.showModal();
    $('shareUrl').select();
  };
  $('copyLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('shareUrl').value);
      $('shareInfo').textContent = translate('Ссылка скопирована.') + ' ' + shareHint();
    } catch {
      $('shareUrl').select();
      $('shareInfo').textContent =
        translate('Скопируй выделенную ссылку вручную.') + ' ' + shareHint();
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
