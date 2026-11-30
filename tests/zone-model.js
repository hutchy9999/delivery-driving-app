const assert=require('node:assert/strict');const Z=require('../zone-model');
const centre={lat:53.4808,lng:-2.2426};
// Inside the traced zone: Clayton, Openshaw, Failsworth, Droylsden. Outside: Salford, Stockport, far away.
for(const [name,p] of [['Clayton',{lat:53.4831,lng:-2.1805}],['Openshaw',{lat:53.4875,lng:-2.1900}],['Droylsden',{lat:53.4837,lng:-2.1457}]])assert.equal(Z.contains(p),true,name+' is in the zone');
for(const [name,p] of [['Stockport',{lat:53.41,lng:-2.16}],['Salford Quays',{lat:53.4700,lng:-2.2900}],['Liverpool',{lat:53.4084,lng:-2.9916}]])assert.equal(Z.contains(p),false,name+' is outside');
assert.equal(Z.milesOutside({lat:53.4831,lng:-2.1805}),0);
// Failsworth's centre sits on the traced edge (the outline is approximate): close enough that no note appears.
assert.equal(Z.note({lat:53.5136,lng:-2.1642}),null);
// Distance to the edge grows with distance, and is measured to the nearest edge (not the middle).
const near=Z.milesOutside({lat:53.43,lng:-2.15}),far=Z.milesOutside({lat:53.38,lng:-2.15});assert.ok(near>1&&near<4,'near '+near);assert.ok(far>near+3,'far '+far);
assert.ok(Math.abs(Z.milesOutside({lat:53.4601-0.0145,lng:-2.1354})-1)<0.15,'about one mile south of the southern corner');
// The note: nothing inside or right at the edge; miles, minutes and wording otherwise.
assert.equal(Z.note({lat:53.4831,lng:-2.1805}),null);assert.equal(Z.note({lat:53.4601-0.001,lng:-2.1354}),null,'within a quarter mile of the edge: nothing');
let n=Z.note({lat:53.4601-0.0435,lng:-2.1354},{mph:15});assert.match(n.text,/^Ends 3\.\d mi outside your zone · ~\d+ min back$/);assert.equal(n.mins,Math.round(n.miles*1.3/15*60));
assert.ok(Z.note({lat:53.4601-0.0435,lng:-2.1354},{mph:30}).mins<n.mins,'faster town speed: fewer minutes');
assert.ok(Z.note({lat:53.4601-0.0435,lng:-2.1354},{mph:0}).mins>0,'bad speed falls back to 15 mph');
// Offline postcode positions: sector centres for the area, districts as a fallback, nothing for places outside the table.
const close=(p,la,lo,km)=>Math.hypot((p.lat-la)*111.195,(p.lng-lo)*111.195*Math.cos(la*Math.PI/180))<km;
assert.ok(close(Z.centreOf('16 Cheddar Street, M18 8QB'),53.4656,-2.1689,0.5),'M18 8 sector');assert.ok(close(Z.centreOf('Flat 2, 1 High St, SK1 3AB'),53.4047,-2.155,0.5),'SK1 3 sector');
assert.ok(close(Z.centreOf('m11 1da'),53.4737,-2.1646,1),'lower case and a missing space are fine');assert.ok(Z.centreOf('M2 4EW')&&Z.centreOf('M432GH')!==undefined);
assert.ok(Z.centreOf('M18 9ZZ'),'an unknown sector falls back to its district');
for(const none of ['ZZ9 9ZZ','EH1 1AA','SW1A 1AA','no postcode here','',null,undefined,'M18'])assert.equal(Z.centreOf(none),null,String(none));
// Bad input never throws.
for(const bad of [null,undefined,{},{lat:'x',lng:1},{lat:200,lng:0},{lat:NaN,lng:NaN}])assert.equal(Z.note(bad),null);assert.equal(Z.milesOutside(centre,[]),null);
// The outline is a plausible closed shape.
assert.ok(Z.DEFAULT.length>=10&&Z.DEFAULT.every(([a,b])=>a>53.4&&a<53.6&&b>-2.4&&b<-2));
console.log('Zone model passed: inside/outside, distance to the nearest edge, drive-back minutes, quiet near the edge and bad input.');
