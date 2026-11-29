'use strict';

// Finds pickup and drop-off visits in a stored GPS trace so offers can be matched to jobs afterwards.
// A trace is an array of {at (ms), lat, lng, accuracy (m), speed (m/s)} fixes. Pure functions: no storage or network.
const TrackModel = (() => {
  const metres = (a, b) => {
    const R = 6371000, rad = d => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  const usable = p => p && [p.at, p.lat, p.lng].every(Number.isFinite) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && (!Number.isFinite(p.accuracy) || (p.accuracy >= 0 && p.accuracy <= 50));

  // Every stationary dwell near `centre` in [from, to]. A dwell starts at a slow fix inside `approach` metres, stays within
  // `anchor` metres of that first fix, and ends at the second moving fix, a gap over two minutes, or the end of the window.
  function dwells(points, centre, { from = -Infinity, to = Infinity, approach = 100, anchor = 40, maxSpeed = 1.5, minMs = 0 } = {}) {
    const list = (points || []).filter(usable).filter(p => p.at >= from && p.at <= to).sort((a, b) => a.at - b.at);
    const out = []; let cur = null, moving = 0;
    const close = () => { if (cur && cur.last - cur.arrive >= minMs && cur.samples >= 2) out.push({ arrive: cur.arrive, depart: cur.last, minutes: (cur.last - cur.arrive) / 60000, samples: cur.samples, accuracy: cur.worst, lat: cur.lat, lng: cur.lng }); cur = null; moving = 0; };
    let prev = null;
    for (const p of list) {
      if (cur && p.at - prev > 120000) close();
      prev = p.at;
      const slow = !(p.speed > maxSpeed);
      if (cur) {
        if (slow && metres(cur, p) <= anchor) { cur.last = p.at; cur.samples++; cur.worst = Math.max(cur.worst, p.accuracy || 0); moving = 0; }
        else if (++moving >= 2) close();
        continue;
      }
      if (slow && metres(centre, p) <= approach) cur = { arrive: p.at, last: p.at, samples: 1, worst: p.accuracy || 0, lat: p.lat, lng: p.lng };
    }
    close();
    return out;
  }

  // Did the trace come near `centre` at all, and did it stop there? 'visited' needs a real stop; 'never' means the trace
  // covered the window but never came within `approach`; anything else is 'unsure' (passed by, or no trace to judge by).
  function visit(points, centre, { from, to, approach = 100, anchor = 40, minVisitMs = 30000, coveragePerMinute = 1 } = {}) {
    const inWindow = (points || []).filter(usable).filter(p => p.at >= from && p.at <= to);
    const covered = inWindow.length >= Math.max(5, ((to - from) / 60000) * coveragePerMinute);
    const stops = dwells(inWindow, centre, { from, to, approach, anchor, minMs: minVisitMs });
    if (stops.length) return { state: 'visited', stop: stops.reduce((best, s) => (s.minutes > best.minutes ? s : best)), stops, covered };
    const near = inWindow.some(p => metres(centre, p) <= approach);
    return { state: covered && !near ? 'never' : 'unsure', stop: null, stops: [], covered };
  }

  // One offer's evidence. pickups/drops: [{lat, lng, precise}] centres (precise = a saved branch location, else a postcode centre).
  function analyse({ points, pickups = [], drops = [], from, to }) {
    const pickupVisits = pickups.map(c => visit(points, c, { from, to, approach: c.precise ? 100 : 180 }));
    const visited = pickupVisits.filter(v => v.state === 'visited');
    // "Never went there" is only trusted for precise locations (a branch learned from earlier stops). A postcode centre can sit
    // 100 m or more from the real door, so missing it proves nothing and is reported as unknown.
    const pickupVisit = visited.length ? true : pickups.length && pickups.every((c, i) => c.precise && pickupVisits[i].state === 'never') ? false : null;
    const firstArrive = visited.length ? Math.min(...visited.map(v => v.stop.arrive)) : null;
    const dropVisits = drops.map(c => visit(points, c, { from: firstArrive === null ? from : firstArrive, to, approach: 120, minVisitMs: 15000 }));
    const dropped = dropVisits.filter(v => v.state === 'visited');
    const dropVisit = dropped.length ? true : drops.length && visited.length && dropVisits.every(v => v.state === 'never') ? false : null;
    const pickupStop = visited.length ? visited.reduce((best, v) => (v.stop.minutes > best.stop.minutes ? v : best)).stop : null;
    const lastDrop = dropped.length ? dropped.reduce((latest, v) => (v.stop.depart > latest.stop.depart ? v : latest)).stop : null;
    return { pickupVisit, dropVisit, pickupStop, dropStop: lastDrop, pickupVisits, dropVisits };
  }

  return { metres, dwells, visit, analyse };
})();
if (typeof module !== 'undefined') module.exports = TrackModel;
