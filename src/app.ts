import { initChangelog } from './changelog.js';
import { initFrameStats } from './frame-stats.js';
import { switchLanguage, translate } from './language.js';
import { initLab } from './lab.js';
import { initGestures } from './gestures.js';
import { initTracker } from './tracker.js';
import { initLibrary } from './library.js';
import { initRelief } from './relief.js';
import { $, standalone, info, panel, atlasState } from './ui.js';
import { initMap, draw, build, resize } from './map.js';
import { startLive, behind, avatar } from './live.js';
import { sync, dots, spotlight } from './markers.js';
import { placeSteps, paintSteps } from './route.js';
import { initRuns } from './runs.js';
import { selectClass } from './planner.js';
import { createRun } from './profiles.js';
import { initSharing } from './sharing.js';
import { hosted, webLive } from './bridge.js';

// Older browsers ignore closedby. A drag or a tap on the dialog's padding must stay inside.
if (!('closedBy' in HTMLDialogElement.prototype)) {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let startedOutside = false;
    const onBackdrop = (event: MouseEvent) => {
      if (event.target !== dialog || event.button !== 0) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    };
    dialog.addEventListener('pointerdown', (event) => {
      startedOutside = event.isPrimary && onBackdrop(event);
    });
    dialog.addEventListener('pointercancel', () => {
      startedOutside = false;
    });
    dialog.addEventListener('click', (event) => {
      if (startedOutside && onBackdrop(event)) dialog.close();
      startedOutside = false;
    });
  }
}

$('closeLayers').onclick = () => $('show').click();
$('closeRoute').onclick = () => $('guide').click();

// A panel can leave some tools exposed on desktop or in landscape. Skip only
// covered controls in the tab order, without disabling clicks on the map.
const mapControls = document.querySelectorAll<HTMLElement>(
  'main .mapTools :is(button, select), main nav button, #loc, #liveDetails, #brief',
);
function updatePanelFocus() {
  const route = $('route');
  const layersOpen = !panel.classList.contains('hide');
  $('show').setAttribute('aria-expanded', String(layersOpen));
  const cover = layersOpen ? panel : innerWidth < 850 && route.classList.contains('mobile') ? route : null;
  const area = cover?.getBoundingClientRect();
  for (const control of mapControls) {
    if (control.closest('dialog')) {
      control.removeAttribute('tabindex');
      continue;
    }
    if (area) {
      const { left, right, top, bottom } = control.getBoundingClientRect();
      if (right > area.left && left < area.right && bottom > area.top && top < area.bottom) {
        control.tabIndex = -1;
        continue;
      }
    }
    control.removeAttribute('tabindex');
  }
}
const panels = new MutationObserver(updatePanelFocus);
for (const element of [panel, $('route')]) panels.observe(element, { attributeFilter: ['class'] });
window.addEventListener('resize', updatePanelFocus);

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === 'Escape') {
    if (!info.hidden) info.querySelector<HTMLButtonElement>('#close')?.click();
    else if (!panel.classList.contains('hide')) $('show').click();
    else if ($('route').classList.contains('mobile')) $('guide').click();
    else if (atlasState.pin) $('marker').click();
  }

  if ((e.key === '/' || e.key === '?') && e.target instanceof Element && !e.target.matches('input,select,textarea')) {
    e.preventDefault();
    if (e.key === '?') $('showHelp').click();
    else $('directory').click();
  }
});
import { prefix } from './storage.js';

try {
  atlasState.veil = localStorage.getItem(prefix + 'veil') === '1';
} catch {}

$('veil').checked = !!atlasState.veil;
$('veil').onchange = () => {
  atlasState.veil = $('veil').checked;
  atlasState.beacon = null;
  try {
    localStorage.setItem(prefix + 'veil', atlasState.veil ? '1' : '0');
  } catch {}

  info.hidden = true;
  build();
  atlasState.renderProgress(true);
};

const liveTopic = webLive ? 'session' : hosted ? 'setup' : standalone ? 'unsupported' : 'offline';
for (const section of document.querySelectorAll<HTMLElement>('[data-live-help]')) {
  section.hidden = section.dataset.liveHelp !== liveTopic;
}

const help = $('helpDialog');
for (const topic of help.querySelectorAll('details')) {
  topic.ontoggle = () => {
    if (help.open && topic.open) topic.scrollIntoView({ block: 'nearest' });
  };
}

for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-help]')) {
  button.onclick = () => {
    for (const section of help.querySelectorAll('details')) {
      section.open = section.dataset.topic === button.dataset.help;
    }
    help.showModal();
    help.querySelector('details[open]')?.scrollIntoView({ block: 'start' });
  };
}

function updateConnection() {
  $('connectionWarning').textContent = navigator.onLine ? '' : translate('Offline');
  $('showHelp').classList.toggle('offline', !navigator.onLine);
}
window.addEventListener('online', updateConnection);
window.addEventListener('offline', updateConnection);
updateConnection();

$('language').onclick = switchLanguage;
initMap({ sync, behind, avatar, dots, spotlight, placeSteps, paintSteps });
initFrameStats(prefix + 'fps');
initLab();
initGestures();
initTracker();
initLibrary();
initRelief();
$('names').onchange = draw;
build();
resize();
window.onresize = resize;
if (standalone) initRuns(selectClass, createRun);
startLive();
// Check for a shared plan before initSharing consumes its URL fragment.
initChangelog($('showChanges'), $('changelog'), standalone);
initSharing();
// The catalog loads asynchronously. Do not accept clicks before handlers exist.
const header = document.querySelector('body > header');
if (header instanceof HTMLElement) {
  // Tab can leave a partially visible control clipped in either mobile toolbar.
  header.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.matches(':focus-visible')) {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  header.inert = false;
}
$('wrap').inert = false;

if (standalone && 'serviceWorker' in navigator) {
  const badge = $('offlineStatus');
  const unavailable = () => {
    badge.textContent = translate('Offline cache unavailable');
  };

  navigator.serviceWorker
    .register(new URL('../sw.js', import.meta.url))
    .then((registration) => {
      // Registration succeeds before cache.addAll finishes. If it fails,
      // ready never resolves on a first visit. An older active copy still works.
      const pending = () => registration.installing ?? registration.waiting ?? registration.active;
      const status = () => {
        if (registration.active?.state === 'activated') {
          badge.textContent = navigator.onLine ? translate('Available offline') : translate('Offline');
          return;
        }
        const candidate = pending();
        if (!candidate || candidate.state === 'redundant') unavailable();
      };
      const watch = () => {
        pending()?.addEventListener('statechange', status);
        status();
      };
      registration.addEventListener('updatefound', watch);
      window.addEventListener('online', status);
      window.addEventListener('offline', status);
      watch();
    })
    .catch(unavailable);
}
