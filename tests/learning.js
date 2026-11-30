require('./dialog-compat');
const assert=require('node:assert/strict');const {chromium,devices}=require('playwright');const fs=require('fs');
const AXE=fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8');
const base='http://localhost:8765/';
const S={fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1,goodPerHour:15,okPerHour:12,handoverMins:3};
(async()=>{const browser=await chromium.launch();try{
 for(const colorScheme of ['light','dark']){
  const context=await browser.newContext({...devices['Pixel 7'],colorScheme,serviceWorkers:'block'});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'#home');await page.evaluate(()=>localStorage.clear());await page.reload();
  // ---- Reachable from Settings, and back again
  await page.goto(base+'#settings');await page.click('#learning-link');await page.waitForFunction(()=>location.hash==='#learning');
  assert.equal(await page.textContent('#title'),'How it’s learning');assert.equal(await page.locator('#gear.active').count(),1,'Settings stays highlighted');
  assert.match(await page.textContent('.lrn-hero'),/Finish a shift and upload your Just Eat summary/,'empty graph message');
  assert.equal(await page.locator('.lrn-num').allTextContents().then(a=>a.join(',')),'0,0,0,0');assert.equal(await page.locator('.lrn-pending, .lrn-impact').count(),0);
  assert.equal(await page.locator('.lrn-step.locked').count(),3,'nothing unlocked yet');
  await page.click('#nav-back');await page.waitForFunction(()=>location.hash==='#settings');
  // ---- With data
  await page.evaluate(S=>{const now=Date.now(),iso=ms=>new Date(ms).toISOString(),H=3600000,D=86400000;
   const shifts=Array.from({length:8},(_,i)=>({id:'s'+i,start:iso(now-(20-i*2)*D-4*H),end:iso(now-(20-i*2)*D),miles:20,earnings:40+i*5,settings:S}));
   localStorage['sp.settings']=JSON.stringify(S);localStorage['sp.shifts']=JSON.stringify(shifts);
   const jobs=Array.from({length:8},(_,i)=>{const end=now-(10-i)*D-3*H;return {id:'j'+i,shiftId:'s'+(5+(i%3)),fee:'7',miles:'2',acceptedAt:iso(end-1200000),completedAt:iso(end),source:'summary',timeSource:'gps',platformId:'just-eat',placeId:'p1',etaPrediction:{base:15,shown:15,at:iso(end-1500000)},settings:S};});
   localStorage['sp.deliveries']=JSON.stringify(jobs);
   localStorage['sp.places']=JSON.stringify([{id:'p1',name:'Burger place',loc:{lat:53.477,lng:-2.278},waits:[1,2,3].map(i=>({mins:6,at:iso(now-i*D),platformId:'just-eat'}))}]);
   localStorage['sp.offers']=JSON.stringify(Array.from({length:8},(_,i)=>({id:'o'+i,at:iso(now-12*D),shiftId:'s5',fee:i<4?7:3,miles:2,shown:20,base:20})).concat([{id:'live1',at:iso(now-3600000),shiftId:'live',fee:5,miles:1,shown:15,base:15}]));
   localStorage['sp.active']=JSON.stringify({id:'live',start:iso(now-2*H)});},S);
  await page.goto(base+'#learning');await page.reload();
  const text=await page.textContent('main,#view');
  assert.match(await page.textContent('.lrn-big'),/£\d+\.\d\d/);assert.match(await page.textContent('.lrn-delta'),/▲ Up £\d+\.\d\d\/hr since your first 5 shifts/);
  assert.equal(await page.locator('.lrn-hero .lrn-line').count(),1,'graph drawn');assert.equal(await page.locator('.lrn-hero .lrn-chart').getAttribute('role'),'img');
  assert.match(await page.textContent('.lrn-pending'),/1 offer checked\. Upload your Just Eat summary/);
  assert.match(await page.textContent('.lrn-impact'),/\+£\d+\.\d\d\/hr from choosing offers/);
  assert.deepEqual(await page.locator('.lrn-num').allTextContents(),['8','8','1','1']);
  assert.match(await page.textContent('.lrn-steps'),/Corrects Just Eat’s timing[\s\S]*Adds .* min to their estimates/,'learned from 8 GPS-checked jobs');
  assert.equal(await page.locator('.lrn-step.done').count(),3,'timing, waits and areas are all done');
  assert.equal(await page.locator('#lrn-pickup').count(),0,'no pickup card without timed pickups');
  await page.evaluate(()=>{const jobs=JSON.parse(localStorage['sp.deliveries']);const waits=[9,8,8,7,6,5,4,4];jobs.forEach((j,i)=>{j.collectionStop={source:'gps-trace',eligible:true,minutes:waits[i]};});for(let i=0;i<10;i++)jobs.push({...jobs[0],id:'x'+i,completedAt:new Date(Date.now()-(20-i)*3600000).toISOString(),acceptedAt:new Date(Date.now()-(20-i)*3600000-1200000).toISOString(),collectionStop:{source:'gps-trace',eligible:true,minutes:i<5?3:2}});localStorage['sp.deliveries']=JSON.stringify(jobs);});
  await page.reload();assert.match(await page.textContent('#lrn-pickup'),/Time waiting at pickups[\s\S]*min per job[\s\S]*▼ Down [\d.]+ min since your first 10 jobs/);assert.equal(await page.locator('#lrn-pickup .lrn-chart').count(),1,'pickup graph');
  const xl=await page.locator('#lrn-pickup .lrn-xaxis span').allTextContents();assert.ok(xl.length>=2&&xl.length<=5,'a few shift dates on the X axis: '+xl);assert.ok(xl.every(t=>/^\d{1,2} [A-Z][a-z]{2}$/.test(t)),'dates: '+xl);
  assert.ok(await page.locator('#lrn-pickup .lrn-pt').count()>=2,'one point per shift');assert.equal(await page.locator('.lrn-hero .lrn-xaxis span').count()>=2,true);assert.match(await page.textContent('#lrn-pickup'),/Each point is one shift: the average wait across all its jobs/);
  // ---- Layout and accessibility
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no sideways overflow');
  await page.addScriptTag({content:AXE});
  const violations=await page.evaluate(async()=>(await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag22aa','best-practice']})).violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target).join(',')}`));assert.deepEqual(violations,[],colorScheme+': accessibility');
  // ---- Other screens are unaffected, and the data updates when a job is added
  const before=await page.locator('.lrn-num').first().textContent();
  await page.evaluate(()=>{const jobs=JSON.parse(localStorage['sp.deliveries']);jobs.push({...jobs[0],id:'new',completedAt:new Date().toISOString(),acceptedAt:new Date(Date.now()-1200000).toISOString()});localStorage['sp.deliveries']=JSON.stringify(jobs);});
  await page.reload();assert.equal(+(await page.locator('.lrn-num').first().textContent()),+before+1,'updates with new jobs');
  assert.match(await page.locator('.lrn-up').first().textContent(),/\+\d+ this week/);
  fs.mkdirSync('../build/preview',{recursive:true});await page.screenshot({path:`../build/preview/real-learning-${colorScheme}.png`,fullPage:true});
  await page.goto(base+'#areas');await page.waitForSelector('#earnings-map');await page.goto(base+'#settings');assert.equal(await page.locator('#learning-link').count(),1);
  assert.deepEqual(errors,[]);await context.close();}
 console.log('Learning page passed: reachable from Settings, empty state, graph, waiting-summary note, choosing-offers gain, growing counts, steps, light/dark accessibility and no overflow.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
