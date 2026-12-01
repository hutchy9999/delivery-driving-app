require('./dialog-compat');
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:8765/index.html#settings');
  const day = 86400000, now = Date.now();
  await p.evaluate(([n, d]) => {
    const o = (id, at) => ({ id, at: new Date(at).toISOString(), fee: 5, miles: 2, pickup: 'x', shiftId: null });
    localStorage.setItem('sp.offers', JSON.stringify([o('a', n - 3 * d), o('b', n - d), o('c', n)]));
  }, [now, day]);
  await p.reload();
  await p.click('#clear-old-offers');
  await p.click('[data-app-dialog] button.danger, [data-app-dialog] button:has-text("Clear")');
  const left = await p.evaluate(() => JSON.parse(localStorage.getItem('sp.offers')).map(o => o.id));
  if (left.join() !== 'c') throw new Error('expected only today kept, got ' + left);
  await p.click('.snackbar button, [data-toast] button, button:has-text("Undo")');
  const back = await p.evaluate(() => JSON.parse(localStorage.getItem('sp.offers')).length);
  if (back !== 3) throw new Error('undo failed ' + back);
  if (errs.length) throw new Error(errs.join());
  console.log('Clear old offers passed: keeps today, removes earlier, Undo restores.');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
