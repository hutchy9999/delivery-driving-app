require('./dialog-compat');
const assert=require('node:assert/strict');const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
const file={name:'offer.png',mimeType:'image/png',buffer:Buffer.from('synthetic image')};
const offerText='18:21 Mt\n£4.64\nIncludes bonus\n1.9 mi - 2 stops\n1 pickup: Example Burgers\nLime Square, M11 1DA\nArrive at 6:27 PM\n1 delivery: Someone\n16 Cheddar Street, M18 8QB\nArrive at 6:41 PM';
(async()=>{const browser=await chromium.launch();try{
 // Automatic is the only workflow, in the browser as well (no Confirm button, no workflow choice).
 let ctx=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});let page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base+'#order');await page.evaluate(()=>localStorage.clear());await page.reload();await page.locator('#upload-card').waitFor();
 assert.equal(await page.locator('#take').count(),0,'no Confirm button');
 await ctx.close();
 // Android app (Capacitor): Automatic by default; no Confirm, nothing to finish.
 ctx=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});await ctx.addInitScript(()=>{window.Capacitor={isNativePlatform:()=>true};});page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base+'#home');await page.evaluate(()=>localStorage.clear());await page.reload();
 // Shift page before and during a shift.
 await page.locator('#start').waitFor();assert.equal(await page.locator('#net-today').count(),1,'idle: today’s net earnings');
 await page.click('#start');await page.locator('#auto-shift').waitFor();assert.equal(await page.locator('#net-today').count(),0,'no misleading £0.00 earnings card during the shift');assert.match(await page.textContent('#offers-checked'),/^0 offers checked/);
 // Reading an offer: verdict and log, no taps.
 await page.goto(base+'#order');await page.locator('#upload-card').waitFor();
 assert.equal(await page.locator('#take').count(),0,'no Confirm button');assert.equal(await page.locator('#clear').count(),0,'no clear button');assert.equal(await page.locator('[name=mins]').count(),0);
 await page.evaluate(t=>{OfferOCR.read=async()=>OfferOCR.parse(t);},offerText);
 await page.setInputFiles('#offer-screenshot',file);await page.getByText('Reading complete—',{exact:false}).waitFor();
 assert.match(await page.textContent('.offer-rate'),/^£\d+\.\d\d\/hr/);assert.equal(await page.evaluate(()=>store.offers.length),1);assert.equal(await page.evaluate(()=>store.offers[0].shiftId),await page.evaluate(()=>store.active.id),'logged against the running shift');assert.equal(await page.evaluate(()=>store.order.acceptedAt||null),null);
 await page.goto(base+'#home');assert.match(await page.textContent('#offers-checked'),/^1 offer checked/);
 // The next offer needs no clearing: just upload another screenshot.
 await page.goto(base+'#order');await page.evaluate(()=>{OfferOCR.read=async()=>OfferOCR.parse('18:30 Mt\n£6.10\n2.4 mi - 2 stops\n1 pickup: Other Cafe\n2 Road, M11 2AB\nArrive at 6:35 PM\n1 delivery: A\n3 Road, M18 8QB\nArrive at 6:50 PM');});
 await page.setInputFiles('#offer-screenshot',file);await page.getByText('Reading complete—',{exact:false}).waitFor();assert.equal(await page.evaluate(()=>store.offers.length),2);
 // Ending the shift: no unfinished order to block it, summary import offered.
 await page.goto(base+'#home');await page.click('#end');await page.locator('#summary-import').waitFor();assert.equal(await page.locator('#err').isHidden(),true);
 // Settings has no workflow choice any more.
 await page.goto(base+'#settings');assert.equal(await page.locator('[data-workflow]').count(),0);assert.doesNotMatch(await page.textContent('#view'),/Simple|Detailed/);
 // A job left half-way by an older version is cleared at start-up, and "All" providers is reset.
 {const old=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});const q=await old.newPage();await q.goto(base+'#home');await q.evaluate(()=>{localStorage.clear();localStorage['sp.order']=JSON.stringify({step:'pickup',acceptedAt:new Date().toISOString(),fee:'5',miles:'2'});localStorage['sp.platform']=JSON.stringify('all');});await q.reload();await q.waitForTimeout(300);assert.equal(await q.evaluate(()=>JSON.parse(localStorage['sp.order']).step),'offer');assert.equal(await q.evaluate(()=>JSON.parse(localStorage['sp.order']).acceptedAt||null),null);assert.equal(await q.evaluate(()=>JSON.parse(localStorage['sp.platform'])),'just-eat');await old.close();}
 // No nagging orange backup banner on the Shift page, however many shifts there are and however long since a backup.
 await page.evaluate(()=>{const day=86400000;store.shifts=[1,2,3,4,5].map(i=>({id:'old'+i,start:new Date(Date.now()-(i*2+1)*day).toISOString(),end:new Date(Date.now()-(i*2+1)*day+4*3600000).toISOString(),miles:20,earnings:50,settings:store.settings}));store.lastBackup=null;});
 await page.evaluate(()=>{store.active=null;});await page.goto(base+'#home');await page.reload();await page.locator('#start').waitFor();assert.doesNotMatch(await page.textContent('main, #view'),/Back up your shifts|Download backup now/);assert.equal(await page.locator('.card.notice').filter({hasText:'backup'}).count(),0);
 await page.goto(base+'#settings');assert.match(await page.textContent('#view'),/Last backup:\s*never/,'the backup button and last-backup date are still in Settings');
 // Settings says which build is installed, so an old APK can be told from a new one.
 await page.goto(base+'#settings');assert.equal((await page.textContent('#build-info')).trim(),'Browser version','no build stamp outside the APK');
 await page.evaluate(()=>{window.APP_BUILD={run:'9',commit:'abc1234',builtAt:'2026-11-29T19:20:00Z'};render();});assert.match(await page.textContent('#build-info'),/^Android app · build 9 \(abc1234\) · built /,'APK build number and commit');
 await page.evaluate(()=>{delete window.APP_BUILD;render();});
 // The workflow is part of a backup and restored with it.
 await page.goto(base+'#settings');const download=page.waitForEvent('download');await page.click('#backup');const backup=JSON.parse(require('node:fs').readFileSync(await(await download).path(),'utf8'));assert.equal(backup.workflowMode,'auto');
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('Automatic workflow passed: the only workflow (browser and Android), no Confirm/Finish, offers logged, shift card, no workflow setting, old half-finished jobs cleared, backup banner gone, build stamp.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
