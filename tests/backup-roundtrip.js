require('./dialog-compat');
// Everything the app learns from must survive Backup → wipe → Restore: shifts (with breaks), jobs (with GPS evidence, summary ids and
// predictions), the offers log, places with waits, settings, platforms and the workflow choice.
const assert=require('node:assert/strict');const fs=require('node:fs');const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
(async()=>{const browser=await chromium.launch();try{
 const context=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block',acceptDownloads:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base+'#home');
 const seeded=await page.evaluate(()=>{localStorage.clear();const now=Date.now(),iso=ms=>new Date(ms).toISOString(),H=3600000,D=86400000;
  const S={fuelPrice:1.45,mpg:44,maintPence:6,insurancePerHour:1.2,goodPerHour:15,okPerHour:12,townMph:14,stopMins:7,handoverMins:4};
  const shifts=Array.from({length:3},(_,i)=>({id:'s'+i,start:iso(now-(9-i*3)*D-4*H),end:iso(now-(9-i*3)*D),miles:21+i,earnings:50+i,startOdo:1000+i*30,endOdo:1022+i*30,breaks:[{start:iso(now-(9-i*3)*D-3*H),end:iso(now-(9-i*3)*D-2.5*H)}],breakAdjustMins:-2,settings:S}));
  const deliveries=Array.from({length:4},(_,i)=>({id:'d'+i,workflowMode:'simple',source:'summary',shiftId:'s'+(i%3),platformId:'just-eat',platformName:'Just Eat',restaurantName:'Place '+i,fee:'5.5'+i,miles:'1.'+i,acceptedAt:iso(now-(8-i)*D-1800000),completedAt:iso(now-(8-i)*D),timeSource:i%2?'gps':'estimated',summaryIds:['5732 1111'+i],matchConfidence:'high',placeId:'p1',etaPrediction:{base:15,shown:17,at:iso(now-(8-i)*D-1500000),source:'screenshot'},collectionStop:{eventId:'trace-o'+i,source:'gps-trace',minutes:4+i,eligible:true,arrivedAt:iso(now-(8-i)*D-900000),departedAt:iso(now-(8-i)*D-600000)},offerDetails:{source:'summary',pickup:'Place, M11 1DA',dropoffs:['16 Road, M18 8QB']},settings:S}));
  const offers=Array.from({length:6},(_,i)=>({id:'o'+i,at:iso(now-(8-i)*D),shiftId:'s'+(i%3),fee:5+i/10,miles:2,pickup:'Place, M11 1DA',dropoffs:['16 Road, M18 8QB'],base:20,shown:23,source:'screenshot'}));
  const places=[{id:'p1',name:'Place 1',area:'Openshaw',note:'Back door',parkType:'street',parkLimit:'',ease:'easy',spot:{lat:53.4771,lng:-2.2781},loc:{lat:53.477,lng:-2.278},waits:[1,2,3].map(i=>({orderId:'d'+i,platformId:'just-eat',at:iso(now-i*D),mins:3+i,source:'gps-trace'}))}];
  localStorage['sp.settings']=JSON.stringify(S);localStorage['sp.shifts']=JSON.stringify(shifts);localStorage['sp.deliveries']=JSON.stringify(deliveries);localStorage['sp.offers']=JSON.stringify(offers);localStorage['sp.places']=JSON.stringify(places);
  localStorage['sp.workflowMode']='"auto"';localStorage['sp.captureDeliveryLocation']='false';
  return {settings:S,shifts,deliveries,offers,places};});
 await page.goto(base+'#settings');await page.reload();
 const download=page.waitForEvent('download');await page.click('#backup');const file=await(await download).path();
 const backup=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(backup.app,'shift-profit');for(const key of ['shifts','deliveries','offers','places','settings','platforms','workflowMode'])assert.ok(backup[key],key+' is in the backup');
 assert.equal(backup.shifts.length,3);assert.equal(backup.deliveries.length,4);assert.equal(backup.offers.length,6);assert.equal(backup.places[0].waits.length,3);
 assert.match(await page.textContent('main,#view'),/Last backup:\s*\S+/,'last backup date shown');
 // Wipe everything, then restore from the file.
 await page.evaluate(()=>localStorage.clear());await page.reload();await page.goto(base+'#settings');
 await page.setInputFiles('#file',file);await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sp.shifts')||'[]').length===3,null,{timeout:5000});
 const restored=await page.evaluate(()=>({settings:JSON.parse(localStorage['sp.settings']),shifts:JSON.parse(localStorage['sp.shifts']),deliveries:JSON.parse(localStorage['sp.deliveries']),offers:JSON.parse(localStorage['sp.offers']),places:JSON.parse(localStorage['sp.places']),workflow:JSON.parse(localStorage['sp.workflowMode']),capture:localStorage['sp.captureDeliveryLocation']}));
 const strip=l=>l.map(o=>JSON.parse(JSON.stringify(o)));
 for(const key of ['shifts','deliveries','offers'])assert.deepEqual(restored[key],strip(seeded[key]),key+' came back unchanged');
 assert.deepEqual(restored.places[0].waits,seeded.places[0].waits,'place waits came back');assert.equal(restored.places[0].spot.lat,53.4771);assert.equal(restored.places[0].note,'Back door');
 assert.equal(restored.settings.fuelPrice,1.45);assert.equal(restored.settings.townMph,14);assert.equal(restored.workflow,'auto');assert.equal(restored.capture,'false');
 assert.ok(restored.shifts[0].breaks.length===1&&restored.shifts[0].breakAdjustMins===-2,'breaks and corrections survive');
 // A bad file changes nothing.
 const bad='/tmp/not-a-backup.json';fs.writeFileSync(bad,'{"hello":1}');await page.setInputFiles('#file',bad);await page.waitForTimeout(400);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage['sp.shifts']).length),3,'a wrong file does not replace anything');
 assert.deepEqual(errors,[]);await context.close();
 console.log('Backup round trip passed: shifts with breaks, summary jobs with GPS evidence, offers log, places with waits, settings and workflow all survive backup, wipe and restore; a wrong file changes nothing.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
