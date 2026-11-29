const assert=require('node:assert/strict');const T=require('../track-model');
const T0=Date.UTC(2026,10,27,17,0,0);const min=m=>m*60000;
// Metres north of a point as degrees of latitude (1 deg ~ 111,195 m).
const base={lat:53.5,lng:-2.2};const north=(m,over=0)=>({lat:base.lat+m/111195,lng:base.lng+over/111195});
// A synthetic drive: a leg of moving fixes, a stop, another leg. Fix every 10 s.
function leg(points,startAt,fromM,toM,seconds){const n=seconds/10;for(let i=0;i<=n;i++){const m=fromM+(toM-fromM)*i/n;points.push({at:startAt+i*10000,...north(m),accuracy:10,speed:8});}return startAt+seconds*1000;}
function stay(points,startAt,atM,seconds){for(let i=0;i<=seconds/10;i++)points.push({at:startAt+i*10000,...north(atM,i%2),accuracy:12,speed:0.2});return startAt+seconds*1000;}
let pts=[];let t=T0;t=leg(pts,t,2000,200,120);t=stay(pts,t,0,240);t=leg(pts,t,0,1500,120);
const pickup={...north(0),precise:true};
let v=T.visit(pts,pickup,{from:T0,to:t,approach:100});assert.equal(v.state,'visited');assert.ok(v.stop.minutes>=3.9&&v.stop.minutes<=4.1,'a four minute wait: '+v.stop.minutes);assert.ok(v.stop.samples>20);
// Never came near: 'never' only when the trace covered the whole window.
const far={...north(5000)};v=T.visit(pts,far,{from:T0,to:t,approach:100});assert.equal(v.state,'never');
v=T.visit(pts,far,{from:T0,to:T0+min(600),approach:100});assert.equal(v.state,'unsure','no trace for most of the window means we can not say it was not visited');
// Passing through without stopping is not a visit.
let drive=[];leg(drive,T0,-1000,1000,200);v=T.visit(drive,pickup,{from:T0,to:T0+min(4),approach:100});assert.equal(v.state,'unsure');
// A red light near the pickup (15 s) is not a visit; a short stay of 40 s is.
let light=[];let tt=leg(light,T0,-300,0,30);tt=stay(light,tt,0,15);leg(light,tt,0,300,30);assert.equal(T.visit(light,pickup,{from:T0,to:T0+min(2),approach:100}).state,'unsure');
// Bad fixes (poor accuracy, NaN, out of range) are ignored.
const bad=[{at:T0,lat:NaN,lng:0},{at:T0+1,lat:53.5,lng:-2.2,accuracy:300,speed:0},{at:T0+2,lat:200,lng:0}];assert.deepEqual(T.dwells(bad,pickup,{approach:100}),[]);
// Gap over two minutes splits a dwell.
let gap=[];stay(gap,T0,0,60);stay(gap,T0+min(10),0,60);assert.equal(T.dwells(gap,pickup,{approach:100}).length,2);
// Whole-offer evidence: pickup stop, drive, drop-off stop; the drop-off 1,500 m away.
const drop={...north(1500)};let trace=[];t=T0;t=leg(trace,t,3000,100,120);t=stay(trace,t,0,300);t=leg(trace,t,0,1500,180);t=stay(trace,t,1500,90);t=leg(trace,t,1500,4000,120);
let a=T.analyse({points:trace,pickups:[pickup],drops:[drop],from:T0,to:t});
assert.equal(a.pickupVisit,true);assert.equal(a.dropVisit,true);assert.ok(Math.abs(a.pickupStop.minutes-5)<0.2);assert.ok(a.dropStop.depart>a.pickupStop.depart,'drop-off stop comes after the pickup stop');
// Postcode-centre pickup 150 m off the real door is still found (approximate radius).
const approxPickup={...north(150),precise:false};a=T.analyse({points:trace,pickups:[approxPickup],drops:[drop],from:T0,to:t});assert.equal(a.pickupVisit,true);
const precise150={...north(150),precise:true};assert.notEqual(T.analyse({points:trace,pickups:[precise150],drops:[],from:T0,to:t}).pickupVisit,true,'a saved location is held to the tighter radius');
// Never went to the pickup of a declined offer: false (and so the offer can be treated as declined).
a=T.analyse({points:trace,pickups:[{...north(6000),precise:true}],drops:[],from:T0,to:t});assert.equal(a.pickupVisit,false,'a saved branch the trace never came near');assert.equal(a.dropVisit,null);
// ...but a postcode centre may be off by a street, so missing it is only 'unknown'.
a=T.analyse({points:trace,pickups:[{...north(6000),precise:false}],drops:[],from:T0,to:t});assert.equal(a.pickupVisit,null,'an approximate target never proves a pickup was skipped');
// No trace at all: nothing is claimed.
a=T.analyse({points:[],pickups:[pickup],drops:[drop],from:T0,to:t});assert.equal(a.pickupVisit,null);assert.equal(a.dropVisit,null);assert.equal(a.pickupStop,null);
// Two pickups (double order): visiting either counts; the drop must come after the first visit.
a=T.analyse({points:trace,pickups:[{...north(5000)},pickup],drops:[drop],from:T0,to:t});assert.equal(a.pickupVisit,true);
assert.ok(Math.abs(T.metres(north(0),north(111.195))-111.195)<0.5);
console.log('Track model passed: pickup/drop-off stops, passing through, red lights, gaps, coverage, approximate vs saved locations, declined offers and no trace.');
