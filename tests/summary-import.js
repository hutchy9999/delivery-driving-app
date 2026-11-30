require('./dialog-compat');
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
const file=name=>({name,mimeType:'image/png',buffer:Buffer.from('synthetic image')});
// Synthetic copies of the real Just Eat summary layout (not real orders).
const first=`18:28\nFriday 27 November\n£17.52\nTotal Earnings\nTransit Pay\n£13.65\nBonus\n£2.87\nReimbursements Pay\n£0.00\nTips\n£1.00\nDelivery Runs\n#5732 11111 Delivered\nMcDonald's® - Openshaw Manchester\n£4.66 >\n(McDonald's® - Openshaw\nManchester)\n#5732 22222 Delivered\nMcDonald's® - Openshaw Manchester\n£5.94 >\n(McDonald's® - Openshaw\nManchester)`;
const second=`#5732 22222 Delivered\nMcDonald's® - Openshaw Manchester £5.94 >\n#5731 33333 Delivered\n#5731 44444 Delivered\nMcDonald's® - Openshaw Manchester £6.92 >\n(McDonald's® - Openshaw\nManchester)`;
const texts={'a.png':first,'b.png':second};
// The summaries are for Friday 27 November, so the page's clock is set to that day.
const NOW=Date.UTC(2026,10,27,18,40);
const PICK="McDonald's® - Openshaw, Lime Square, Manchester M11 1DA";
(async()=>{const browser=await chromium.launch();try{
 for(const withGps of [false,true]){
  const context=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});
  const bulk=[];
  await context.route('https://api.postcodes.io/**',route=>{const body=route.request().postDataJSON?.()||{};bulk.push(body.postcodes||[]);const at={'M11 1DA':[53.5,-2.2],'M18 8QB':[53.51,-2.21],'M11 2AB':[53.55,-2.3]};return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,result:(body.postcodes||[]).map(q=>({query:q,result:at[q]?{latitude:at[q][0],longitude:at[q][1]}:null}))})});});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.clock.install({time:NOW});
  await page.goto(base);
  const start=NOW-4*3600000;
  await page.evaluate(({start,PICK,withGps})=>{
   const at=m=>new Date(start+m*60000).toISOString();
   localStorage.clear();
   const offers=[
    {id:'o1',at:at(10),shiftId:'live',fee:4.64,miles:1.9,pickup:PICK,dropoffs:['16 Cheddar Street, M18 8QB'],base:20,shown:26,source:'screenshot'},
    {id:'o2',at:at(60),shiftId:'live',fee:5.9,miles:2.2,pickup:PICK,dropoffs:['16 Cheddar Street, M18 8QB'],base:22,shown:28,source:'screenshot'},
    {id:'o3',at:at(120),shiftId:'live',fee:6.9,miles:2.6,pickup:PICK+'\n'+PICK,dropoffs:['16 Cheddar Street, M18 8QB','16 Cheddar Street, M18 8QB'],base:30,shown:36,source:'screenshot'},
    {id:'o4',at:at(30),shiftId:'live',fee:3.2,miles:3.4,pickup:'Other Cafe, 2 Road, M11 2AB',dropoffs:['16 Cheddar Street, M18 8QB'],base:18,shown:24,source:'screenshot'}];
   localStorage['sp.offers']=JSON.stringify(offers);localStorage['sp.active']=JSON.stringify({id:'live',start:at(0)});localStorage['sp.settings']=JSON.stringify({fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1.16,handoverMins:3});
   if(withGps){
    // A trace that stops at the McDonald's pickup and the drop-off for offers 1-3, and never visits the cafe.
    const pts=[],P=[53.5,-2.2],D=[53.51,-2.21];
    const leg=(t0,a,b,sec)=>{for(let i=0;i<=sec/10;i++){const f=i/(sec/10);pts.push({at:new Date(t0).getTime()+i*10000,lat:a[0]+(b[0]-a[0])*f,lng:a[1]+(b[1]-a[1])*f,accuracy:10,speed:8});}};
    const stay=(t0,c,sec)=>{for(let i=0;i<=sec/10;i++)pts.push({at:new Date(t0).getTime()+i*10000,lat:c[0]+(i%2)*0.000005,lng:c[1],accuracy:12,speed:0.2});};
    for(const [m] of [[12],[62],[122]]){const t=new Date(at(m)).getTime();leg(t,[53.49,-2.19],P,100);stay(t+100000,P,300);leg(t+400000,P,D,200);stay(t+600000,D,90);leg(t+690000,D,[53.48,-2.18],120);}
    window.__trace=pts;
    window.NativeTracking={isNative:true,points:async()=>window.__trace,endShift(){},offer(){},sync(){}};
   }
  },{start,PICK,withGps});
  if(withGps)await page.addInitScript(()=>{});
  await page.goto(base+'#home');await page.goto(base+'#end');await page.locator('#summary-import').waitFor();
  assert.equal(await page.locator('#summary-card, #summary-import').count()>0,true);
  await page.evaluate(({texts})=>{OfferOCR.recognize=async file=>({text:texts[file.name],confidence:90});},{texts});
  assert.equal(await page.locator('#summary-import').getAttribute('data-state'),'idle');assert.equal(await page.locator('#summary-files').getAttribute('multiple')!==null,true,'several screenshots can be chosen');
  await page.setInputFiles('#summary-files',[file('a.png'),file('b.png')]);
  await page.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='done');
  const result=await page.textContent('#summary-result');
  assert.match(result,/All 3 jobs found/,'runs counted once even though they overlap');assert.match(result,/Matches Just Eat’s total/);assert.match(result,/3 matched to offers you checked/);assert.match(result,/0 with pay only/);assert.match(result,/1 offer not taken/);
  assert.equal(await page.inputValue('[name=earnings]'),'17.52','earnings come from the summary');
  if(withGps)assert.match(result,/GPS confirmed the finish time of 3 jobs/);else assert.doesNotMatch(result,/GPS/);
  assert.equal(bulk.length>0,withGps,'postcodes are only looked up when there is a GPS trace to compare');if(withGps)assert.ok(bulk.every(list=>list.length>=1)&&bulk.length===1,'one bulk request for all postcodes');
  await page.fill('[name=miles]','12');await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));
  const saved=await page.evaluate(()=>({deliveries:JSON.parse(localStorage['sp.deliveries']),offers:JSON.parse(localStorage['sp.offers']),shifts:JSON.parse(localStorage['sp.shifts']),places:JSON.parse(localStorage['sp.places']||'[]')}));
  assert.equal(saved.shifts[0].earnings,17.52);assert.equal(saved.deliveries.length,3,'three runs became three jobs');
  assert.deepEqual(saved.deliveries.map(d=>d.fee).sort(),['4.66','5.94','6.92'],'actual pay from the summary');
  assert.deepEqual(saved.deliveries.map(d=>d.miles).sort(),['1.9','2.2','2.6'],'miles from the matched offers');
  assert.ok(saved.deliveries.every(d=>d.source==='summary'&&d.shiftId==='live'&&d.platformId&&d.settings&&d.workflowMode==='simple'));
  assert.deepEqual(saved.offers.filter(o=>o.outcome==='declined').map(o=>o.id),['o4']);assert.equal(saved.offers.filter(o=>o.outcome==='accepted').length,3);
  if(withGps){
   assert.ok(saved.deliveries.every(d=>d.timeSource==='gps'),'finish times from the trace');assert.ok(saved.deliveries.every(d=>d.etaPrediction&&d.collectionStop?.eligible),'predictions and collection stops kept for learning');
   assert.ok(saved.deliveries.every(d=>Math.abs(d.collectionStop.minutes-5)<0.5),'the five minute wait is found');
   assert.equal(saved.places.length,1,'one branch learned from the pickups');assert.equal(saved.places[0].autoLearned,true);assert.equal(saved.places[0].waits.length,3);assert.equal(saved.places[0].postcode,'M11 1DA');
   const ordered=saved.deliveries.map(d=>+new Date(d.completedAt)).sort((a,b)=>a-b);assert.ok(ordered[0]<ordered[1]&&ordered[1]<ordered[2],'times follow the trace');
  }else assert.ok(saved.deliveries.every(d=>d.timeSource==='estimated'));
  // The shift page shows the three jobs and earnings.
  await page.goto(base+'#history');assert.ok((await page.textContent('main')).includes('17.52'));
  assert.deepEqual(errors,[]);await context.close();
 }
 // Edge cases on one page: wrong day, missing screenshot, unreadable image, re-import, more than five files.
 const context=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.clock.install({time:NOW});
 await page.goto(base);const start=NOW-3*3600000;
 await page.evaluate(({start,PICK})=>{localStorage.clear();localStorage['sp.active']=JSON.stringify({id:'live',start:new Date(start).toISOString()});localStorage['sp.offers']=JSON.stringify([{id:'o1',at:new Date(start+600000).toISOString(),shiftId:'live',fee:4.64,miles:1.9,pickup:PICK,dropoffs:[],base:20,shown:26}]);},{start,PICK});
 await page.goto(base+'#home');await page.goto(base+'#end');await page.locator('#summary-import').waitFor();
 await page.evaluate(({texts})=>{window.seen=[];OfferOCR.recognize=async file=>{seen.push(file.name);if(file.name==='bad.png')throw Error('unreadable');return {text:texts[file.name]||texts['a.png'],confidence:90};};},{texts});
 // Only the first five of many files are read.
 await page.setInputFiles('#summary-files',['1','2','3','4','5','6','7'].map(n=>file(n+'.png')));await page.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='done');assert.equal(await page.evaluate(()=>seen.length),5,'at most five screenshots are read');
 // Only the first screenshot: the runs don't reach the total, so the user is told how much is missing.
 await page.setInputFiles('#summary-files',[file('a.png')]);await page.waitForFunction(()=>document.querySelector('#summary-result')&&!document.querySelector('#summary-result').hidden&&/isn’t in these screenshots/.test(document.querySelector('#summary-result').textContent)||false,null,{timeout:15000}).catch(()=>{});
 let result=await page.textContent('#summary-result');assert.match(result,/£\d+\.\d\d isn’t in these screenshots/);assert.match(result,/kept as “Other earnings”/,'the gap is explained');
 // A page that can't be read.
 await page.setInputFiles('#summary-files',[file('bad.png')]);await page.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='error');assert.match(await page.textContent('#summary-status'),/Could not read these screenshots/);
 // Shift can still be saved without any summary.
 await page.fill('[name=earnings]','40');await page.fill('[name=miles]','20');await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));assert.equal(await page.evaluate(()=>JSON.parse(localStorage['sp.deliveries']||'[]').length),0,'finishing without a summary creates no jobs');
 // The Just Eat total is the shift total: it replaces a typed figure, and a missing screenshot is kept as "Other earnings".
 await page.goto(base+'#home');await page.evaluate(({start,PICK})=>{localStorage.clear();localStorage['sp.active']=JSON.stringify({id:'live2',start:new Date(start).toISOString()});},{start,PICK});await page.goto(base+'#end');await page.locator('#summary-import').waitFor();
 await page.evaluate(({texts})=>{OfferOCR.recognize=async file=>({text:texts[file.name]||texts['a.png'],confidence:90});},{texts});
 await page.fill('[name=earnings]','99');await page.fill('[name=miles]','5');
 await page.setInputFiles('#summary-files',[file('a.png')]);await page.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='done');
 assert.equal(await page.locator('#summary-import').getAttribute('data-outcome'),'missing');assert.equal(await page.inputValue('[name=earnings]'),'17.52','the typed 99 is replaced by the Just Eat total');assert.equal(await page.locator('[name=earnings]').evaluate(el=>el.readOnly),true,'the total is locked to the summary');
 await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));
 const withOther=await page.evaluate(()=>JSON.parse(localStorage['sp.shifts'])[0]);assert.equal(withOther.earnings,17.52);assert.ok(withOther.otherEarnings>0&&withOther.otherEarnings<17.52,'the gap is kept as other earnings: '+withOther.otherEarnings);
 const jobsSum=await page.evaluate(()=>JSON.parse(localStorage['sp.deliveries']).reduce((t,d)=>t+Number(d.fee),0));assert.ok(Math.abs(jobsSum+withOther.otherEarnings-17.52)<0.011,'jobs plus other earnings add up to the total: '+jobsSum+' + '+withOther.otherEarnings);
 // A summary for another day is flagged and not used.
 await page.clock.setSystemTime(new Date('2026-11-30T18:40:00Z'));
 await page.goto(base+'#home');await page.evaluate(()=>{localStorage.clear();localStorage['sp.active']=JSON.stringify({id:'live3',start:new Date(Date.now()-3*3600000).toISOString()});});await page.goto(base+'#end');await page.locator('#summary-import').waitFor();
 await page.evaluate(({texts})=>{OfferOCR.recognize=async file=>({text:texts[file.name]||texts['a.png'],confidence:90});},{texts});
 await page.setInputFiles('#summary-files',[file('a.png'),file('b.png')]);await page.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='done');
 assert.equal(await page.locator('#summary-import').getAttribute('data-outcome'),'day');assert.match(await page.textContent('#summary-result'),/This summary is for Friday 27 November/);assert.equal(await page.locator('[name=earnings]').evaluate(el=>el.readOnly),false,'a wrong-day summary does not lock the total');
 await page.fill('[name=earnings]','30');await page.fill('[name=miles]','5');await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));assert.equal(await page.evaluate(()=>JSON.parse(localStorage['sp.deliveries']||'[]').length),0,'a wrong-day summary creates no jobs');
 assert.deepEqual(errors,[]);
 console.log('Summary import passed: up to five screenshots, completeness check, wrong day, unreadable image, matching to offers, declined offers, GPS finish times/waits/branches, and saving without a summary.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
