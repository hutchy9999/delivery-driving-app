require('./dialog-compat');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const base='http://localhost:8765/';
async function verifyTargetRecovery(){
 const vm=require('node:vm'),source=fs.readFileSync(path.join(__dirname,'../native-tracking.js'),'utf8');
 const records={active:{id:'recovery-shift'},order:{id:'recovery-job',shiftId:'recovery-shift',acceptedAt:new Date().toISOString()},deliveries:[],places:[]};
 let job={},writes=0;
 const plugin={state:async()=>({shiftId:records.active.id,running:true,jobId:job.id||'',hasPickupTarget:Number.isFinite(job.lat)&&job.expiresAt>Date.now()}),
   setJob:async args=>{job={...args.job};writes++;},events:async()=>({events:[]})};
 function reopen(){const box={Capacitor:{Plugins:{ShiftTracker:plugin}},store:records,load:()=>true,getPlace:()=>null,EarningsAreas:{point:()=>null},document:{hidden:false,addEventListener(){}},location:{hash:'#order'},setInterval(){},setTimeout(fn,ms){return globalThis.setTimeout(fn,ms);},clearTimeout(id){globalThis.clearTimeout(id);},Date};box.window=box;vm.runInNewContext(source,box);return box.NativeTracking;}
 let adapter=reopen();adapter.offer(records.order.id,null,{lat:53.48,lng:-2.25});await adapter.sync();
 const original={...job};assert.equal(writes,1);assert.equal(job.lat,53.48);
 adapter=reopen();await adapter.sync();assert.equal(writes,1,'reopening must not overwrite the native pickup target');assert.deepEqual(job,original,'recovery must preserve the original expiry');
 job.expiresAt=Date.now()-1;adapter=reopen();await adapter.sync();assert.equal(Number.isFinite(job.lat),false,'expired targets must not be recovered');
 job={...original};records.order={...records.order,id:'different-job'};adapter=reopen();await adapter.sync();assert.equal(job.id,'different-job');assert.equal(Number.isFinite(job.lat),false,'a new job must not inherit the previous pickup');
 console.log('Pickup-target recovery passed: reopen preserves the matching native target without extending expiry; expired and different-job targets are not reused.');
}
(async()=>{await verifyTargetRecovery();const browser=await chromium.launch();try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).hostname==='localhost'?r.continue():r.abort());
 const postcodeRequests=[];await context.route('https://api.postcodes.io/**',route=>{postcodeRequests.push(route.request().url());return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,result:{latitude:53.51,longitude:-2.31}})});});
 await context.route(base,async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('<script src="app.js"></script>','<script src="native-tracking.js"></script><script src="app.js"></script>')});});
 await context.addInitScript(()=>{
   if(localStorage.getItem('sp.workflowMode')===null)localStorage.setItem('sp.workflowMode',JSON.stringify('simple'));localStorage.setItem('sp.autoModeSwitched','1'); // this test covers the live Confirm / Finish flow
   window.nativeCalls=[];window.nativeState={};window.nativeEvents=[];window.fileSaved=true;
   window.Capacitor={isNativePlatform:()=>true,Plugins:{ShiftTracker:{
     state:async()=>({...nativeState}),start:async args=>{if(window.locationPermission==='denied')throw new Error('Location permission is required');nativeCalls.push(['start',args]);nativeState={...nativeState,shiftId:args.shiftId,running:true,paused:false};},
     stop:async()=>{nativeCalls.push(['stop']);nativeState={};},setJob:async args=>{nativeCalls.push(['job',args]);},
     events:async()=>({events:nativeEvents}),acknowledge:async({ids})=>{nativeCalls.push(['ack',ids]);nativeEvents=nativeEvents.filter(e=>!ids.includes(e.id));},
     requestPermissions:async args=>{nativeCalls.push(['permissions',args.permissions]);return {location:window.locationPermission||'granted',notifications:'granted'};},
     restoreTracking:async args=>{nativeCalls.push(['restore',args]);nativeState={};},exportFile:async args=>{nativeCalls.push(['file',args]);return {saved:fileSaved};},openAppSettings:async()=>{}
   }}};
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 // Shift GPS is always on: no switch in Settings, only a status and a permission check.
 await page.goto(base+'#settings');await page.locator('#native-resume').waitFor();assert.equal(await page.locator('#native-enable').count(),0,'no switch to turn shift GPS off');assert.match(await page.textContent('#native-settings'),/Always on during a shift/);
 assert.equal(await page.evaluate(()=>nativeCalls.some(c=>c[0]==='start')),false,'nothing starts without a shift');
 // The first shift explains what the GPS is for, asks Android, and tells you if permission was refused.
 await page.evaluate(()=>{window.locationPermission='denied';});
 await page.goto(base+'#home');await page.fill('#odo','100');await page.click('#start');
 await page.getByText('Allow precise location',{exact:false}).first().waitFor();assert.deepEqual(await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='permissions')[0]?.[1]),['location'],'Android permission is asked for at the first shift');
 assert.equal(await page.evaluate(()=>nativeCalls.some(c=>c[0]==='start')),false,'refused: GPS does not start, the shift carries on');
 await page.evaluate(()=>{window.locationPermission='granted';});
 await page.goto(base+'#settings');await page.locator('#native-resume').waitFor();await page.click('#native-resume');
 await page.waitForFunction(()=>nativeCalls.some(c=>c[0]==='start'));assert.doesNotMatch(await page.textContent('#native-settings'),/Allow precise location/,'granted: no warning');
 await page.goto(base+'#home');
 const activeId=await page.evaluate(()=>store.active.id);
 await page.evaluate(async()=>{nativeState.paused=true;nativeState.running=false;});let starts=await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='start').length);await page.evaluate(()=>NativeTracking.sync());assert.equal(await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='start').length),starts,'notification pause respected');
 await page.goto(base+'#settings');await page.locator('#native-resume').waitFor();await page.click('#native-resume');await page.waitForFunction(()=>nativeState.running===true);
 await page.evaluate(()=>{fileSaved=false;});await page.click('#backup');assert.equal(await page.evaluate(()=>store.lastBackup),null,'cancelled native picker does not claim backup saved');
 await page.evaluate(()=>{fileSaved=true;});await page.click('#backup');await page.waitForFunction(()=>store.lastBackup);assert.equal(await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='file').at(-1)[1].includeTracking),true);
 await page.click('#diagnostics-export');await page.waitForFunction(()=>nativeCalls.filter(c=>c[0]==='file').at(-1)[1].includeDiagnostics===true);assert.equal(await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='file').at(-1)[1].includeTracking),false,'shared log excludes raw GPS backup');
 // Legacy web backup restores with native tracking deliberately disabled.
 const backup=await page.evaluate(()=>JSON.parse(nativeCalls.filter(c=>c[0]==='file'&&c[1].includeTracking).at(-1)[1].text));
 await page.setInputFiles('#file',{name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Backup restored');
 assert.deepEqual(await page.evaluate(()=>nativeCalls.filter(c=>c[0]==='restore').at(-1)[1].data),{});
 await page.evaluate(()=>{nativeState={shiftId:'old-shift',paused:true};});await page.evaluate(()=>NativeTracking.sync());assert.equal(await page.evaluate(()=>nativeState.shiftId),activeId,'new shift can start after an older paused shift');
 await page.goto(base+'#home');await page.click('#end');await page.fill('[name=earnings]','9');await page.fill('[name=endOdo]','105');await page.click('#f button[type=submit]');await page.waitForFunction(()=>store.active===null);await page.waitForFunction(()=>!nativeState.shiftId);
 // A native call that never answers is reported instead of leaving the card frozen.
 {const hang=await browser.newContext({viewport:{width:390,height:844},isMobile:true,serviceWorkers:'block'});await hang.route('**/*',r=>new URL(r.request().url()).hostname==='localhost'?r.continue():r.abort());
  await hang.route(base,async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('<script src="app.js"></script>','<script src="native-tracking.js"></script><script src="app.js"></script>')});});
  await hang.addInitScript(()=>{window.Capacitor={isNativePlatform:()=>true,Plugins:{ShiftTracker:{state:()=>new Promise(()=>{}),events:async()=>({events:[]})}}};});
  const q=await hang.newPage();await q.clock.install();await q.goto(base+'#settings');await q.clock.fastForward(9000);await q.getByText('not responding',{exact:false}).waitFor();await hang.close();}
 // No targets or additional UI added to normal web app.
 assert.deepEqual(errors,[]);console.log('Native adapter passed: always-on GPS with a permission check, shift start/end, notification pause/resume, backup save/cancel with tracking, shared log without raw GPS, restore, and a hung native call reported.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
