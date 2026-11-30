// The app shows its own confirmation dialog (a <dialog data-app-dialog>) instead of the browser's confirm(). Most tests were written
// against Playwright's page.on('dialog', ...). This shim keeps them working: it watches for the app's dialog and hands the existing
// handler a Dialog-like object (message / accept / dismiss) that presses the real buttons. Load it first in a test file.
const playwright = require('playwright');
function observe() {
  if (window.__appDialogObserver) return; window.__appDialogObserver = true;
  const seen = new WeakSet();
  const check = () => document.querySelectorAll('dialog[data-app-dialog][open]').forEach(async (dialog) => {
    if (seen.has(dialog)) return; seen.add(dialog);
    const message = [dialog.querySelector('h2')?.textContent, dialog.querySelector('p')?.textContent].filter(Boolean).join(' ');
    const choice = await window.__appDialogSeen(message);
    dialog.querySelector(choice === 'accept' ? '[data-dialog-confirm]' : '[data-dialog-cancel]')?.click();
  });
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
}
// The shift page keeps its detailed cost and time breakdown in a fold-out that is closed for people. The older detail tests read it,
// so every test page opens it as soon as it appears (the default-closed state is checked in tests/shift-page.js).
function openBreakdown() {
  const open = () => document.querySelectorAll('details.breakdown:not([data-keep-closed]), details#recent-jobs').forEach((d) => { if (!d.dataset.autoOpened) { d.dataset.autoOpened = '1'; d.open = true; } });
  new MutationObserver(open).observe(document, { subtree: true, childList: true });
}
function patchPage(page) {
  if (page.__dialogPatched) return page; page.__dialogPatched = true;
  page.addInitScript(openBreakdown).catch(() => {});
  const originalOn = page.on.bind(page), handlers = [];
  let installed = false;
  function install() {
    if (installed) return; installed = true;
    return Promise.all([
      page.exposeBinding('__appDialogSeen', async (_source, message) => {
        let choice = 'dismiss';
        const dialog = { message: () => message, type: () => 'confirm', accept: async () => { choice = 'accept'; }, dismiss: async () => { choice = 'dismiss'; } };
        for (const handler of handlers) await handler(dialog);
        return choice;
      }),
      page.addInitScript(observe),
      page.evaluate(observe).catch(() => {}), // a page that is already open needs it too
    ]);
  }
  page.on = (event, handler) => {
    if (event !== 'dialog') return originalOn(event, handler);
    handlers.push(handler); Promise.resolve(install()).catch(() => {}); return page;
  };
  return page;
}
for (const kind of ['chromium']) {
  const type = playwright[kind], launch = type.launch.bind(type);
  type.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser);
    browser.newContext = async (...a) => { const context = await newContext(...a); const make = context.newPage.bind(context); context.newPage = async (...p) => patchPage(await make(...p)); return context; };
    browser.newPage = async (...a) => patchPage(await newPage(...a));
    return browser;
  };
}
