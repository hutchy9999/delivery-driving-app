require('./dialog-compat');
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
 // The same engine reads a Just Eat shift summary (dark theme, right-aligned amounts, bracketed repeats) well enough to total correctly.
 const summary=await page.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=1084;c.height=2000;const x=c.getContext('2d');x.fillStyle='#2a3340';x.fillRect(0,0,c.width,c.height);x.fillStyle='#fff';x.textBaseline='top';
  const left=(t,y,size=46,bold=false)=>{x.font=(bold?'bold ':'')+size+'px sans-serif';x.textAlign='left';x.fillText(t,40,y);};
  const right=(t,y,size=46,bold=true)=>{x.font=(bold?'bold ':'')+size+'px sans-serif';x.textAlign='right';x.fillText(t,1044,y);};
  x.textAlign='center';x.font='bold 40px sans-serif';x.fillText('Friday 27 November',542,60);x.font='bold 90px sans-serif';x.fillText('£17.52',542,180);x.font='44px sans-serif';x.fillText('Total Earnings',542,300);
  left('Transit Pay',420);right('£13.65',420);left('Bonus',500);right('£2.87',500);left('Tips',580);right('£1.00',580);left('Delivery Runs',700,50,true);
  let y=820;for(const [id,name,amount] of [['#5732 11111','£4.66'],['#5732 22222','£5.94'],['#5731 33333','£6.92']].map(([id,a])=>[id,"McDonald's® - Openshaw Manchester",a])){left(id+'  Delivered',y);left(name,y+60);right(amount+' >',y+30);left("(McDonald's® - Openshaw Manchester)",y+120,40);y+=300;}
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));const {text,confidence}=await OfferOCR.recognize(new File([blob],'summary.png',{type:'image/png'}),{});
  return {text,confidence};});
 const sm=await page.evaluate(text=>{const merged=SummaryModel.merge([SummaryModel.parse(text)]);return {total:merged.total,sum:merged.sum,missing:merged.missing,runs:merged.runs.map(r=>({amount:r.amount,name:r.restaurant,orders:r.orders}))};},summary.text);
 assert.equal(sm.total,1752,'total read: '+JSON.stringify(summary.text));assert.deepEqual(sm.runs.map(r=>r.amount),[466,594,692]);assert.equal(sm.missing,0);assert.ok(sm.runs.every(r=>/McDonald/.test(r.name)));
 assert.deepEqual(external,[],'OCR engine and language data load from this site, not a CDN');
 assert.deepEqual(errors,[]);console.log('Offer OCR engine passed: bundled engine read a dark-theme Just Eat-style offer in '+result.secs.toFixed(1)+'s with no external downloads.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
