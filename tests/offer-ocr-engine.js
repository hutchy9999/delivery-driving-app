// Runs the REAL bundled OCR engine (no mock) on a synthetic dark-theme offer drawn in the page.
// Checks it loads entirely from this site (no CDN) and finishes quickly. No real customer data is used.
const assert=require('node:assert/strict');const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch();try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});const page=await context.newPage();
 const external=[];page.on('request',r=>{if(!r.url().startsWith('http://localhost:8765/')&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))external.push(r.url());});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:8765/#order');
 const result=await page.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=1084;c.height=2412;const x=c.getContext('2d');x.fillStyle='#262626';x.fillRect(0,0,c.width,c.height);x.fillStyle='#fff';x.textBaseline='top';
  const text=(t,y,size=52,bold=false)=>{x.font=(bold?'bold ':'')+size+'px sans-serif';x.fillText(t,200,y);};
  text('£4.64',900,100,true);text('Includes bonus',1030,50);text('1.9 mi • 2 stops',1100,50);
  text('1 pickup: Example Burgers - Town',1450,52,true);text('Lime Square, Manchester M11 1DA',1520,52);text('Arrive at 6:27 PM',1600,52);
  text('1 delivery: Someone',1750,52,true);text('16 Cheddar Street, M18 8QB',1820,52);text('Arrive at 6:41 PM',1900,52);text('Accept offer',2250,64,true);
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));const file=new File([blob],'offer.png',{type:'image/png'});
  const t0=performance.now();const details=await OfferOCR.read(file,{});return {details,secs:(performance.now()-t0)/1000};});
 assert.equal(result.details.fee,4.64);assert.equal(result.details.miles,1.9);
 assert.match(result.details.pickup,/Example Burgers/);assert.match(result.details.pickup,/M11 1DA/);
 assert.deepEqual(result.details.arrivals,[18*60+27,18*60+41],'arrival times read exactly');assert.equal(result.details.dropoffs.length,1);assert.match(result.details.dropoffs[0],/M18 8QB/);
 assert.ok(result.secs<15,'reading took '+result.secs+'s');
 assert.deepEqual(external,[],'OCR engine and language data load from this site, not a CDN');
 assert.deepEqual(errors,[]);console.log('Offer OCR engine passed: bundled engine read a dark-theme Just Eat-style offer in '+result.secs.toFixed(1)+'s with no external downloads.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
