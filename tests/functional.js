require('./dialog-compat');
const {offerField}=require('./offer-helper');
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { mockPhoton } = require('./photon-mock');
const URL = 'http://localhost:8765/';
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('FAIL:', msg); } };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true, permissions: ['geolocation'], geolocation: { latitude: 51.5072, longitude: -0.1276, accuracy: 12 } });
  let searchDown = false; const searches = [];
  await mockPhoton(ctx, { fail: () => searchDown, log: searches });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  let dialogAnswer = true, lastDialog = '';
  p.on('dialog', d => { lastDialog = d.message(); dialogAnswer ? d.accept() : d.dismiss(); });
  const toast = async () => { await p.waitForTimeout(80); return (await p.isVisible('#toast')) ? p.textContent('#toast') : ''; };
  const tap = async (s) => { if (s === '#cancel' && !(await p.isVisible(s))) await p.click('.shift-options summary'); await p.click(s); await p.waitForTimeout(60); };
  const openSettings = async () => { if (await p.locator('#gear').isVisible()) await tap('#gear'); else await p.evaluate(() => { if (location.hash === '#settings') render(); else location.hash = '#settings'; }); };
  const fillMinutes = async (value) => { if (!(await p.isVisible('[name=mins]'))) await p.click('.offer-extra summary'); await p.fill('[name=mins]', value); };
  const hash = () => p.evaluate(() => location.hash);
  const ls = (k) => p.evaluate(k => JSON.parse(localStorage[k] || 'null'), k);

  await p.goto(URL);
  // 0. no graph; net earnings shows from the start
  ok(await p.locator('#chart').count() === 0, 'the Shift page has no graph');
  ok(await p.isVisible('#net-today'), 'net earnings card visible with no data');
  ok(await p.locator('a.btn.link[href="#areas"], a.btn.link[href="#add"]').count() === 0, 'no text links under the Shift page');
  // 1. first-run banner
  ok(await p.isVisible('.notice'), 'first-run banner visible');
  await tap('.notice'); ok(await hash() === '#settings', 'banner opens settings');

  // 2. settings
  ok((await p.textContent('#derived')).includes('£0.14'), 'default fuel/mile shown (1.40, 45mpg = £0.14?) ' + await p.textContent('#derived'));
  const setSetting = async (name, value) => { await tap(`[data-setting=${name}]`); await p.fill('#sheet-input', String(value)); await p.click('[data-sheet-save]'); await p.waitForTimeout(80); };
  await setSetting('fuelPrice', '1.70'); await setSetting('mpg', '32');
  ok((await p.textContent('#derived')).includes('£0.24'), 'derived fuel/mile updates');
  ok(await p.inputValue('[name=insurancePerHour]') === '1.16', 'insurance defaults to £1.16/hr');
  ok(!(await p.$('[name=taxPct]')) && !/tax/i.test(await p.textContent('main')), 'no tax in settings');
  ok(!(await p.$('[name=hoursPerWeek]')) && !(await p.$('[name=otherMonthly]')), 'hours/week and monthly boxes removed');
  await tap('[data-setting=maintPence]'); await p.fill('#sheet-input', '-5'); await p.click('[data-sheet-save]');
  ok(await p.isVisible('#sheet-error'), 'a negative value is rejected in the sheet'); await p.click('[data-sheet-cancel]');
  await tap('[data-tab=home]');
  const st = await ls('sp.settings');
  ok(st && st.fuelPrice === 1.7 && st.mpg === 32 && !('hoursPerWeek' in st), 'settings saved as soon as a sheet is saved: ' + JSON.stringify(st));
  ok(st.maintPence === 5, 'maintenance kept after a rejected value');
  ok(!(await p.isVisible('.notice')), 'banner gone after settings saved');
  await openSettings();
  ok(await p.inputValue('[name=mpg]') === '32', 'settings shown after reopening');
  ok((await p.textContent('[data-value-for=mpg]')).includes('32'), 'row shows the saved value');
  await tap('[data-setting=mpg]'); await p.fill('#sheet-input', '0'); await p.click('[data-sheet-save]');
  ok((await p.textContent('#sheet-error')).includes('MPG'), 'MPG 0 rejected'); await p.click('[data-sheet-cancel]');
  ok((await ls('sp.settings')).mpg === 32, 'MPG 0 not saved');
  await setSetting('maintPence', '5');
  ok((await toast()) === 'Saved', 'save toast');
  ok((await ls('sp.settings')).maintPence === 5, 'maintenance saved');
  await p.keyboard.press('Escape');

  // 3. tabs
  for (const t of ['order', 'places', 'history', 'home']) {
    await tap(`[data-tab=${t}]`);
    ok(await p.getAttribute(`[data-tab=${t}]`, 'aria-current') === 'page', `tab ${t} marked current`);
  }
  ok(!(await p.$('[data-tab=settings]')), 'settings is no longer a tab');
  await openSettings();
  ok(await hash() === '#settings' && await p.$eval('#gear', (g) => g.classList.contains('active')), 'gear opens settings');
  await tap('[data-tab=home]');

  // 4. start, cancel (dismiss + accept)
  await p.fill('#odo', '48210'); await tap('#start');
  ok(await p.isVisible('#end'), 'active shift shown');
  ok((await p.textContent('main')).includes('48210'), 'start odometer shown');
  dialogAnswer = false; await tap('#cancel');
  ok(await p.isVisible('#end'), 'cancel dismissed keeps shift');
  dialogAnswer = true; await tap('#cancel');
  ok(await p.isVisible('#start') && !(await ls('sp.active')), 'cancel accepted clears shift');

  // 5. start, survive reload, end with validation
  await p.fill('#odo', '48210'); await tap('#start');
  await p.evaluate(() => { const a = JSON.parse(localStorage['sp.active']); a.start = new Date(Date.now() - 5 * 3600e3).toISOString(); localStorage['sp.active'] = JSON.stringify(a); });
  await p.reload();
  ok((await p.textContent('#clock')).startsWith('5h'), 'clock shows elapsed after reload');
  await tap('#end'); ok(await hash() === '#end', 'end opens form');
  ok(await p.evaluate(() => document.activeElement.name) === 'earnings', 'earnings box focused');
  ok(await p.inputValue('[name=startOdo]') === '48210', 'start odo carried over');
  const submit = async () => { await tap('#f button[type=submit]'); await p.waitForTimeout(60); return (await p.isVisible('#err')) ? p.textContent('#err') : ''; };
  ok((await submit()).includes('earnings'), 'empty earnings error');
  await p.fill('[name=earnings]', '75');
  ok((await p.textContent('#preview')).includes('/hr'), 'live preview appears');
  ok((await submit()).includes('miles'), 'missing miles error');
  await p.evaluate(() => document.querySelectorAll('details.more-details').forEach(d=>{d.open=true;}));
  await p.fill('[name=endOdo]', '48200');
  ok(await p.inputValue('[name=miles]') === '', 'miles not filled when end < start');
  await p.fill('[name=miles]', '5');
  ok((await submit()).includes('lower'), 'end odo < start odo error');
  await p.fill('[name=endOdo]', '48240');
  ok(await p.inputValue('[name=miles]') === '30', 'miles auto-filled from odometer');
  await p.evaluate(() => document.querySelectorAll('details.more-details').forEach(d=>{d.open=true;}));
  const startVal = await p.inputValue('[name=start]');
  await p.fill('[name=end]', startVal);
  ok((await submit()).includes('after'), 'end before start error');
  await p.fill('[name=end]', await p.evaluate(() => { const d = new Date(); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; }));
  await p.fill('[name=note]', 'test <b>note</b>');
  await submit();
  ok((await hash()).startsWith('#shift/'), 'saved -> detail');
  ok(!(await ls('sp.active')), 'active shift cleared');
  const detail = await p.textContent('main');
  ok(detail.includes('£7.25') && detail.includes('test <b>note</b>'), 'detail shows fuel £7.25 and escaped note');
  ok(detail.includes('Insurance (£1.16/hr)') && detail.includes('−£5.80'), '5h shift charges £5.80 insurance');
  ok(detail.includes('before tax') && !/take-home/i.test(detail), 'shift review explicitly shows profit before tax');

  // 6. Android back from detail should not reopen the end form
  await p.goBack(); ok(!['#end'].includes(await hash()), 'back after save does not return to form: ' + await hash());
  await p.goForward();

  // 7. edit
  const id = (await hash()).split('/')[1];
  await tap('#edit'); ok(await hash() === '#edit/' + id, 'edit opens');
  await p.fill('[name=earnings]', '80'); await submit();
  ok((await ls('sp.shifts')).length === 1 && (await ls('sp.shifts'))[0].earnings === 80, 'edit updates, no duplicate');
  // settings snapshot preserved on edit even if settings change
  await p.evaluate(() => { const s = JSON.parse(localStorage['sp.settings']); s.fuelPrice = 9; localStorage['sp.settings'] = JSON.stringify(s); });
  await tap('#edit'); await p.fill('[name=earnings]', '81'); await submit();
  ok((await ls('sp.shifts'))[0].settings.fuelPrice === 1.7, 'old shift keeps its fuel price');
  await p.evaluate(() => { const s = JSON.parse(localStorage['sp.settings']); s.fuelPrice = 1.7; localStorage['sp.settings'] = JSON.stringify(s); });

  // 8. done -> home summaries
  await tap('#done'); ok(await hash() === '#home', 'done goes home');
  ok((await p.textContent('#net-today')).includes('Net earnings today') && !(await p.textContent('main')).includes('Saved shift summaries'), 'net earnings card only, no saved summaries fold-out');
  ok((await p.inputValue('#odo')) === '48240' && (await p.getAttribute('#odo', 'placeholder')) === 'Last: 48240', 'last odometer prefilled');
  ok(await p.evaluate(() => scrollY) === 0, 'new screen opens at the top');
  ok((await p.textContent('#net-today .net-total')).includes('£66.45'), 'net earnings today: ' + await p.textContent('#net-today .net-total'));

  // 9. add a past shift (miles typed, no odometer), different week
  await tap('.tab[data-tab="history"]'); await tap('text=+ Add a past shift'); ok(await hash() === '#add', 'add a past shift from History');
  await p.fill('[name=earnings]', '40'); await p.fill('[name=miles]', '12.5');
  await p.evaluate(() => document.querySelectorAll('details.more-details').forEach(d=>{d.open=true;}));
  await p.fill('[name=start]', '2026-10-01T18:00'); await p.fill('[name=end]', '2026-10-01T21:00');
  await submit(); ok((await hash()).startsWith('#shift/'), 'past shift saved');
  await tap('[data-tab=history]');
  ok((await p.$$('.week')).length === 2, 'two week groups');
  ok((await p.$$('.shift-row')).length === 2, 'two shift rows');
  const firstDate = await p.textContent('.shift-row b');
  ok(!firstDate.includes('Thu 1 Oct'), 'newest first');
  await tap('.shift-row >> nth=1'); ok((await hash()).startsWith('#shift/'), 'row opens detail');
  // 10. delete
  await tap('#del');
  ok((await ls('sp.shifts')).length === 1 && await hash() === '#history', 'delete removes at once, back to history (no confirm box)');
  ok((await p.textContent('#toast')).includes('Shift deleted') && (await p.textContent('#toast')).includes('Undo'), 'delete offers Undo');
  await tap('.toast-action'); await p.waitForTimeout(100);
  ok((await ls('sp.shifts')).length === 2 && (await hash()).startsWith('#shift/'), 'Undo brings the shift back');
  await tap('#del');
  ok((await ls('sp.shifts')).length === 1, 'deleted again');
  await tap('text=+ Add a past shift'); ok(await hash() === '#add', 'history add button');

  // 11. exports
  await openSettings();
  const [csv] = await Promise.all([p.waitForEvent('download'), tap('#csv')]);
  const csvText = fs.readFileSync(await csv.path(), 'utf8');
  ok(csv.suggestedFilename().endsWith('.csv') && csvText.split('\n').length === 2 && csvText.includes('"81.00"'), 'CSV export');
  const [bk] = await Promise.all([p.waitForEvent('download'), tap('#backup')]);
  const backup = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
  ok(backup.app === 'shift-profit' && backup.shifts.length === 1 && Array.isArray(backup.places), 'backup export includes places');

  // 12. restore: bad entries filtered, missing settings filled; same file twice
  backup.places.push({ id: 'pl1', name: 'Test Diner', waits: [{ at: '2026-10-01T12:00:00Z', mins: 5 }] }, { name: 'no id' }, null);
  backup.shifts.push({ id: 'x2', start: '2026-09-01T10:00:00Z', end: '2026-09-01T12:00:00Z', miles: 10, earnings: 20 }, { junk: true }, null);
  const f1 = require('os').tmpdir() + '/restore.json'; fs.writeFileSync(f1, JSON.stringify(backup));
  const restore = async (file) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('#restore')]); await fc.setFiles(file); await p.waitForTimeout(150); };
  await restore(f1);
  ok(lastDialog.includes('Restore 2 shifts'), 'restore counts only valid shifts: ' + lastDialog);
  const restoredPlaces = await ls('sp.places');
  ok((await ls('sp.shifts')).length === 2 && restoredPlaces.length === 1 && restoredPlaces[0].parkType === '' && restoredPlaces[0].spot === null, 'restored 2 shifts and 1 valid place');
  ok(lastDialog.includes('2 shifts and 1 place from'), 'restore dialog counts places');
  await p.evaluate(() => localStorage['sp.shifts'] = '[]');
  lastDialog = ''; await restore(f1);
  ok(lastDialog.includes('Restore 2'), 'same file can be chosen twice');
  await tap('[data-tab=history]');
  ok((await p.$$('.shift-row')).length === 2, 'history renders restored shift without settings');
  const f2 = require('os').tmpdir() + '/bad.json'; fs.writeFileSync(f2, '{"hello":1}');
  await openSettings(); await restore(f2);
  ok((await toast()).includes("doesn't look like"), 'bad file rejected');
  await p.evaluate(() => localStorage.removeItem('sp.places'));

  // Settings: a blank box keeps its value instead of becoming 0
  await openSettings();
  await setSetting('fuelPrice', '1.55');
  await tap('[data-setting=fuelPrice]'); await p.fill('#sheet-input', ''); await p.click('[data-sheet-save]'); await p.waitForTimeout(80);
  ok((await ls('sp.settings')).fuelPrice === 1.55 && await p.inputValue('[name=fuelPrice]') === '1.55', 'a blank sheet keeps the last value, not 0');
  await setSetting('fuelPrice', '1.7');
  // Backup reminder
  await p.evaluate(() => { localStorage.removeItem('sp.lastBackup'); const sh = JSON.parse(localStorage['sp.shifts']); while (sh.length < 3) sh.push({ ...sh[0], id: 'x' + sh.length }); localStorage['sp.shifts'] = JSON.stringify(sh); });
  await tap('[data-tab=home]');
  ok(!(await p.isVisible('#backup-now')) && !(await p.textContent('main')).includes('Back up your shifts'), 'no backup reminder banner on the Shift page, even when never backed up');
  await openSettings();
  const [bk2] = await Promise.all([p.waitForEvent('download'), tap('#backup')]);
  ok(bk2.suggestedFilename().endsWith('.json') && !!(await ls('sp.lastBackup')), 'backup from Settings saves');
  await openSettings();
  ok((await p.textContent('main')).includes('Last backup:') && !(await p.textContent('main')).includes('Last backup: never'), 'settings shows last backup date');
  await tap('[data-tab=home]');

  // 13. narrow phone: no sideways scrolling on any screen
  await p.setViewportSize({ width: 320, height: 640 });
  for (const h of ['#home', '#order', '#places', '#settings', '#history', '#add', '#shift/' + id, '#edit/' + id]) {
    await p.goto(URL + h); await p.waitForTimeout(50);
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'no overflow at 320px on ' + h);
  }

  // 15. offline
  await p.goto(URL); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
  await ctx.setOffline(true); await p.reload();
  ok(await p.isVisible('[data-tab=home]'), 'app loads offline');
  await ctx.setOffline(false);

  ok(errors.length === 0, 'no JS errors: ' + errors.join('; '));
  console.log(`\n${pass} passed, ${fail} failed`);
   if (fail) process.exitCode = 1;
  await b.close();
})();
