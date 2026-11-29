'use strict';

// Pairs each delivery run from a Just Eat earnings summary with the offer the user screenshotted earlier.
// A run shows only a restaurant name and an amount, so the match is scored from those, then sharpened with GPS
// evidence when there is some (was the pickup actually visited after the offer was seen?). Pure functions only.
const MatchModel = (() => {
  const STOP = new Set(['the', 'and', 'ltd', 'limited', 'restaurant', 'takeaway', 'manchester', 'salford', 'stockport', 'trafford', 'uk']);
  const tokens = text => new Set(String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[®™©’'`]/g, '').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(t => t && !STOP.has(t)));
  // Overlap measured against the shorter name, so a run's extra branch/city words don't count against it.
  function nameScore(a, b) {
    const x = tokens(a), y = tokens(b);
    if (!x.size || !y.size) return 0;
    let shared = 0; for (const t of x) if (y.has(t)) shared++;
    return shared / Math.min(x.size, y.size);
  }
  const pickupNames = offer => (offer.pickups && offer.pickups.length ? offer.pickups.map(p => p.name) : [offer.pickupName]).filter(Boolean);

  function score(run, offer, evidence) {
    const name = Math.max(0, ...pickupNames(offer).map(n => nameScore(run.restaurant, n)));
    const fee = Number(offer.fee), pay = run.amount / 100;
    const tolerance = Math.max(1.5, 0.3 * fee);
    const amount = Number.isFinite(fee) && Number.isFinite(pay) ? Math.max(0, 1 - Math.abs(fee - pay) / tolerance) : 0;
    let total = 0.45 * name + 0.4 * amount;
    const orders = run.orders || 1, stops = offer.pickups ? offer.pickups.length : 1;
    if (orders > 1 && stops === orders) total += 0.05;
    if (orders === 1 && stops === 1) total += 0.05;
    let gps = 'unknown';
    if (evidence) {
      if (evidence.pickupVisit === true) { total += 0.35 + (evidence.dropVisit === true ? 0.1 : 0); gps = 'visited'; }
      else if (evidence.pickupVisit === false) { total -= 0.5; gps = 'not-visited'; }
    }
    return { total, name, amount, gps };
  }

  // evidence: { [offerId]: { pickupVisit: true|false|null, dropVisit: true|false|null } } (null/absent = no GPS to judge by)
  function match(runs, offers, evidence = {}) {
    const pairs = [];
    runs.forEach((run, ri) => offers.forEach((offer, oi) => {
      const s = score(run, offer, evidence[offer.id]);
      // The restaurant must agree; the amount only has to be plausible unless GPS confirms the visit.
      if (s.name >= 0.6 && (s.amount > 0 || s.gps === 'visited') && s.total >= 0.5) pairs.push({ ri, oi, ...s });
    }));
    pairs.sort((a, b) => b.total - a.total || a.oi - b.oi || a.ri - b.ri);
    const runTaken = new Set(), offerTaken = new Set(), chosen = new Map();
    for (const p of pairs) {
      if (runTaken.has(p.ri) || offerTaken.has(p.oi)) continue;
      runTaken.add(p.ri); offerTaken.add(p.oi); chosen.set(p.ri, p);
    }
    const matches = [], unmatchedRuns = [];
    runs.forEach((run, ri) => {
      const p = chosen.get(ri);
      if (!p) { unmatchedRuns.push(run); return; }
      // Another offer scoring almost as well for this run means the pairing could be swapped without anyone noticing.
      const rivals = pairs.filter(q => q.ri === ri && q.oi !== p.oi && q.total >= p.total - 0.08).length;
      const confidence = p.gps === 'visited' && rivals === 0 ? 'high' : rivals > 0 ? 'low' : p.total >= 0.85 ? 'high' : 'medium';
      matches.push({ run, offer: offers[p.oi], score: p.total, confidence, gps: p.gps, rivals });
    });
    const leftoverOffers = offers.filter((_, oi) => !offerTaken.has(oi));
    return { matches, unmatchedRuns, leftoverOffers };
  }

  return { match, nameScore, score };
})();
if (typeof module !== 'undefined') module.exports = MatchModel;
