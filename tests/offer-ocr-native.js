require('./dialog-compat');
// The Android app reads screenshots with the phone's own recognizer; the bundled web engine is the fallback.
const assert=require('node:assert/strict');const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch();try{
 const page=await (await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})).newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:8765/#order');
 const run=(mode)=>page.evaluate(async mode=>{
  const c=document.createElement('canvas');c.width=1084;c.height=1200;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,1084,1200);x.fillStyle='#000';x.font='bold 110px sans-serif';x.fillText('£4.64',100,200);x.font='60px sans-serif';x.fillText('1.9 mi • 2 stops',100,400);
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));const file=new File([blob],'o.png',{type:'image/png'});
  const calls=[];window.NativeTracking={recognizeText:async image=>{calls.push(image.length);if(mode==='fail')throw new Error('boom');if(mode==='empty')return {text:'  '};return {text:'£4.64\nIncludes bonus\n1.9 mi • 2 stops\n1 pickup: Example Burgers\nLime Square, M11 1DA\nArrive at 6:27 PM\n1 delivery: X\n16 Cheddar Street, M18 8QB\nArrive at 6:41 PM\n'};}};
  const t=performance.now();const d=await OfferOCR.read(file,{});return {d,calls,secs:(performance.now()-t)/1000,jpeg:true};},mode);
 let r=await run('ok');assert.equal(r.d.fee,4.64);assert.equal(r.d.miles,1.9);assert.deepEqual(r.d.arrivals,[18*60+27,18*60+41]);assert.equal(r.calls.length,1);assert.ok(r.calls[0]>1000,'a JPEG was sent');assert.ok(r.secs<2,'native path is quick: '+r.secs);
 await page.reload();r=await run('fail');assert.equal(r.d.fee,4.64,'falls back to the web engine when the phone reader fails');assert.equal(r.calls.length,1);
 await page.reload();r=await run('empty');assert.equal(r.d.fee,4.64,'falls back when no text is found');
 assert.deepEqual(errors,[]);
 console.log('Native OCR passed: phone reader used first, web engine fallback on error or empty result.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
