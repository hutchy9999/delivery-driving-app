'use strict';

// Total job time from Just Eat's own "Arrive at" estimates on an offer screenshot.
// Pure arithmetic: no location, network or credentials. Times are minutes after midnight.
const ETAModel = (() => {
  const DAY = 1440, DRIVE_TO_FIRST = 5; // minutes, assumed when the real time to the first pickup is unknown
  const wrap = value => ((value % DAY) + DAY) % DAY;
  // Minutes from `ref` to `target`, as a signed value in (-720, 720].
  const signed = (target, ref) => { const d = wrap(target - ref); return d > DAY / 2 ? d - DAY : d; };

  function clockLabel(minutes) {
    const m = wrap(Math.round(minutes)), hour = Math.floor(m / 60), minute = m % 60;
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  // arrivals: Just Eat's ETA for every stop, in order. clocks: clock-like text found on the screenshot (status bar).
  // Returns null when the times cannot be trusted (misread, out of order, or a screenshot that is no longer current).
  function estimate({ arrivals, clocks = [], now = new Date(), handoverMins = 0 }) {
    if (!Array.isArray(arrivals) || arrivals.length < 2 || arrivals.length > 12 || !arrivals.every(Number.isFinite)) return null;
    const times = [];
    for (const arrival of arrivals) {
      let t = arrival;
      if (times.length) { while (t < times[times.length - 1]) t += DAY; if (t - times[times.length - 1] > 120) return null; }
      times.push(t);
    }
    const first = times[0], last = times[times.length - 1];
    // Prefer the time the screenshot was taken (status bar); otherwise the phone's clock now.
    const fromScreenshot = clocks.find(c => Number.isFinite(c) && signed(first, c) >= 0 && signed(first, c) <= 90);
    const ref = fromScreenshot ?? now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const untilFirst = signed(first, ref);
    // A screenshot from long ago, or one whose first stop is already well past, is not a live offer.
    const span = last - first, handover = Math.max(0, Number(handoverMins) || 0);
    if (untilFirst > 120 || untilFirst < -15) {
      // The screenshot's time is covered or not current, so when it was taken is unknown. Still use Just Eat's gaps between the stops
      // (pickup to last drop-off) plus a typical drive to the first pickup, so there is a usable figure.
      const minutes = DRIVE_TO_FIRST + span + handover;
      if (!(minutes > 0) || minutes > 360) return null;
      return { minutes, toFirst: DRIVE_TO_FIRST, span, handover, stops: times.length, firstLabel: clockLabel(first), lastLabel: clockLabel(last), ref: null, source: 'stops' };
    }
    const toFirst = Math.max(0, untilFirst);
    const minutes = toFirst + span + handover;
    if (!(minutes > 0) || minutes > 360) return null;
    return { minutes, toFirst, span, handover, stops: times.length, firstLabel: clockLabel(first), lastLabel: clockLabel(last),
      ref: wrap(ref), source: fromScreenshot !== undefined ? 'screenshot' : 'phone' };
  }

  // The moment (ms since epoch) that a minutes-after-midnight reference means, taking the day nearest to `now`.
  function timeAt(refMinutes, now = new Date()) {
    const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
    let t = +midnight + refMinutes * 60000;
    if (t > +now + 12 * 3600000) t -= 86400000; else if (t < +now - 12 * 3600000) t += 86400000;
    return t;
  }

  // Just Eat's times tend to be optimistic (they don't know the kitchen). Each accepted job records the ETA-based prediction
  // (etaPrediction.base, made at etaPrediction.at); once enough jobs are finished, the typical shortfall is added to new estimates.
  const LEARN_MIN_JOBS = 5, LEARN_RECENT = 30, LEARN_MIN = -5, LEARN_MAX = 25;
  function learnedOffset(deliveries) {
    const errors = [];
    for (const d of Array.isArray(deliveries) ? deliveries : []) {
      const p = d && d.etaPrediction;
      if (!p || !(p.base > 0)) continue;
      const start = +new Date(p.at), end = +new Date(d.completedAt);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      const actual = (end - start) / 60000;
      // Skip jobs where Finish was forgotten (very long) or tapped immediately (very short).
      if (actual < 3 || actual > 180 || actual > p.base * 3 + 30) continue;
      errors.push(actual - p.base);
    }
    const recent = errors.slice(-LEARN_RECENT);
    if (recent.length < LEARN_MIN_JOBS) return null;
    const sorted = [...recent].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { offset: Math.min(LEARN_MAX, Math.max(LEARN_MIN, Math.round(median * 2) / 2)), samples: recent.length };
  }
  return { estimate, clockLabel, timeAt, learnedOffset };
})();
if (typeof module !== 'undefined') module.exports = ETAModel;
