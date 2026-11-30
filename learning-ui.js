'use strict';

// Settings → How it's learning. One page, three cards; every number comes from LearningModel (data already on the phone).
function renderLearning(view) {
  const L = LearningModel.summarise({ shifts: store.shifts, deliveries: store.deliveries, offers: store.offers, places: store.places, settings: store.settings, active: store.active });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const money2 = n => `£${(Math.round(n * 100) / 100).toFixed(2)}`;
  const signed = n => `${n >= 0 ? '+' : '−'}£${Math.abs(n).toFixed(2)}`;

  // ---- Profit per hour card
  // The graph is plain HTML around a stretched SVG line, so its labels stay a readable size on any screen.
  function chart(points, key = 'hourly', unit = '£', label = 'Profit per hour') {
    const values = points.map(p => p[key]), step = unit === '£' ? 4 : 2, low = Math.floor(Math.min(...values) / step) * step, high = Math.max(low + 2 * step, Math.ceil(Math.max(...values) / step) * step);
    const y = v => 100 * (1 - (v - low) / (high - low));
    const x = i => points.length < 2 ? 50 : 100 * i / (points.length - 1);
    const fmt = v => (unit === '£' ? '£' + Math.round(v) : Math.round(v) + 'm');
    const ticks = [low, (low + high) / 2, high];
    const last = points.length - 1, shortDate = at => (Number.isFinite(at) ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''), latest = unit === '£' ? money2(points[last][key]) : Math.round(points[last][key] * 10) / 10 + ' minutes';
    // Each point is one shift; label up to five of them with the shift's date.
    const every = Math.max(1, Math.ceil((points.length - 1) / 4)), labelled = points.map((_, i) => i).filter(i => (last - i) % every === 0);
    const line = points.map((p, i) => `${x(i).toFixed(2)},${y(p[key]).toFixed(2)}`).join(' ');
    return `<div class="lrn-chart" role="img" aria-label="${label} for your last ${plural(points.length, 'shift')}, latest ${latest}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ticks.map(v => `<line x1="0" x2="100" y1="${y(v).toFixed(2)}" y2="${y(v).toFixed(2)}" class="lrn-grid"/>`).join('')}${points.length > 1 ? `<polyline points="${line}" class="lrn-line"/>` : ''}</svg>
 ${points.map((p, i) => `<span class="lrn-pt" style="left:${x(i).toFixed(2)}%;top:${y(p[key]).toFixed(2)}%" aria-hidden="true"></span>`).join('')}
      ${ticks.map(v => `<span class="lrn-ytick" style="top:${y(v).toFixed(2)}%" aria-hidden="true">${fmt(v)}</span>`).join('')}
      <span class="lrn-dot" style="left:${x(last).toFixed(2)}%;top:${y(points[last][key]).toFixed(2)}%" aria-hidden="true"></span>
      <div class="lrn-xaxis" aria-hidden="true">${labelled.map(i => `<span style="left:${x(i).toFixed(2)}%">${shortDate(points[i].at)}</span>`).join('')}</div></div>`;
  }
  const h = L.hourly;
  const hero = h.shifts
    ? `<div class="muted small">Your profit per hour · last ${plural(Math.min(h.shifts, 5), 'shift')}</div>
       <div class="lrn-big">${money2(h.recent)}<small> /hr</small></div>
       ${h.change === null ? `<p class="muted small">Your trend appears after ${6 - h.shifts > 0 ? plural(6 - h.shifts, 'more shift') : 'your next shift'}.</p>` : `<p class="lrn-delta ${h.change >= 0 ? 'up' : 'down'}">${h.change >= 0 ? '▲ Up' : '▼ Down'} ${money2(Math.abs(h.change))}/hr since your first 5 shifts</p>`}
       ${chart(h.points)}<p class="muted small">Each point is one shift.</p>`
    : `<div class="muted small">Your profit per hour</div><p class="lrn-empty">Finish a shift and upload your Just Eat summary to start your graph.</p>`;
  const picking = L.picking
    ? `<p class="lrn-impact"><b class="${L.picking.gain >= 0 ? 'up' : 'down'}">${signed(L.picking.gain)}/hr</b> from choosing offers<br><small>Jobs you took averaged ${money2(L.picking.taken)}/hr; every offer you checked ${money2(L.picking.all)}/hr</small></p>`
    : '';
  const waiting = L.waiting
    ? `<p class="lrn-pending" id="lrn-pending"><span aria-hidden="true">!</span>${plural(L.waiting, 'offer')} checked. Upload your Just Eat summary when the shift ends to add ${L.waiting === 1 ? 'it' : 'them'} here.</p>`
    : '';

  // ---- Time at the pickup (lower is better)
  const P = L.pickupWait;
  const pickup = P.recent !== null
    ? `<section class="card" id="lrn-pickup"><div class="muted small">Time waiting at pickups · last ${Math.min(P.jobs, 10)} jobs</div>
        <div class="lrn-big">${(Math.round(P.recent * 10) / 10).toFixed(1)}<small> min per job</small></div>
        ${P.change === null ? `<p class="muted small">Your trend appears after ${plural(16 - P.jobs, 'more timed job')}.</p>` : `<p class="lrn-delta ${P.change <= 0 ? 'up' : 'down'}">${P.change <= 0 ? '▼ Down' : '▲ Up'} ${(Math.round(Math.abs(P.change) * 10) / 10).toFixed(1)} min since your first 10 jobs</p>`}
        ${P.points.length > 1 ? chart(P.points, 'mins', 'm', 'Minutes waiting at pickups') : ''}
        <p class="muted small">Each point is one shift: the average wait across all its jobs. Lower is better.</p></section>`
    : '';

  // ---- Tiles
  const tile = (t, title, meaning) => `<div class="lrn-tile"><div class="lrn-num">${t.value}</div><div class="lrn-title">${title}</div><div class="lrn-mean">${meaning}</div>${t.week > 0 ? `<div class="lrn-up">▲ +${t.week} this week</div>` : ''}</div>`;
  const T = L.tiles;

  // ---- Steps
  const S = L.steps;
  const step = (state, icon, title, text, progress) => `<div class="lrn-step ${state}"><div class="lrn-dotc" aria-hidden="true">${icon}</div><div><div class="lrn-st">${title}</div><div class="lrn-sd">${text}</div>${progress ? `<div class="lrn-bar" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.pct}"><i style="width:${progress.pct}%"></i></div><div class="lrn-pl">${progress.label}</div>` : ''}</div></div>`;
  const marks = { done: '✓', doing: '•', locked: '🔒' };
  const timing = S.timing.state === 'done'
    ? step('done', marks.done, 'Corrects Just Eat’s timing', S.timing.offset === 0 ? 'Their times look about right for you.' : `Adds ${S.timing.offset > 0 ? '+' : '−'}${Math.abs(S.timing.offset)} min to their estimates${S.timing.offset > 0 ? ', because they’re usually optimistic' : ''}.`)
    : step(S.timing.state, marks[S.timing.state], 'Corrects Just Eat’s timing', 'Learns how far off their times are for you, then adjusts them.', { pct: Math.round(S.timing.have / S.timing.need * 100), label: `${S.timing.have} of ${S.timing.need} GPS-checked jobs` });
  const waits = S.waits.state === 'done'
    ? step('done', marks.done, 'Knows each pickup’s wait', `Adds the usual queue time to your rate at all ${plural(S.waits.known, 'pickup')}.`)
    : step(S.waits.state, marks[S.waits.state], 'Knows each pickup’s wait', 'Adds the usual queue time to the rate.', S.waits.seen ? { pct: Math.round(S.waits.known / S.waits.seen * 100), label: `${plural(S.waits.seen - S.waits.known, 'pickup')} to go · 3 timed visits each` } : null);
  const areas = S.areas.state === 'done'
    ? step('done', marks.done, 'Shows your best areas', 'Coloured circles on the map show where profit per hour is highest.')
    : step(S.areas.state, marks[S.areas.state], 'Shows your best areas', 'Coloured circles on the map show where profit per hour is highest.', S.areas.solid + S.areas.early ? { pct: Math.round(S.areas.solid / (S.areas.solid + S.areas.early) * 100), label: `${plural(S.areas.early, 'area')} to go · 3 jobs in each` } : null);

  view.innerHTML = `<a class="btn link" href="#settings">← Settings</a>
    <h2>How it’s learning</h2>
    <section class="card lrn-hero">${hero}${waiting}${picking}</section>
    ${pickup}
    <section class="card"><h3 class="lrn-h3">What it has learned</h3><div class="lrn-tiles">
      ${tile(T.jobs, 'Jobs', 'recorded from your shifts')}${tile(T.gps, 'GPS-checked', 'jobs with real times, not guesses')}${tile(T.pickups, 'Pickups', 'with a known wait time')}${tile(T.areas, 'Map areas', 'with 3+ jobs, drawn solid')}
    </div></section>
    <section class="card"><h3 class="lrn-h3">What it can do for you</h3><div class="lrn-steps">${timing}${waits}${areas}</div></section>
    <p class="muted small center">Updates after each shift, when you upload your Just Eat summary.</p>`;
}
