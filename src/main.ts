// Keep this entry independent of the module graph. Even a missing dependency
// or a rejected top-level await must leave a way to reload the same URL.
const startup = document.getElementById('startup');
const retry = startup?.querySelector('button');
if (!startup || !retry) throw Error('Missing startup controls');
startup.querySelector('small')?.remove();
retry.onclick = () => location.reload();
const slow = window.setTimeout(() => {
  retry.hidden = false;
}, 12000);
try {
  await import('./app.js');
  startup.remove();
} catch (error) {
  console.error('Atlas startup failed', error);
  startup.classList.add('failed');
  retry.hidden = false;
  retry.focus();
  // A missing module can prevent language.js from running at all.
  void import('./language.js').catch(() => {});
} finally {
  clearTimeout(slow);
}
export {};
