const assert=require('node:assert/strict');const M=require('../summary-model');
// Same layout as a real Just Eat earnings summary (synthetic ids and amounts).
const first=`18:28 ©
ONE uED
Friday 27 November
£17.52
Total Earnings
Transit Pay
£13.65
Bonus
£2.87
Reimbursements Pay
£0.00
Tips
£1.00
Delivery Runs
#5732 11111 Delivered
McDonald's® - Openshaw Manchester
£4.66 >
(McDonald's® - Openshaw
Manchester)
#5732 22222 Delivered
McDonald's® - Openshaw Manchester
£5.94 >
(McDonald's® - Openshaw
Manchester)
#5731 33333 Delivered
#5731 44444 Delivered
McDonald's® - Openshaw Manchester £6.92 >
(McDonald's® - Openshaw
Manchester)
4
e
|`;
let r=M.parse(first);
assert.equal(r.total,1752);assert.deepEqual(r.breakdown,{transit:1365,bonus:287,reimbursements:0,tips:100});assert.equal(r.day.dayOfMonth,27);assert.equal(r.day.month,'nov');
assert.equal(r.runs.length,3);assert.deepEqual(r.runs.map(x=>x.amount),[466,594,692]);assert.deepEqual(r.runs.map(x=>x.orders),[1,1,2],'two order ids with one payment are one run');
assert.equal(r.runs[0].restaurant,"McDonald's® - Openshaw Manchester",'bracketed repeat is dropped');assert.equal(r.runs[2].restaurant,"McDonald's® - Openshaw Manchester",'name and amount on one line');assert.deepEqual(r.runs[2].ids,['5731 33333','5731 44444']);
let m=M.merge([r]);assert.equal(m.sum,1752);assert.equal(m.missing,0,'runs add up to the total');assert.equal(m.orders,4);
// A second, scrolled screenshot has no header and overlaps the first by one run; duplicates are ignored by order id.
const second=`#5731 33333 Delivered
#5731 44444 Delivered
McDonald's® - Openshaw Manchester £6.92 >
#5730 55555 Delivered
Burger Place - Ardwick
Manchester
£3.80 >
(Burger Place - Ardwick Manchester)`;
const r2=M.parse(second);assert.equal(r2.total,null);assert.equal(r2.runs.length,2);assert.equal(r2.runs[1].restaurant,'Burger Place - Ardwick Manchester','wrapped name is joined');
m=M.merge([r,r2]);assert.equal(m.runs.length,4,'overlap de-duplicated');assert.equal(m.sum,1752+380);assert.equal(m.missing,-380,'more than the stated total means this is a different day or the wrong total');
// Missing screenshot is reported.
const partial={...r,runs:r.runs.slice(0,2)};m=M.merge([partial]);assert.equal(m.missing,692,'£6.92 missing from the stated total');
// Noisy OCR: space or missing hash, comma decimals.
r=M.parse('Friday 27 November\n£9,40\nTotal Earnings\nDelivery Runs\n# 5732 11111 Delivered\nShop - Town £9,40 >');assert.equal(r.total,940);assert.equal(r.runs[0].amount,940);assert.equal(r.runs[0].restaurant,'Shop - Town');
// The amount can be read before the name (layout differences): the first plain line after it is the name.
r=M.parse('Delivery Runs\n#5732 11111 Delivered\n£4.66 >\nMcDonald\'s® - Openshaw Manchester\n(McDonald\'s® - Openshaw\nManchester)\n#5732 22222 Delivered\n£5.94 >\nShop - Town\n(Shop - Town)');assert.deepEqual(r.runs.map(x=>x.restaurant),["McDonald's® - Openshaw Manchester",'Shop - Town']);assert.deepEqual(r.runs.map(x=>x.amount),[466,594]);
assert.equal(M.parse('nothing useful here').runs.length,0);assert.ok(M.parse('nothing').warnings.length>0);
// A non-delivered run is kept but not counted in the sum.
m=M.merge([M.parse('Delivery Runs\n#1000 20000 Cancelled\nShop - Town £0.00 >\n#1000 20001 Delivered\nShop - Town £4.00 >')]);assert.equal(m.runs.length,2);assert.equal(m.sum,400);
// Two separate runs whose amounts are read after both names (separate text blocks) stay two runs with the right amounts.
r=M.parse("Today's Earnings\n£11.35\n#5749 79732 Delivered\nMcDonald's® - Snipe Retail Park\n(McDonald's® - Snipe Retail Park)\n#5749 72360 Delivered\nMcDonald's® - Openshaw Manchester\n(McDonald's® - Openshaw Manchester)\n£4.73\n£6.62");
assert.deepEqual(r.runs.map(x=>x.amount),[473,662]);assert.deepEqual(r.runs.map(x=>x.orders),[1,1]);assert.match(r.runs[0].restaurant,/Snipe/);
console.log('Summary model passed: header/total/breakdown, runs with one or two orders, bracketed repeats, scrolled overlap, completeness check and noisy text.');
