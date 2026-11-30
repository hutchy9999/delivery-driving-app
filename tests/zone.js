require('./dialog-compat');
const assert=require('node:assert/strict');const {chromium,devices}=require('playwright');
const base='http://localhost:8765/';
const S={fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1,goodPerHour:15,okPerHour:12,handoverMins:3,townMph:15};
(async()=>{const browser=await chromium.launch();try{
 for(const colorScheme of ['light','dark']){
  const context=await browser.newContext({...devices['Pixel 7'],colorScheme,serviceWorkers:'block'});const page=await context.newPage(),errors=[],lookups=[];page.on('pageerror',e=>errors.push(e.message));
  // Any request to Postcodes.io from this screen would be a privacy leak: the drop-off position is looked up offline.
  await context.route('https://api.postcodes.io/**',route=>{lookups.push(route.request().url());return route.abort();});
  await page.goto(base+'#home');await page.evaluate(S=>{localStorage.clear();localStorage['sp.settings']=JSON.stringify(S);},S);
  // ---- The zone on the map
  await page.goto(base+'#areas');await page.reload();await page.waitForSelector('#earnings-map');
  await page.waitForSelector('.area-zone-line');
  const line=await page.locator('.area-zone-line').first().evaluate(el=>({stroke:getComputedStyle(el).stroke,width:getComputedStyle(el).strokeWidth,fill:el.getAttribute('fill')}));
  assert.equal(line.stroke,'rgb(255, 255, 255)','white line');assert.equal(line.width,'5px','thick');assert.equal(line.fill,'none','outline only');
  assert.equal(await page.locator('.area-zone-edge').count(),1,'dark edge so it shows on the light map');
  assert.match(await page.textContent('.area-legend'),/Your zone/);
  // It frames the zone when there is no data, and stays on the same ground when the map is zoomed.
  const box=async()=>page.locator('.area-zone-line').first().evaluate(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,l:r.left,t:r.top};});
  const map=await page.locator('#earnings-map').boundingBox();const b1=await box();assert.ok(b1.w>map.width*0.5,'zone fills a good part of the map: '+b1.w+' of '+map.width);
  await page.click('#area-zoom-in');await page.waitForTimeout(400);const b2=await box();assert.ok(b2.w>b1.w*1.4,'zoom in makes the outline bigger with the map: '+b1.w+' -> '+b2.w);
  await page.click('#area-zoom-out');await page.waitForTimeout(400);const b3=await box();assert.ok(Math.abs(b3.w-b1.w)<3,'zoom back restores the same size');
  await page.screenshot({path:`../build/preview/zone-map-${colorScheme}.png`,clip:{x:0,y:80,width:412,height:560}});
  // ---- The offer note: ends outside / inside / unknown postcode / no drop-off
  const offer=(dropoffs)=>page.evaluate(({dropoffs})=>{localStorage['sp.order']=JSON.stringify({step:'offer',fee:'5.55',miles:'1.8',offerDetails:{pickup:'Shop, M11 1DA',dropoffs}});},{dropoffs});
  await offer(['Someone, 1 Road, SK1 3AB']);await page.goto(base+'#order');await page.reload();
  await page.waitForSelector('#zone-note:not([hidden])',{timeout:5000});
  assert.match(await page.textContent('#zone-note'),/^Ends \d\.\d mi outside your zone · ~\d+ min back$/);
  await offer(['Someone, 16 Cheddar Street, M18 8QB']);await page.reload();await page.waitForSelector('#order-result .offer-rate');await page.waitForTimeout(600);assert.equal(await page.locator('#zone-note').isHidden(),true,'inside the zone: no note');
  await offer(['Someone, ZZ9 9ZZ']);await page.reload();await page.waitForSelector('#order-result .offer-rate');await page.waitForTimeout(600);assert.equal(await page.locator('#zone-note').isHidden(),true,'unknown postcode: no note');
  await offer([]);await page.reload();await page.waitForSelector('#order-result .offer-rate');assert.equal(await page.locator('#zone-note').isHidden(),true,'no drop-off: no note');
  // Several drop-offs: the LAST one decides.
  await offer(['A, 16 Cheddar Street, M18 8QB','B, 1 Road, SK1 3AB']);await page.reload();await page.waitForFunction(()=>!document.querySelector('#zone-note')?.hidden,null,{timeout:5000});
  await page.screenshot({path:`../build/preview/zone-offer-${colorScheme}.png`,clip:{x:0,y:90,width:412,height:700},fullPage:true}).catch(()=>{});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no sideways overflow');
  assert.deepEqual(lookups,[],'no Postcodes.io request is made for drop-offs');assert.deepEqual(errors,[]);await context.close();}
 console.log('Zone passed: white outline on the map (dark edge, legend, stays with the map on zoom), and the offer note for outside, inside, unknown, no drop-off and multi-drop.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
