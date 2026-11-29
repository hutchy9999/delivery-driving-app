const assert=require('node:assert/strict');const M=require('../match-model');
const run=(restaurant,pence,orders=1,id='r')=>({ids:[id],restaurant,amount:pence,orders});
const offer=(id,name,fee,extra={})=>({id,pickupName:name,pickups:[{name}],fee,miles:2,...extra});
const McD="McDonald's® - Openshaw Manchester";
// Names: extra branch/city words and punctuation don't matter; a different restaurant does.
assert.equal(M.nameScore(McD,"McDonald's® - Openshaw"),1);assert.equal(M.nameScore('Burger Place - Ardwick Manchester','Burger Place Ardwick'),1);assert.ok(M.nameScore(McD,'Morrisons - Openshaw')<0.6,'sharing a place name is not enough');assert.equal(M.nameScore('',McD),0);
// One offer, one run: the paid amount can differ a little from the offered fee (tips, rounding).
let r=M.match([run(McD,466)],[offer('o1',"McDonald's® - Openshaw",4.64)]);assert.equal(r.matches.length,1);assert.equal(r.matches[0].offer.id,'o1');assert.equal(r.matches[0].confidence,'high');assert.equal(r.unmatchedRuns.length,0);assert.equal(r.leftoverOffers.length,0);
// Declined offers are the ones left over; a run with no screenshot is unmatched.
r=M.match([run(McD,466,1,'a'),run('Shop - Elsewhere',350,1,'b')],[offer('o1',"McDonald's® - Openshaw",4.64),offer('o2',"McDonald's® - Openshaw",9.2),offer('o3','Other Cafe',5)]);
assert.deepEqual(r.matches.map(m=>m.offer.id),['o1']);assert.deepEqual(r.unmatchedRuns.map(x=>x.ids[0]),['b']);assert.deepEqual(r.leftoverOffers.map(o=>o.id).sort(),['o2','o3'],'the £9.20 offer was not taken (too far from any pay) and the other cafe was declined');
// Same restaurant twice with different fees: the amounts pair them correctly whatever order they come in.
r=M.match([run(McD,594,1,'late'),run(McD,466,1,'early')],[offer('o1',"McDonald's® - Openshaw",4.64),offer('o2',"McDonald's® - Openshaw",5.9)]);
assert.equal(r.matches.find(m=>m.run.ids[0]==='early').offer.id,'o1');assert.equal(r.matches.find(m=>m.run.ids[0]==='late').offer.id,'o2');
// Identical offers are interchangeable but flagged uncertain; GPS evidence settles which offer was really driven.
const twins=[offer('a',McD,5.0),offer('b',McD,5.0)];
r=M.match([run(McD,500)],twins);assert.equal(r.matches.length,1);assert.equal(r.matches[0].confidence,'low','two equally good offers');
r=M.match([run(McD,500)],twins,{a:{pickupVisit:false},b:{pickupVisit:true,dropVisit:true}});assert.equal(r.matches[0].offer.id,'b','the offer whose pickup was visited wins');assert.equal(r.matches[0].confidence,'high');assert.equal(r.leftoverOffers[0].id,'a');
// GPS says an offer's pickup was never visited: it is treated as declined even if name and amount look right.
r=M.match([run(McD,466)],[offer('o1',"McDonald's® - Openshaw",4.64)],{o1:{pickupVisit:false}});assert.equal(r.matches.length,0,'no visit means not accepted');assert.equal(r.unmatchedRuns.length,1);
// Visit confirmed: accepted even when the pay differs a lot from the offer (a bonus added later).
r=M.match([run(McD,900)],[offer('o1',"McDonald's® - Openshaw",4.64)],{o1:{pickupVisit:true}});assert.equal(r.matches.length,1);assert.equal(r.matches[0].gps,'visited');
// A double order (two order ids, one payment) goes with an offer that has two pickups.
r=M.match([run(McD,692,2)],[offer('single',McD,6.9),{id:'double',pickupName:McD,pickups:[{name:McD},{name:McD}],fee:6.9}]);assert.equal(r.matches[0].offer.id,'double');
// Missing or odd data never throws.
r=M.match([run('',300)],[offer('x','',3)]);assert.equal(r.matches.length,0);r=M.match([],[]);assert.deepEqual(r,{matches:[],unmatchedRuns:[],leftoverOffers:[]});
r=M.match([run(McD,466)],[{id:'bad',pickupName:McD,fee:NaN}]);assert.equal(r.matches.length,0);
console.log('Match model passed: names, amount tolerance, declined offers, same-restaurant ordering, ties, GPS evidence, double orders and bad data.');
