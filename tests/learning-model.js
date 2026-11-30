const assert=require('node:assert/strict');
Object.assign(global,require('../calc'));global.EarningsAreas=require('../areas');global.ETAModel=require('../eta-model');
const L=require('../learning-model');
const settings={fuelPrice:1.4,mpg:45,maintPence:5,insurancePerHour:1,goodPerHour:15,okPerHour:12,handoverMins:3};
const now=new Date('2026-11-30T12:00:00Z'),day=n=>new Date(+now-n*86400000);
const iso=d=>d.toISOString();
// Empty: nothing to show.
let r=L.summarise({settings,now});assert.equal(r.empty,true);assert.equal(r.hourly.shifts,0);assert.equal(r.hourly.recent,null);assert.equal(r.picking,null);assert.equal(r.waiting,0);
// 8 shifts: earnings rise, so £/hr rises.
const shifts=Array.from({length:8},(_,i)=>({id:'s'+i,start:iso(new Date(+day(20-i*2)-4*3600000)),end:iso(day(20-i*2)),miles:20,earnings:40+i*5,settings}));
r=L.summarise({shifts,settings,now});assert.equal(r.hourly.shifts,8);assert.equal(r.hourly.points.length,8);
for(let i=1;i<8;i++)assert.ok(r.hourly.points[i].hourly>r.hourly.points[i-1].hourly,'rising');
assert.ok(r.hourly.change>0,'trend up: '+r.hourly.change);
const expect=calcShift(shifts[0]).profitPerHour;assert.ok(Math.abs(r.hourly.points[0].hourly-expect)<1e-9,'uses calcShift');
// Fewer than six shifts: a figure but no trend. Open shifts and tiny ones are ignored.
r=L.summarise({shifts:[...shifts.slice(0,3),{id:'open',start:iso(day(1)),settings,miles:0,earnings:0}],settings,now});assert.equal(r.hourly.shifts,3);assert.equal(r.hourly.change,null);
// 14-point cap.
const many=Array.from({length:20},(_,i)=>({id:'m'+i,start:iso(new Date(+day(40-i)-3600000*3)),end:iso(day(40-i)),miles:5,earnings:30,settings}));
assert.equal(L.summarise({shifts:many,settings,now}).hourly.points.length,14);
// Breaks are not worked time.
const withBreak={...shifts[0],breaks:[{start:shifts[0].start,end:iso(new Date(+new Date(shifts[0].start)+3600000))}]};
assert.ok(L.summarise({shifts:[withBreak],settings,now}).hourly.points[0].hourly>L.summarise({shifts:[shifts[0]],settings,now}).hourly.points[0].hourly-0.01);
// Choosing offers: good jobs taken, a mix of offers checked.
const offers=[...Array.from({length:6},(_,i)=>({id:'o'+i,at:iso(day(10)),shiftId:'s1',fee:i<3?7:3,miles:2,shown:20,base:20}))];
const jobs=Array.from({length:3},(_,i)=>({id:'d'+i,shiftId:'s1',fee:'7',miles:'2',acceptedAt:iso(day(9)),completedAt:iso(new Date(+day(9)+20*60000)),source:'summary',timeSource:i<2?'gps':'estimated'}));
r=L.summarise({shifts,deliveries:jobs,offers,settings,now});assert.ok(r.picking,'comparison present');assert.ok(r.picking.taken>r.picking.all);assert.ok(Math.abs(r.picking.gain-(r.picking.taken-r.picking.all))<1e-9);
assert.equal(L.summarise({shifts,deliveries:jobs.slice(0,2),offers,settings,now}).picking,null,'needs 3 jobs');
assert.equal(L.summarise({shifts,deliveries:jobs,offers:offers.slice(0,4),settings,now}).picking,null,'needs 5 offers');
assert.equal(L.summarise({shifts,deliveries:jobs,offers:offers.map(o=>({...o,shown:null,base:null})),settings,now}).picking,null,'offers without a time are skipped');
// Waiting offers: only shifts without an imported summary.
r=L.summarise({shifts,deliveries:jobs,offers:[...offers,{id:'x',at:iso(day(0)),shiftId:'live',fee:5,miles:1,shown:15}],settings,active:{id:'live',start:iso(day(0))},now});assert.equal(r.waiting,1);
r=L.summarise({shifts,deliveries:jobs,offers,settings,now});assert.equal(r.waiting,0,'s1 already imported');
// Tiles and weekly growth.
const places=[{id:'p1',name:'A',loc:{lat:53.477,lng:-2.278},waits:[1,2,3].map(i=>({mins:5,at:iso(day(i+10))}))},{id:'p2',name:'B',loc:{lat:53.5,lng:-2.2},waits:[1,2,3].map(i=>({mins:5,at:iso(day(i)),}))},{id:'p3',name:'C',loc:{lat:53.4,lng:-2.1},waits:[{mins:4,at:iso(day(1))}]}];
const sh2=[10,9,2].map((d,i)=>({id:'w'+i,start:iso(new Date(+day(d)-3*3600000)),end:iso(day(d)),miles:5,earnings:30,settings}));
const jobs2=Array.from({length:6},(_,i)=>{const sh=sh2[i%3],end=new Date(+new Date(sh.end)-(10+i)*60000);return {id:'e'+i,shiftId:sh.id,placeId:'p1',fee:'6',miles:'2',acceptedAt:iso(new Date(+end-1800000)),completedAt:iso(end),timeSource:i%2?'gps':'estimated',etaPrediction:i%2?{base:15,at:iso(new Date(+end-20*60000)),shown:15}:undefined};});
r=L.summarise({shifts:sh2,deliveries:jobs2,places,settings,now});
assert.equal(r.tiles.jobs.value,6);assert.equal(r.tiles.jobs.week,2,'two jobs in the shift finished this week');assert.equal(r.tiles.gps.value,3);assert.equal(r.tiles.pickups.value,2);assert.equal(r.tiles.pickups.week,1,'p2 became known this week');
assert.equal(r.steps.waits.state,'doing');assert.equal(r.steps.waits.seen,3);assert.equal(r.steps.waits.known,2);
assert.equal(r.steps.timing.state,'doing');assert.equal(r.steps.timing.have,3);
assert.equal(r.tiles.areas.value,1,'p1: 6 jobs over 3 shifts is solid');assert.equal(r.tiles.areas.week,0,'it was already solid a week ago (4 jobs earlier)');assert.equal(r.steps.areas.state,'done');
r=L.summarise({shifts:sh2,deliveries:jobs2.slice(0,2),places,settings,now});assert.equal(r.tiles.areas.value,0,'two jobs: early, not solid');assert.equal(r.steps.areas.state,'doing');assert.equal(r.steps.areas.early,1);
// Timing step completes at 5 usable predictions and reports the offset.
const pred=Array.from({length:6},(_,i)=>({id:'t'+i,shiftId:'s0',fee:'5',miles:'1',acceptedAt:iso(day(3)),completedAt:iso(new Date(+day(3)+20*60000)),timeSource:'gps',etaPrediction:{base:15,shown:15,at:iso(day(3))}}));
r=L.summarise({shifts,deliveries:pred,settings,now});assert.equal(r.steps.timing.state,'done');assert.equal(r.steps.timing.offset,5);
// Time at the pickup: falling waits across shifts, GPS stops and timed waits count, lunch-length stops and ineligible stops do not.
const wShifts=Array.from({length:4},(_,i)=>({id:'q'+i,start:iso(new Date(+day(30-i*3)-3*3600000)),end:iso(day(30-i*3)),miles:5,earnings:30,settings}));
const wJobs=[];[10,9,8,7,6,5,4,3,3,2,2,2,1,1,1,1,1,1,1,1].forEach((mins,i)=>wJobs.push({id:'k'+i,shiftId:wShifts[Math.floor(i/5)].id,fee:'5',miles:'1',acceptedAt:iso(new Date(+day(30-i)-2400000)),completedAt:iso(day(30-i)),collectionStop:{source:'gps-trace',eligible:true,minutes:mins}}));
r=L.summarise({shifts:wShifts,deliveries:wJobs,settings,now});
assert.equal(r.pickupWait.jobs,20);assert.ok(r.pickupWait.change<-2,'waits fell: '+r.pickupWait.change);assert.equal(r.pickupWait.points.length,4);assert.deepEqual(r.pickupWait.points.map(p=>p.jobs),[5,5,5,5],'jobs per shift');assert.ok(r.pickupWait.points.every(p=>Number.isFinite(p.at)),'each point carries its shift date');assert.ok(r.pickupWait.points[0].mins>r.pickupWait.points[3].mins,'per-shift averages fall');
assert.ok(Math.abs(r.pickupWait.recent-wJobs.slice(-10).reduce((x,j)=>x+j.collectionStop.minutes,0)/10)<1e-9);
r=L.summarise({shifts:wShifts,deliveries:wJobs.slice(0,10),settings,now});assert.ok(r.pickupWait.recent>0);assert.equal(r.pickupWait.change,null,'trend needs 16 timed jobs');
r=L.summarise({shifts:wShifts,deliveries:wJobs.slice(0,2),settings,now});assert.equal(r.pickupWait.recent,null,'needs 3 timed jobs');
r=L.summarise({shifts:wShifts,deliveries:wJobs.map(j=>({...j,collectionStop:{...j.collectionStop,eligible:false}})),settings,now});assert.equal(r.pickupWait.jobs,0,'ineligible stops ignored');
r=L.summarise({shifts:wShifts,deliveries:wJobs.map(j=>({...j,collectionStop:{...j.collectionStop,minutes:120}})),settings,now});assert.equal(r.pickupWait.jobs,0,'a 2 hour stop is not a pickup wait');
// Bad data never throws.
assert.doesNotThrow(()=>L.summarise({shifts:[null,{}],deliveries:[null,{fee:'x'}],offers:[null,{fee:'a'}],places:[{id:'z'}],settings,now}));
console.log('Learning model passed: profit per hour by shift, trend, breaks, choosing-offers gain, waiting offers, weekly growth and step progress.');
