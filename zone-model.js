'use strict';

// "Your zone": the area you work in (traced from the Just Eat zone map). Used to draw it on the Areas map and to say how far
// a job's last drop-off leaves you from it. Pure functions: no network, storage or DOM.
const ZoneModel = (() => {
  // [lat, lng] corners, clockwise. Approximate (traced by eye); it only needs to be roughly right.
  const DEFAULT = [[53.5334, -2.2657], [53.5295, -2.2219], [53.5282, -2.205], [53.517, -2.1875], [53.5122, -2.1699], [53.519, -2.1071], [53.5091, -2.1013],
    [53.4909, -2.1426], [53.4808, -2.1356], [53.4729, -2.1289], [53.4634, -2.1283], [53.4601, -2.1354], [53.4586, -2.153], [53.4644, -2.1887], [53.4809, -2.2099],
    [53.4871, -2.2208], [53.5048, -2.2953], [53.5125, -2.2775], [53.5184, -2.2864], [53.5227, -2.2885], [53.5255, -2.2711]];
  const M_PER_DEG = 111195, MILE = 1609.344, ROAD_FACTOR = 1.3, NEAR_MILES = 0.25;
  const valid = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

  function contains(point, poly = DEFAULT) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [yi, xi] = poly[i], [yj, xj] = poly[j];
      if ((yi > point.lat) !== (yj > point.lat) && point.lng < (xj - xi) * (point.lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // Straight-line miles from a point to the nearest edge of the zone (0 inside).
  function milesOutside(point, poly = DEFAULT) {
    if (!valid(point) || poly.length < 3) return null;
    if (contains(point, poly)) return 0;
    const kx = Math.cos(point.lat * Math.PI / 180) * M_PER_DEG, ky = M_PER_DEG;
    let best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = (poly[j][1] - point.lng) * kx, ay = (poly[j][0] - point.lat) * ky, bx = (poly[i][1] - point.lng) * kx, by = (poly[i][0] - point.lat) * ky;
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best / MILE;
  }

  // The note for the offer result: null when the last drop-off is in (or right next to) the zone.
  function note(point, { poly = DEFAULT, mph = 15 } = {}) {
    const miles = milesOutside(point, poly);
    if (miles === null || miles < NEAR_MILES) return null;
    const speed = Number(mph) > 0 ? Number(mph) : 15, mins = Math.max(1, Math.round(miles * ROAD_FACTOR / speed * 60));
    return { miles, mins, text: `Ends ${(Math.round(miles * 10) / 10).toFixed(1)} mi outside your zone · ~${mins} min back` };
  }

  // Rough position of an address from its postcode, fully offline: the postcode's sector centre (about half a mile), else its district.
  // Returns null for anything outside the table. Nothing about the address leaves the phone.
  function centreOf(text) {
    const table = typeof PostcodeCentres !== 'undefined' ? PostcodeCentres : (typeof require === 'function' ? require('./postcode-centres') : null);
    const match = table && String(text || '').toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s?(\d)[A-Z]{2}\b/);
    if (!match) return null;
    const hit = table.sectors[`${match[1]} ${match[2]}`] || table.districts[match[1]];
    return hit ? { lat: hit[0], lng: hit[1] } : null;
  }

  return { DEFAULT, contains, milesOutside, note, centreOf };
})();
if (typeof module !== 'undefined') module.exports = ZoneModel;
