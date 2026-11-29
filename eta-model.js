'use strict';

// Total job time from Just Eat's own "Arrive at" estimates on an offer screenshot.
// Pure arithmetic: no location, network or credentials. Times are minutes after midnight.
const ETAModel = (() => {
  const DAY = 1440;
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
    if (untilFirst > 120 || untilFirst < -15) return null;
    const toFirst = Math.max(0, untilFirst), span = last - first, handover = Math.max(0, Number(handoverMins) || 0);
    const minutes = toFirst + span + handover;
    if (!(minutes > 0) || minutes > 360) return null;
    return { minutes, toFirst, span, handover, stops: times.length, firstLabel: clockLabel(first), lastLabel: clockLabel(last),
      source: fromScreenshot !== undefined ? 'screenshot' : 'phone' };
  }
  return { estimate, clockLabel };
})();
if (typeof module !== 'undefined') module.exports = ETAModel;
