// History rows show total earnings; a shift's page shows the total, a pay-only list of its jobs, "Other earnings" for any gap, and
// lets a shift saved without its Just Eat summary add it later. The cost breakdown is folded away by default.
const assert=require('node:assert/strict');const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
const S={fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1.16,goodPerHour:15,okPerHour:12,townMph:15,handoverMins:3};
(async()=>{const browser=await chromium.launch();try{
 for(const colorScheme of ['light','dark']){
  const context=await browser.newContext({...devices['Pixel 7'],colorScheme,serviceWorkers:'block'});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'#home');
  await page.evaluate(S=>{localStorage.clear();const iso=ms=>new Date(ms).toISOString(),now=Date.now(),H=3600000,D=86400000;
   const shifts=[{id:'a',start:iso(now-2*D-4*H),end:iso(now-2*D),miles:30,earnings:51.3,otherEarnings:6.4,settings:S},{id:'b',start:iso(now-5*D-4*H),end:iso(now-5*D),miles:25,earnings:57.2,noSummary:true,settings:S},{id:'c',start:iso(now-9*D-4*H),end:iso(now-9*D),miles:20,earnings:40,settings:S}];
   const job=(i,fee,name,drop,mins)=>({id:'j'+i,shiftId:'a',workflowMode:'simple',source:'summary',platformId:'just-eat',restaurantName:name,fee:String(fee),miles:'2.1',acceptedAt:iso(now-2*D-3*H+i*1800000),completedAt:iso(now-2*D-3*H+i*1800000+1500000),offerDetails:{source:'summary',pickup:name,dropoffs:[`1 Road, ${drop}`]},collectionStop:{source:'gps-trace',eligible:true,minutes:mins},settings:S});
   localStorage['sp.settings']=JSON.stringify(S);localStorage['sp.shifts']=JSON.stringify(shifts);
   localStorage['sp.deliveries']=JSON.stringify([job(0,5.31,"McDonald's Openshaw",'M11 1DA',6),job(1,5.55,'Tesco Express','M43 6AX',3),job(2,4.6,"Domino's Ancoats",'M4 6AA',4)]);
   localStorage['sp.offers']=JSON.stringify(Array.from({length:5},(_,i)=>({id:'o'+i,at:iso(now-2*D-3*H),shiftId:'a',fee:5,miles:2,shown:20,base:20})));},S);
  // ---- History rows: total earnings, a tag for the shift without its summary
  await page.goto(base+'#history');await page.reload();
  const rows=await page.locator('.shift-row').allTextContents();assert.equal(rows.length,3);assert.match(rows[0],/£51\.30/);assert.match(rows[0],/3 jobs/);assert.doesNotMatch(rows[0],/\/hr/,'earnings, not a rate');
  assert.match(rows[1],/No summary/);assert.match(rows[1],/£57\.20/);assert.doesNotMatch(rows[0]+rows[2],/No summary/);
  // ---- A shift with its summary
  await page.click('.shift-row >> nth=0');await page.waitForFunction(()=>location.hash==='#shift/a'&&document.querySelector('#shift-hero'));
  assert.equal(await page.textContent('#title'),'Shift review');assert.match(await page.textContent('#shift-hero .hero-earnings'),/^£51\.30$/);assert.match(await page.textContent('#shift-hero'),/\/hr profit/);assert.match(await page.textContent('#shift-hero'),/3 jobs/);
  const jobRows=await page.locator('#job-rows .job-row').allTextContents();assert.equal(jobRows.length,4,'three jobs and the Other earnings row');
  assert.match(jobRows[0],/McDonald's Openshaw/);assert.match(jobRows[0],/→ M11/);assert.match(jobRows[0],/waited 6 min/);assert.match(jobRows[0],/£5\.31/);assert.doesNotMatch(jobRows[0],/\/hr/,'jobs show pay only');
  assert.match(await page.textContent('#other-earnings'),/Other earnings[\s\S]*£6\.40/);assert.match(await page.textContent('#job-rows'),/Offers checked: 5 · taken: 3/);
  assert.equal(await page.locator('#no-summary').count(),0,'no missing-summary banner when the summary was imported');
  assert.equal(await page.locator('#breakdown').evaluate(el=>el.open),false,'the cost breakdown is folded away by default');
  assert.equal(await page.locator('a[href^="#delivery-edit"]').first().isVisible(),false,'jobs are not editable from the main view');
  await page.click('#breakdown > summary');assert.equal(await page.locator('#review-time').isVisible(),true,'breakdown opens');
  // ---- A shift without its summary: banner, add button, and the summary section on its edit page
  await page.goto(base+'#shift/b');await page.reload();
  assert.match(await page.textContent('#no-summary'),/No Just Eat summary yet/);assert.match(await page.textContent('#shift-hero .hero-earnings'),/£57\.20/);assert.equal(await page.locator('#job-rows').count(),0);
  await page.click('#add-summary');await page.waitForFunction(()=>location.hash==='#edit/b');await page.locator('#summary-import').waitFor();assert.equal(await page.textContent('#title'),'Edit shift');
  // A shift that already has its jobs does not offer the summary again.
  await page.goto(base+'#edit/a');await page.reload();await page.waitForSelector('[name=earnings]');assert.equal(await page.locator('#summary-import').count(),0);
  // ---- Delete can be undone
  await page.goto(base+'#shift/c');await page.reload();await page.click('#del');await page.waitForFunction(()=>location.hash==='#history');assert.equal(await page.evaluate(()=>JSON.parse(localStorage['sp.shifts']).length),2);
  await page.click('.toast-action');await page.waitForFunction(()=>location.hash==='#shift/c');assert.equal(await page.evaluate(()=>JSON.parse(localStorage['sp.shifts']).length),3,'Undo restores the shift');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no sideways overflow');
  assert.deepEqual(errors,[]);await context.close();}
 console.log('Shift page passed: History shows total earnings and a No summary tag; the shift page shows the total, pay-only jobs, Other earnings and offers taken; the breakdown is folded; summary can be added later; delete has Undo.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
