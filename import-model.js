'use strict';

// Turns a Just Eat shift summary into saved jobs: matches runs to the offers read during the shift, then fills in
// everything the summary doesn't show (miles, addresses, times, restaurant waits) from the offer and the GPS trace.
// Pure: the caller supplies ids, places, GPS evidence and "now"; nothing is read from or written to storage here.
const ImportModel = (() => {
  const MM = typeof MatchModel !== 'undefined' ? MatchModel : require('./match-model');
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const firstLine = text => String(text || '').split('\n')[0].split(',')[0].trim();
  const pickupName = offer => firstLine(offer.pickup) || offer.pickupName || '';
  const pickups = offer => String(offer.pickup || '').split('\n').map(t => t.trim()).filter(Boolean).map(t => ({ name: firstLine(t), text: t }));
  const minutesLabel = n => Math.round(n * 10) / 10;

  // evidence: { [offerId]: { pickupVisit, dropVisit, pickupStop, dropStop, pickupLocation } } from the GPS trace (may be empty).
  function plan({ runs, offers, evidence = {}, shift, existing = [], places = [], platform, settings, newId, matchPlace }) {
    const done = new Set(existing);
    const fresh = runs.filter(r => r.status.toLowerCase() === 'delivered' && r.amount !== null && !r.ids.some(id => done.has(id)));
    const skipped = runs.length - fresh.length;
    const offerList = offers.map(o => ({ ...o, pickups: pickups(o), pickupName: pickupName(o) }));
    const verdict = MM.match(fresh, offerList, Object.fromEntries(Object.entries(evidence).map(([id, e]) => [id, { pickupVisit: e.pickupVisit, dropVisit: e.dropVisit }])));
    const start = +new Date(shift.start), end = +new Date(shift.end);
    const records = [], waits = [], newPlaces = [], outcomes = {}, used = new Set();
    const known = [...places];

    const build = (run, offer, confidence) => {
      const e = offer ? (evidence[offer.id] || {}) : {};
      const offerAt = offer ? +new Date(offer.at) : null;
      let completedAt, timeSource;
      if (e.dropStop) { completedAt = e.dropStop.depart; timeSource = 'gps'; }
      else if (offer && Number.isFinite(offerAt)) { completedAt = offerAt + (Number(offer.shown) > 0 ? offer.shown : Number(offer.base) > 0 ? offer.base : 25) * 60000; timeSource = 'estimated'; }
      else { completedAt = end; timeSource = 'shift-end'; }
      completedAt = clamp(completedAt, start + 60000, end);
      const name = (offer && pickupName(offer)) || run.restaurant;
      const text = offer ? offer.pickup : '';
      const place = offer && matchPlace ? matchPlace(text.split('\n')[0] || '', known) : null;
      const record = {
        id: newId(), workflowMode: 'simple', source: 'summary', shiftId: shift.id, platformId: platform.id, platformName: platform.name,
        restaurantName: place ? place.name : name, fee: String(run.amount / 100), miles: offer && Number.isFinite(+offer.miles) ? String(offer.miles) : '',
        acceptedAt: offer && Number.isFinite(offerAt) ? new Date(clamp(offerAt, start, end)).toISOString() : new Date(start).toISOString(),
        completedAt: new Date(completedAt).toISOString(), timeSource, summaryIds: run.ids, matchConfidence: confidence,
        ...(place ? { placeId: place.id } : {}), ...(offer ? { offerDetails: { source: 'summary', pickup: offer.pickup, dropoffs: offer.dropoffs || [] } } : {}),
        settings,
      };
      // Prediction vs reality is only learned when the real finish came from GPS (otherwise it is just our own estimate).
      if (timeSource === 'gps' && offer && Number(offer.base) > 0) record.etaPrediction = { base: offer.base, shown: offer.shown ?? offer.base, at: offer.at, source: 'screenshot' };
      // The collection wait comes from the GPS stop at the pickup; a paid run confirms the visit, so shorter dwells count.
      const stop = e.pickupStop;
      if (stop && confidence !== 'low') {
        const mins = minutesLabel(stop.minutes);
        const eligible = stop.samples >= 3 && stop.accuracy <= 35 && mins >= 0.5 && mins <= 60;
        record.collectionStop = { eventId: 'trace-' + offer.id, source: 'gps-trace', minutes: stop.minutes, eligible, arrivedAt: new Date(stop.arrive).toISOString(), departedAt: new Date(stop.depart).toISOString(), accuracy: stop.accuracy, samples: stop.samples };
        if (eligible) {
          let target = place;
          if (!target) {
            const postcode = (text.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/i) || [''])[0].toUpperCase().replace(/\s/g, '').replace(/(\d[A-Z]{2})$/, ' $1');
            if (name && postcode) { target = { id: newId(), name, postcode, area: postcode, note: '', parkType: '', parkLimit: '', ease: '', spot: null, waits: [], loc: { lat: stop.lat, lng: stop.lng }, autoLearned: true }; newPlaces.push(target); known.push(target); }
          }
          if (target) { record.placeId = target.id; waits.push({ placeId: target.id, wait: { orderId: record.id, platformId: platform.id, at: record.collectionStop.departedAt, mins: stop.minutes, source: 'gps-trace' } }); }
        }
      }
      return record;
    };

    for (const m of verdict.matches) { used.add(m.offer.id); outcomes[m.offer.id] = 'accepted'; records.push(build(m.run, m.offer, m.confidence)); }
    for (const run of verdict.unmatchedRuns) records.push(build(run, null, 'none'));
    for (const o of verdict.leftoverOffers) outcomes[o.id] = 'declined';
    return {
      records, waits, newPlaces, outcomes, skipped,
      counts: { runs: fresh.length, matched: verdict.matches.length, unmatched: verdict.unmatchedRuns.length, declined: verdict.leftoverOffers.length, uncertain: verdict.matches.filter(m => m.confidence === 'low').length, gps: records.filter(r => r.timeSource === 'gps').length },
    };
  }

  return { plan };
})();
if (typeof module !== 'undefined') module.exports = ImportModel;
