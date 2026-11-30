const assert=require('node:assert/strict');const {estimate,clockLabel,timeAt,learnedOffset}=require('../eta-model');
const at=(h,m,s=0)=>new Date(2026,10,29,h,m,s);
// Real-structure offer: arrivals 6:27, 6:41 PM; screenshot clock 18:21.
let r=estimate({arrivals:[1107,1121],clocks:[1101,49],now:at(18,22),handoverMins:3});
assert.equal(r.toFirst,6);assert.equal(r.span,14);assert.equal(r.minutes,23,'6 to pickup + 14 to drop + 3 handover');assert.equal(r.source,'screenshot');assert.equal(r.lastLabel,'6:41 PM');
// Four stops, no usable status-bar clock: the phone clock is the reference, seconds included.
r=estimate({arrivals:[1038,1045,1055,1059],clocks:[35],now:at(17,14,30),handoverMins:0});assert.equal(r.source,'phone');assert.ok(Math.abs(r.minutes-(1038-(17*60+14.5))-21)<1e-9);
// Uploaded a little late: first stop already reached means no more travel to it, never a negative.
r=estimate({arrivals:[1038,1045],clocks:[],now:at(17,20)});assert.equal(r.toFirst,0);assert.equal(r.minutes,7);
// Across midnight.
r=estimate({arrivals:[23*60+50,23*60+58,5],clocks:[23*60+45],now:at(23,45)});assert.equal(r.span,15);assert.equal(r.minutes,20);
// Not trusted: one time, out-of-order jumps, or a stale screenshot.
assert.equal(estimate({arrivals:[1038],now:at(17,14)}),null);
assert.equal(estimate({arrivals:[1038,1038+200],now:at(17,14)}),null,'stop gap over two hours is a misread');
r=estimate({arrivals:[1038,1045],clocks:[],now:at(9,0)});assert.equal(r.source,'stops','old screenshot, no clock: uses the stop times');assert.equal(r.minutes,12,'7 min span + 5 min to the first pickup');assert.equal(r.ref,null);
r=estimate({arrivals:[1038,1045],clocks:[],now:at(18,30)});assert.equal(r.source,'stops','ETAs long past: still the stop times');r=estimate({arrivals:[1038,1045],clocks:[],now:at(9,0),handoverMins:3});assert.equal(r.minutes,15);
assert.equal(estimate({arrivals:[],now:at(9,0)}),null);
assert.equal(clockLabel(0),'12:00 AM');assert.equal(clockLabel(12*60+5),'12:05 PM');assert.equal(clockLabel(1107),'6:27 PM');
// Reference moment for recording when a prediction was made.
assert.equal(+timeAt(18*60+21,at(18,22)),+at(18,21),'screenshot clock maps to today');assert.equal(+timeAt(23*60+58,at(0,3)),+at(0,3)-5*60000,'late-evening reference seen just after midnight is yesterday');
assert.equal(estimate({arrivals:[1107,1121],clocks:[1101],now:at(18,22)}).ref,1101);
// Learned correction: needs 5 finished jobs; uses the median shortfall; ignores forgotten Finish taps.
const job=(base,actual,i=0)=>({etaPrediction:{base,at:new Date(2026,10,29,10,i*40).toISOString()},completedAt:new Date(2026,10,29,10,i*40,0,actual*60000).toISOString()});
assert.equal(learnedOffset([job(20,26,0),job(20,26,1),job(20,26,2),job(20,26,3)]),null,'four jobs are not enough');
let learn=learnedOffset([0,1,2,3,4].map(i=>job(20,[26,25,27,26,40][i],i)));assert.equal(learn.samples,5);assert.equal(learn.offset,6,'median of +6,+5,+7,+6,+20 (not the mean)');
learn=learnedOffset([0,1,2,3,4,5].map(i=>job(20,i===5?400:26,i)));assert.equal(learn.samples,5,'a job that was never finished is ignored');
assert.equal(learnedOffset([0,1,2,3,4].map(i=>job(20,1+0.4*i,i)))?.offset,undefined,'jobs finished in under 3 minutes are ignored, so no estimate');
assert.equal(learnedOffset([0,1,2,3,4].map(i=>job(10,60,i))).offset,25,'offset is capped');
assert.equal(learnedOffset([0,1,2,3,4].map(i=>job(30,12,i))).offset,-5,'and can only trim a limited amount');
assert.equal(learnedOffset([{},{etaPrediction:{base:0}},null,undefined,{etaPrediction:{base:20,at:'x'},completedAt:'y'}]),null,'bad records are ignored');
console.log('ETA model passed: arrival-time totals, screenshot/phone reference, late upload, midnight, handover and untrusted-time fallbacks.');
