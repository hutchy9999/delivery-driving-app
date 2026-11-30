require('./dialog-compat');
const {offerField}=require('./offer-helper');
const { chooseProvider } = require('./provider-helper');
// Visits every screen in light and dark mode; runs axe + a 48px tap-target check.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { mockPhoton } = require('./photon-mock');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const MIN = 48;
(async () => {
  const b = await chromium.launch();
  const out = {};
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ ...devices['Pixel 7'], colorScheme: scheme, permissions: ['geolocation'], geolocation: { latitude: 51.5, longitude: -0.12 } });
    await mockPhoton(ctx);
    const p = await ctx.newPage();
    p.on('dialog', d => d.accept());
    await p.goto('http://localhost:8765/');
    const shift = { id: 'abc', start: '2026-10-20T10:00:00Z', end: '2026-10-20T15:00:00Z', startOdo: '100', endOdo: '130', miles: 30, earnings: 75, note: 'rainy', settings: { fuelPrice: 1.7, mpg: 32, maintPence: 5, insurancePerHour: 1.16 } };
    const screens = [
      ['home-empty', async () => { await p.evaluate(() => {localStorage.clear();localStorage['sp.workflowMode']=JSON.stringify('detailed');}); await p.goto('http://localhost:8765/#home'); }],
      ['settings', async () => p.goto('http://localhost:8765/#settings')],
      ['history-empty', async () => p.goto('http://localhost:8765/#history')],
      ['add', async () => p.goto('http://localhost:8765/#add')],
      ['home-data', async () => { await p.evaluate(s => { localStorage['sp.shifts'] = JSON.stringify([s]); localStorage['sp.settings'] = JSON.stringify(s.settings); }, shift); await p.goto('http://localhost:8765/#history'); await p.goto('http://localhost:8765/#home'); }],
      ['history', async () => p.goto('http://localhost:8765/#history')],
      ['order-overview', async () => p.goto('http://localhost:8765/#order')],
      ['order-empty', async () => { await chooseProvider(p, 'just-eat'); }],
      ['order-good', async () => { await offerField(p, 'fee', '4'); await offerField(p, 'miles', '1.5'); }],
      ['order-ok', async () => { await offerField(p, 'fee', '5'); await offerField(p, 'miles', '3'); }],
      ['order-poor', async () => { await offerField(p, 'fee', '5'); await offerField(p, 'miles', '7'); }],
      ['order-picker', async () => { await p.fill('.picker-input', 'nand'); await p.waitForTimeout(600); }],
      ['pickup-new', async () => { await p.evaluate(() => { localStorage['sp.places'] = JSON.stringify([{ id: 'p1', name: "Nando's", area: '', note: '', parkType: '', parkLimit: '', ease: '', spot: null, waits: [] }]); localStorage['sp.order'] = JSON.stringify({ step: 'pickup', fee: '5', miles: '2', mins: '', placeId: 'p1' }); }); await p.goto('http://localhost:8765/#history'); await p.goto('http://localhost:8765/#order'); }],
      ['waiting', async () => { await p.click('#arrived'); }],
      ['delivering', async () => { await p.click('#got'); }],
      ['pickup-known', async () => { await p.evaluate(() => { localStorage['sp.places'] = JSON.stringify([{ id: 'p1', name: "Nando's", area: 'High St', note: 'Bays on Mill St', parkType: 'street', parkLimit: '60', ease: 'tricky', spot: { lat: 51.5, lng: -0.12, accuracy: 10, savedAt: '2026-10-20T10:00:00Z' }, waits: [{ at: '2026-10-20T10:00:00Z', mins: 7 }] }]); localStorage['sp.order'] = JSON.stringify({ step: 'pickup', placeId: 'p1' }); }); await p.goto('http://localhost:8765/#history'); await p.goto('http://localhost:8765/#order'); }],
      ['places', async () => p.goto('http://localhost:8765/#places')],
      ['place', async () => p.goto('http://localhost:8765/#place/p1')],
      ['shift', async () => p.goto('http://localhost:8765/#shift/abc')],
      ['edit', async () => p.goto('http://localhost:8765/#edit/abc')],
      ['active', async () => { await p.goto('http://localhost:8765/#home'); await p.click('#start'); }],
      ['end', async () => p.goto('http://localhost:8765/#end')],
    ];
    for (const [name, go] of screens) {
      await go(); await p.waitForTimeout(150);
      await p.addScriptTag({ content: AXE });
      const axe = await p.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa', 'best-practice'] })).violations
        .map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 4).join(' | ')}`));
      const small = await p.evaluate((MIN) => [...document.querySelectorAll('a,button,input,select,[onclick]')]
        .filter(e => e.offsetParent !== null && e.type !== 'file')
        .map(e => { const r = e.getBoundingClientRect(); return [e.id || e.name || e.textContent.trim().slice(0, 30) || e.tagName, Math.round(r.width), Math.round(r.height)]; })
        .filter(([, w, h]) => w < MIN || h < MIN), MIN);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      const key = name;
      out[key] = out[key] || {};
      out[key][scheme] = { axe, small, overflow };
    }
    await ctx.close();
  }
  for (const [k, v] of Object.entries(out)) {
    console.log('==', k);
    for (const [s, r] of Object.entries(v)) {
      if (r.axe.length) console.log(' ', s, 'axe:', r.axe.join('\n      '));
      if (r.small.length) console.log(' ', s, 'small:', JSON.stringify(r.small));
      if (r.overflow) console.log(' ', s, 'HORIZONTAL OVERFLOW');
    }
  }
  await b.close();
  if (Object.values(out).some((themes) => Object.values(themes).some((r) => r.axe.length || r.small.length || r.overflow))) process.exitCode = 1;
})();
