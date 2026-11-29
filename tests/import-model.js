const assert=require('node:assert/strict');const I=require('../import-model');const TM=require('../traffic-model');
const T0=Date.UTC(2026,10,27,17,0,0),min=m=>m*60000,iso=ms=>new Date(ms).toISOString();
const shift={id:'sh1',start:iso(T0),end:iso(T0+min(240))};
let n=0;const newId=()=>'id'+(++n);const platform={id:'just-eat',name:'Just Eat'};const settings={handoverMins:3};
const run=(ids,restaurant,pence,orders=1)=>({ids:Array.isArray(ids)?ids:[ids],status:'Delivered',restaurant,amount:pence,orders});
const offer=(id,atMin,fee,miles,pickup,extra={})=>({id,at:iso(T0+min(atMin)),fee,miles,pickup,dropoffs:['16 Cheddar Street, M18 8QB'],base:20,shown:26,...extra});
const McD="McDonald's® - Openshaw Manchester",McDPick="McDonald's® - Openshaw, Lime Square, Manchester M11 1DA";
const base={shift,platform,settings,newId,matchPlace:TM.matchPlace};
// Without GPS: pay from the summary, miles and addresses from the offer, estimated times; declined offers noted.
let r=I.plan({...base,runs:[run('5732 1',McD,466)],offers:[offer('o1',10,4.64,1.9,McDPick),offer('o2',50,3.2,3.4,'Other Cafe, 2 Road, M11 2AB')]});
assert.equal(r.records.length,1);let rec=r.records[0];assert.equal(rec.fee,'4.66','actual pay, not the offered fee');assert.equal(rec.miles,'1.9');assert.equal(rec.timeSource,'estimated');assert.equal(rec.completedAt,iso(T0+min(10+26)));assert.equal(rec.source,'summary');assert.deepEqual(rec.summaryIds,['5732 1']);assert.equal(rec.offerDetails.dropoffs.length,1);assert.equal(rec.restaurantName,"McDonald's® - Openshaw");assert.equal(rec.etaPrediction,undefined,'no learning from our own estimate');
assert.deepEqual(r.outcomes,{o1:'accepted',o2:'declined'});assert.deepEqual(r.counts,{runs:1,matched:1,unmatched:0,declined:1,uncertain:0,gps:0});
// A run with no offer screenshot: pay only, placed at shift end, no miles.
r=I.plan({...base,runs:[run('a',McD,500),run('b','Mystery Shop - Town',350)],offers:[offer('o1',10,5.0,2,McDPick)]});const lost=r.records.find(x=>x.summaryIds[0]==='b');assert.equal(lost.miles,'');assert.equal(lost.timeSource,'shift-end');assert.equal(lost.completedAt,shift.end);assert.equal(lost.restaurantName,'Mystery Shop - Town');assert.equal(r.counts.unmatched,1);
// With GPS: real finish time, prediction kept for learning, collection stop becomes a wait on a new auto-learned branch.
const ev={o1:{pickupVisit:true,dropVisit:true,pickupStop:{arrive:T0+min(18),depart:T0+min(24),minutes:6,samples:30,accuracy:12,lat:53.5,lng:-2.2},dropStop:{arrive:T0+min(36),depart:T0+min(38),minutes:2,samples:12,accuracy:10,lat:53.51,lng:-2.21}}};
r=I.plan({...base,runs:[run('5732 1',McD,466)],offers:[offer('o1',10,4.64,1.9,McDPick)],evidence:ev});rec=r.records[0];
assert.equal(rec.timeSource,'gps');assert.equal(rec.completedAt,iso(T0+min(38)));assert.equal(rec.etaPrediction.base,20);assert.equal(rec.collectionStop.minutes,6);assert.equal(rec.collectionStop.eligible,true);
assert.equal(r.newPlaces.length,1);assert.equal(r.newPlaces[0].postcode,'M11 1DA');assert.equal(r.newPlaces[0].autoLearned,true);assert.deepEqual(r.newPlaces[0].loc,{lat:53.5,lng:-2.2});assert.equal(rec.placeId,r.newPlaces[0].id);assert.equal(r.waits.length,1);assert.equal(r.waits[0].wait.mins,6);assert.equal(r.waits[0].wait.orderId,rec.id);assert.equal(r.counts.gps,1);
// A saved branch is reused, not duplicated.
const saved={id:'pl',name:"McDonald's® - Openshaw",postcode:'M11 1DA',waits:[]};
r=I.plan({...base,runs:[run('x',McD,466)],offers:[offer('o1',10,4.64,1.9,McDPick)],evidence:ev,places:[saved]});assert.equal(r.newPlaces.length,0);assert.equal(r.records[0].placeId,'pl');assert.equal(r.waits[0].placeId,'pl');
// A poor GPS stop (few readings) is kept as information but does not count as a wait.
const weak={o1:{...ev.o1,pickupStop:{arrive:T0,depart:T0+min(1),minutes:1,samples:2,accuracy:30,lat:53.5,lng:-2.2}}};
r=I.plan({...base,runs:[run('x',McD,466)],offers:[offer('o1',10,4.64,1.9,McDPick)],evidence:weak});assert.equal(r.records[0].collectionStop.eligible,false);assert.equal(r.waits.length,0);assert.equal(r.newPlaces.length,0);
// Uncertain pairings (two equal offers, no GPS) never record a collection stop.
r=I.plan({...base,runs:[run('x',McD,500)],offers:[offer('a',10,5,2,McDPick),offer('b',20,5,2,McDPick)],evidence:{a:{pickupStop:ev.o1.pickupStop},b:{pickupStop:ev.o1.pickupStop}}});assert.equal(r.counts.uncertain,1);assert.equal(r.records[0].collectionStop,undefined);
// Already-imported orders and non-delivered runs are skipped; times never leave the shift.
r=I.plan({...base,runs:[run('old',McD,466),{...run('c','Shop - Town',300),status:'Cancelled'},run('new','Shop - Town',420)],offers:[],existing:['old']});assert.equal(r.records.length,1);assert.equal(r.records[0].summaryIds[0],'new');assert.equal(r.skipped,2);
r=I.plan({...base,runs:[run('x',McD,466)],offers:[offer('late',235,4.64,1.9,McDPick,{shown:60})]});assert.equal(r.records[0].completedAt,shift.end,'estimates are clamped to the shift end');
r=I.plan({...base,runs:[run('x',McD,466)],offers:[offer('early',-30,4.64,1.9,McDPick)]});assert.ok(new Date(r.records[0].acceptedAt)>=new Date(shift.start));
// Double order: one run with two order ids.
r=I.plan({...base,runs:[run(['p','q'],McD,692,2)],offers:[offer('d',5,6.9,2.2,McDPick+'\n'+McDPick)]});assert.equal(r.records.length,1);assert.deepEqual(r.records[0].summaryIds,['p','q']);
assert.deepEqual(I.plan({...base,runs:[],offers:[]}).counts,{runs:0,matched:0,unmatched:0,declined:0,uncertain:0,gps:0});
console.log('Import model passed: pay/miles/addresses, estimated and GPS times, learning data, waits and new branches, uncertain matches, duplicates and shift limits.');
