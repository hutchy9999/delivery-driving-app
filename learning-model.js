'use strict';

// Numbers for the "How it's learning" page. Pure functions over data already on the phone: no network, storage or DOM.
// Needs calc.js (insurancePerHour, fuelCostPerMile, calcShift), eta-model.js and areas.js (globals in the app, required in tests).
const LearningModel = (() => {
  const DAY = 86400000, WEEK = 7 * DAY, GRAPH_SHIFTS = 14, WINDOW = 5, MIN_SHIFTS_FOR_TREND = 6;
  const g = typeof globalThis !== 'undefined' ? globalThis : {};
  // `const` globals from other scripts are not on globalThis, so look them up by name at call time.
  const lib = () => ({ areas: typeof EarningsAreas !== 'undefined' ? EarningsAreas : g.EarningsAreas, eta: typeof ETAModel !== 'undefined' ? ETAModel : g.ETAModel });
  const num = v => (v === '' || v === null || v === undefined ? NaN : Number(v));
  const time = v => { const t = +new Date(v); return Number.isFinite(t) ? t : NaN; };

  // Profit for a job or offer: payment minus fuel, maintenance and insurance for the hours it takes.
  function profit(fee, miles, hours, config) {
    const perMile = g.fuelCostPerMile(config) + (Number(config.maintPence) || 0) / 100;
    return fee - miles * perMile - hours * g.insurancePerHour(config);
  }
  const weighted = items => { const hours = items.reduce((s, i) => s + i.hours, 0); return hours > 0 ? items.reduce((s, i) => s + i.profit, 0) / hours : null; };

  function summarise({ shifts = [], deliveries = [], offers = [], places = [], settings = {}, active = null, now = new Date() } = {}) {
    const clean = list => (Array.isArray(list) ? list.filter(x => x && typeof x === 'object') : []);
    shifts = clean(shifts); deliveries = clean(deliveries); offers = clean(offers); places = clean(places);
    const nowMs = +now, weekAgo = nowMs - WEEK;

    // 1. Profit per hour, shift by shift (the real figure: what you earned minus costs, for the hours you worked).
    const done = shifts.filter(s => s && s.end && time(s.start) < time(s.end) && s.settings).sort((a, b) => time(a.start) - time(b.start))
      .map(s => ({ id: s.id, start: s.start, calc: g.calcShift(s) })).filter(s => s.calc.hours >= 0.25 && Number.isFinite(s.calc.profitPerHour));
    const rate = list => { const hours = list.reduce((x, s) => x + s.calc.hours, 0); return hours > 0 ? list.reduce((x, s) => x + s.calc.profit, 0) / hours : null; };
    const points = done.slice(-GRAPH_SHIFTS).map(s => ({ id: s.id, at: time(s.start), hourly: s.calc.profitPerHour }));
    const trend = done.length >= MIN_SHIFTS_FOR_TREND;
    const hourly = {
      shifts: done.length, points,
      recent: done.length ? rate(done.slice(-WINDOW)) : null,
      change: trend ? rate(done.slice(-WINDOW)) - rate(done.slice(0, WINDOW)) : null,
    };

    // 2. What choosing offers adds: jobs you took vs every offer you checked, over the period the offers log covers.
    const offerRates = [];
    for (const o of offers) {
      if (o.old) continue; // an old screenshot is not today's market
      const fee = num(o.fee), miles = num(o.miles), mins = Number(o.shown) > 0 ? Number(o.shown) : Number(o.base);
      if (!(fee >= 0) || !(miles >= 0) || !(mins > 0)) continue;
      const hours = mins / 60;
      offerRates.push({ at: time(o.at), hours, profit: profit(fee, miles, hours, settings) });
    }
    const since = offerRates.length ? Math.min(...offerRates.map(o => o.at).filter(Number.isFinite)) : Infinity;
    const shiftById = new Map(shifts.map(s => [s.id, s]));
    const taken = [];
    for (const d of deliveries) {
      const start = time(d.acceptedAt), end = time(d.completedAt), fee = num(d.fee), miles = num(d.miles);
      if (!(end > start) || !(fee >= 0) || !(miles >= 0) || end < since) continue;
      const hours = (end - start) / 3600000;
      taken.push({ hours, profit: profit(fee, miles, hours, { ...settings, ...(shiftById.get(d.shiftId)?.settings || {}), ...(d.settings || {}) }) });
    }
    const takenRate = taken.length >= 3 ? weighted(taken) : null, allRate = offerRates.length >= 5 ? weighted(offerRates) : null;
    const picking = takenRate !== null && allRate !== null ? { taken: takenRate, all: allRate, gain: takenRate - allRate } : null;

    // 3. Offers waiting for a shift summary (they only turn into jobs, pay and times once the summary is uploaded).
    const imported = new Set(deliveries.filter(d => d.source === 'summary').map(d => d.shiftId));
    const waiting = offers.filter(o => o.shiftId && !imported.has(o.shiftId) && (active ? o.shiftId === active.id : true)).length;

    // 3b. Time spent at the collection point (from GPS stops at the pickup, or timed waits). Lower is better.
    const waitOf = d => {
      const stop = d.collectionStop;
      if (stop && stop.eligible === true && Number.isFinite(num(stop.minutes)) && stop.minutes >= 0 && stop.minutes <= 90) return Number(stop.minutes);
      const mins = typeof g.deliveryWaitMinutes === 'function' ? g.deliveryWaitMinutes(d) : null;
      return Number.isFinite(mins) && mins >= 0 && mins <= 90 ? mins : null;
    };
    const waited = deliveries.map(d => ({ d, mins: waitOf(d), at: time(d.completedAt) })).filter(w => w.mins !== null && Number.isFinite(w.at)).sort((a, b) => a.at - b.at);
    const mean = list => (list.length ? list.reduce((s, w) => s + w.mins, 0) / list.length : null);
    const byShift = new Map();
    for (const w of waited) { const k = w.d.shiftId || 'none'; (byShift.get(k) || byShift.set(k, []).get(k)).push(w); }
    const shiftPoints = [...byShift.values()].map(list => ({ at: list[0].at, mins: mean(list), jobs: list.length })).sort((a, b) => a.at - b.at).slice(-GRAPH_SHIFTS);
    const pickupWait = {
      jobs: waited.length, points: shiftPoints,
      recent: waited.length >= 3 ? mean(waited.slice(-10)) : null,
      change: waited.length >= 16 ? mean(waited.slice(-10)) - mean(waited.slice(0, 10)) : null,
    };

    // 4. What it has learned (running totals, and what was added in the last week).
    const recentJobs = deliveries.filter(d => time(d.completedAt) >= weekAgo);
    const gps = list => list.filter(d => d.timeSource === 'gps').length;
    const knownPickups = at => places.filter(p => (p.waits || []).filter(w => Number.isFinite(num(w.mins)) && (at === null || time(w.at) <= at)).length >= 3).length;
    let areas = { solid: 0, early: 0, solidBefore: 0 };
    const { areas: Areas, eta } = lib();
    if (Areas) {
      const all = [...shifts, ...(active ? [active] : [])];
      const build = at => Areas.build(deliveries, places, all, { goodPerHour: 15, okPerHour: 12, ...settings }, { range: 'all', now: at }).areas;
      const current = build(now), before = build(new Date(weekAgo));
      areas = { solid: current.filter(a => !a.early).length, early: current.filter(a => a.early).length, solidBefore: before.filter(a => !a.early).length };
    }
    const known = knownPickups(null), seen = places.filter(p => (p.waits || []).length > 0).length;
    const tiles = {
      jobs: { value: deliveries.length, week: recentJobs.length },
      gps: { value: gps(deliveries), week: gps(recentJobs) },
      pickups: { value: known, week: known - knownPickups(weekAgo) },
      areas: { value: areas.solid, week: areas.solid - areas.solidBefore },
    };

    // 5. What it can do for you, with real targets.
    const learned = eta ? eta.learnedOffset(deliveries) : null;
    const withPrediction = deliveries.filter(d => d.etaPrediction && d.etaPrediction.base > 0).length;
    const steps = {
      timing: learned ? { state: 'done', offset: learned.offset, samples: learned.samples } : { state: withPrediction ? 'doing' : 'locked', have: Math.min(withPrediction, 5), need: 5 },
      waits: known > 0 && known === seen ? { state: 'done', known, seen } : { state: seen ? 'doing' : 'locked', known, seen },
      areas: areas.early === 0 && areas.solid > 0 ? { state: 'done', solid: areas.solid } : { state: areas.solid + areas.early ? 'doing' : 'locked', solid: areas.solid, early: areas.early },
    };

    return { hourly, picking, pickupWait, waiting, tiles, steps, empty: !done.length && !deliveries.length && !offers.length };
  }

  return { summarise, profit };
})();
if (typeof module !== 'undefined') module.exports = LearningModel;
