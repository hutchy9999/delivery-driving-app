require('./dialog-compat');
const assert=require('node:assert/strict');
const calc=require('../calc');const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
const S={fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1.2};
const iso=(h,m=0)=>new Date(Date.UTC(2026,10,27,h,m)).toISOString();
// ---- Arithmetic
const shift={start:iso(10),end:iso(14),miles:0,earnings:40,settings:S};
assert.equal(calc.breakMinutes(shift),0);assert.equal(calc.workedHours(shift),4);
const lunch={...shift,breaks:[{start:iso(12),end:iso(12,30)}]};
assert.equal(calc.breakMinutes(lunch),30);assert.equal(calc.workedHours(lunch),3.5);
let r=calc.calcShift(lunch);assert.equal(r.hours,3.5);assert.ok(Math.abs(r.insurance-3.5*1.2)<1e-9,'insurance is for worked hours only');assert.ok(Math.abs(r.profitPerHour-(40-3.5*1.2)/3.5)<1e-9,'£/hr uses worked hours');
assert.equal(calc.calcShift({...lunch,breakAdjustMins:-10}).hours,calc.workedHours({...lunch,breakAdjustMins:-10}));assert.ok(Math.abs(calc.workedHours({...lunch,breakAdjustMins:-10})-(4-20/60))<1e-9,'a correction can shorten the break');
assert.equal(calc.breakMinutes({...lunch,breakAdjustMins:-100}),0,'never negative');assert.ok(calc.workedHours({...shift,breakAdjustMins:9999})===0,'never negative hours');
// An open break runs to "now"; breaks outside the shift are ignored; several breaks add up.
assert.equal(calc.breakMinutes({start:iso(10),breaks:[{start:iso(11),end:null}]},iso(11,20)),20);
assert.equal(calc.breakMinutes({...shift,breaks:[{start:iso(8),end:iso(9)},{start:iso(9,30),end:iso(10,15)},{start:iso(13,50),end:iso(15)}]}),25,'clipped to the shift: 15 min + 10 min');
assert.equal(calc.breakMinutes({...shift,breaks:[{start:iso(11),end:iso(12)},{start:iso(13),end:iso(13,30)}]}),90);
assert.equal(calc.breakMinutes({...shift,breaks:[{start:'bad',end:iso(12)},null]}),0,'bad records are ignored');
// Live insurance in the timeline stops during a break.
const live={id:'a',start:iso(10),breaks:[{start:iso(11),end:iso(11,30)}]};const now=+new Date(iso(12));
const tl=calc.profitTimeline([],[],live,S,now);assert.ok(Math.abs(tl.at(-1).insurance-1.5*1.2)<1e-9,'1.5 worked hours of the 2 elapsed: '+tl.at(-1).insurance);
// Time spent outside timed deliveries excludes breaks.
const rev=calc.calcShiftReview({...shift,breaks:[{start:iso(12),end:iso(13)}]},[]);assert.equal(rev.count,0);
// ---- The screen
(async()=>{const browser=await chromium.launch();try{
 const context=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block',timezoneId:'Europe/London'});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.clock.install({time:new Date('2026-11-27T10:00:00Z')});
 await page.goto(base+'#home');await page.evaluate(()=>localStorage.clear());await page.reload();
 await page.click('#start');await page.locator('#break').waitFor();assert.equal((await page.textContent('#break')).trim(),'On a break');assert.equal(await page.locator('.active-shift').getAttribute('data-break'),'false');
 await page.clock.fastForward('01:00:00');await page.reload();assert.match(await page.textContent('#clock'),/1h 00m/,'worked time after an hour');
 // Start a break: the page says so, the clock counts the break, Resume appears.
 await page.click('#break');assert.equal(await page.locator('.active-shift').getAttribute('data-break'),'true');assert.match(await page.textContent('.active-heading b'),/On a break/);assert.equal((await page.textContent('#break')).trim(),'Resume shift');assert.match(await page.textContent('.active-heading small'),/isn’t counted/);
 await page.clock.fastForward('00:30:00');await page.reload();assert.match(await page.textContent('#clock'),/30m/,'break clock after reload: the break survives a reload');assert.equal(await page.locator('#break').textContent().then(t=>t.trim()),'Resume shift');
 // Resume: worked time carries on from where it was, with the break noted.
 await page.click('#break');assert.equal(await page.locator('.active-shift').getAttribute('data-break'),'false');assert.match(await page.textContent('#clock'),/1h 00m/,'the 30 minute break was not counted');assert.match(await page.textContent('.active-heading small'),/breaks 30m/);
 await page.clock.fastForward('01:00:00');await page.reload();assert.match(await page.textContent('#clock'),/2h 00m/);
 const active=await page.evaluate(()=>store.active);assert.equal(active.breaks.length,1);assert.ok(active.breaks[0].end);
 // End shift: the breaks field is filled in and hours/profit exclude it.
 await page.click('#end');await page.locator('[name=breakMins]').waitFor();assert.equal(await page.inputValue('[name=breakMins]'),'30');
 await page.fill('[name=earnings]','30');await page.fill('[name=miles]','10');await page.locator('#preview').waitFor();assert.match(await page.textContent('#preview'),/2h 00m/,'2.5 hours elapsed, 30 minutes on break');
 await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));
 let saved=await page.evaluate(()=>JSON.parse(localStorage['sp.shifts'])[0]);assert.equal(saved.breaks.length,1);assert.ok(Math.abs(calc.workedHours(saved)-2)<0.01);assert.match(await page.textContent('main'),/Breaks \(not counted\)/);
 // Ending the shift while still on a break: the break runs to the finish time.
 await page.goto(base+'#home');await page.click('#start');await page.click('#break');await page.clock.fastForward('00:20:00');await page.click('#end');await page.locator('[name=breakMins]').waitFor();assert.equal(await page.inputValue('[name=breakMins]'),'20');
 await page.fill('[name=earnings]','5');await page.fill('[name=miles]','1');await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));
 saved=await page.evaluate(()=>JSON.parse(localStorage['sp.shifts'])[0]);assert.equal(saved.breaks.length,1);assert.equal(saved.breaks[0].end,saved.end,'the open break was closed at the finish time');assert.ok(calc.workedHours(saved)<0.01,'the whole 20 minutes was break');
 // Editing a saved shift: the breaks field can correct the time (kept as an adjustment on the recorded periods).
 const id=saved.id;await page.goto(base+'#edit/'+id).catch(()=>{});await page.waitForFunction(()=>location.hash.startsWith('#edit')||location.hash.startsWith('#shift')).catch(()=>{});
 const editId=await page.evaluate(()=>JSON.parse(localStorage['sp.shifts']).find(s=>s.breaks?.length).id);await page.goto(base+'#edit/'+editId);await page.locator('[name=breakMins]').waitFor();assert.equal(await page.inputValue('[name=breakMins]'),'20');
 await page.fill('[name=breakMins]','5');await page.click('#f button[type=submit]');await page.waitForFunction(()=>location.hash.startsWith('#shift/'));
 saved=await page.evaluate(id=>JSON.parse(localStorage['sp.shifts']).find(s=>s.id===id),editId);assert.equal(Math.round(calc.breakMinutes(saved)),5,'typed break minutes win');assert.equal(saved.breaks.length,1,'the recorded period is kept');
 // Backups carry breaks.
 await page.goto(base+'#settings');const download=page.waitForEvent('download');await page.click('#backup');const backup=JSON.parse(require('node:fs').readFileSync(await(await download).path(),'utf8'));assert.ok(backup.shifts.some(s=>s.breaks?.length));
 assert.deepEqual(errors,[]);await context.close();

 // ---- GPS: lunch at a restaurant you also deliver from must not look like a pickup.
 const PICK="McDonald's® - Openshaw, Lime Square, Manchester M11 1DA";
 const summary=`18:28\nFriday 27 November\n£4.66\nTotal Earnings\nDelivery Runs\n#5732 11111 Delivered\nMcDonald's® - Openshaw Manchester\n£4.66 >`;
 for(const withBreak of [false,true]){
  const ctx=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});
  await ctx.route('https://api.postcodes.io/**',route=>{const body=route.request().postDataJSON?.()||{};const at={'M11 1DA':[53.5,-2.2],'M18 8QB':[53.51,-2.21]};return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,result:(body.postcodes||[]).map(q=>({query:q,result:at[q]?{latitude:at[q][0],longitude:at[q][1]}:null}))})});});
  const p=await ctx.newPage();p.on('dialog',d=>d.accept());await p.clock.install({time:new Date('2026-11-27T18:40:00Z')});await p.goto(base);const start=Date.UTC(2026,10,27,18,40)-3*3600000;
  await p.evaluate(({start,PICK,withBreak})=>{const at=m=>new Date(start+m*60000).toISOString();localStorage.clear();
   localStorage['sp.offers']=JSON.stringify([{id:'o1',at:at(10),shiftId:'live',fee:4.64,miles:1.9,pickup:PICK,dropoffs:['16 Cheddar Street, M18 8QB'],base:20,shown:26}]);
   localStorage['sp.active']=JSON.stringify({id:'live',start:at(0),...(withBreak?{breaks:[{start:at(15),end:at(45)}]}:{})});localStorage['sp.settings']=JSON.stringify({fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1.16,handoverMins:3});
   // The only thing the trace shows: 20 minutes parked at the restaurant's postcode (a lunch), nothing else.
   const pts=[];for(let i=0;i<=120;i++)pts.push({at:new Date(at(20)).getTime()+i*10000,lat:53.5+(i%2)*0.000005,lng:-2.2,accuracy:12,speed:0.2});
   for(let i=0;i<60;i++)pts.push({at:new Date(at(60)).getTime()+i*10000,lat:53.49+i*0.0001,lng:-2.19,accuracy:10,speed:8});
   window.NativeTracking={isNative:true,points:async()=>pts,endShift(){},offer(){},sync(){}};},{start,PICK,withBreak});
  await p.goto(base+'#home');await p.goto(base+'#end');await p.locator('#summary-import').waitFor();
  await p.evaluate(({summary})=>{OfferOCR.recognize=async()=>({text:summary,confidence:90});},{summary});
  await p.setInputFiles('#summary-files',[{name:'a.png',mimeType:'image/png',buffer:Buffer.from('x')}]);await p.waitForFunction(()=>document.querySelector('#summary-import').dataset.state==='done');
  await p.fill('[name=miles]','5');await p.click('#f button[type=submit]');await p.waitForFunction(()=>location.hash.startsWith('#shift/'));
  const jobs=await p.evaluate(()=>JSON.parse(localStorage['sp.deliveries']));assert.equal(jobs.length,1);
  if(withBreak)assert.equal(jobs[0].collectionStop,undefined,'a stop during a break is not a pickup');
  else assert.ok(jobs[0].collectionStop?.eligible,'the same stop outside a break is a pickup (control)');
  await ctx.close();}
 console.log('Breaks passed: hours/insurance/£/hr exclude breaks, break and resume, survives reload, end while on a break, editing, backup, and lunch stops are not pickups.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
