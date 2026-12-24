/** Must be imported first: it adjusts the page before the app's modules run. */

// zod otherwise probes `new Function`, which a strict CSP reports as a violation.
(globalThis as { __zod_globalConfig?: { jitless?: boolean } }).__zod_globalConfig = { jitless: true };

// The API is inside the page, so being offline changes nothing: no "You are offline" banner.
Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
window.addEventListener('offline', (e) => e.stopImmediatePropagation(), true);

/*
 * A frame sandboxed without allow-forms never fires `submit`: the browser stops before the event. The app's
 * answer box is a form, so we send that event ourselves and cancel the native submission everywhere.
 */
function submit(event: Event, form: HTMLFormElement): void {
  event.preventDefault();
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

document.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement) || !e.target.form) return;
    if (e.repeat) e.preventDefault();
    else submit(e, e.target.form);
  },
  true,
);
document.addEventListener(
  'click',
  (e) => {
    const button = e.target instanceof Element ? e.target.closest('button') : null;
    if (button?.type === 'submit' && button.form) submit(e, button.form);
  },
  true,
);
