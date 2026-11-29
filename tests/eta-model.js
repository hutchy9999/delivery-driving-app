const assert=require('node:assert/strict');const {estimate,clockLabel}=require('../eta-model');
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
assert.equal(estimate({arrivals:[1038,1045],clocks:[],now:at(9,0)}),null,'old screenshot: ETAs far from the phone clock');
assert.equal(estimate({arrivals:[1038,1045],clocks:[],now:at(18,30)}),null,'ETAs long past');
assert.equal(estimate({arrivals:[],now:at(9,0)}),null);
assert.equal(clockLabel(0),'12:00 AM');assert.equal(clockLabel(12*60+5),'12:05 PM');assert.equal(clockLabel(1107),'6:27 PM');
console.log('ETA model passed: arrival-time totals, screenshot/phone reference, late upload, midnight, handover and untrusted-time fallbacks.');
