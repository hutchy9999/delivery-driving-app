'use strict';

// ---------- Storage ----------

const KEYS = { settings: 'sp.settings', shifts: 'sp.shifts', deliveries: 'sp.deliveries', active: 'sp.active', places: 'sp.places', order: 'sp.order', area: 'sp.area', lastBackup: 'sp.lastBackup', platforms: 'sp.platforms', platform: 'sp.platform', offers: 'sp.offers' };

const DEFAULT_PLATFORMS = [{ id: 'just-eat', name: 'Just Eat' }, { id: 'deliveroo', name: 'Deliveroo' }];

function normalisePlatforms(value) {
  const result = DEFAULT_PLATFORMS.map((p) => ({ ...p }));
  for (const p of Array.isArray(value) ? value : []) {
    if (!p || typeof p.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(p.id) || p.id === 'all' || typeof p.name !== 'string') continue;
    const name = p.name.trim().slice(0, 40);
    if (!name || name.toLowerCase() === 'all' || result.some((x) => x.id === p.id || x.name.toLowerCase() === name.toLowerCase())) continue;
    result.push({ id: p.id, name });
  }
  return result;
}

const DEFAULT_SETTINGS = {
  fuelPrice: 1.40,      // £ per litre
  mpg: 45,              // UK MPG
  maintPence: 5,        // pence per mile (tyres, servicing, wear)
  insurancePerHour: 1.16, // £ per hour on shift (pay-as-you-go, e.g. Zego)
  goodPerHour: 12,      // order calculator: £/hr from which an order is worth taking
  okPerHour: 10,        // order calculator: £/hr from which an order is borderline
  townMph: 15,          // order calculator: average speed to estimate minutes
  stopMins: 8,          // order calculator: restaurant wait, parking, handover (restaurant not timed yet)
  handoverMins: 3,      // order calculator: parking and handover, added to a restaurant's average wait
};

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
}

const store = {
  get settings() { return { ...DEFAULT_SETTINGS, ...load(KEYS.settings, {}) }; },
  set settings(v) { save(KEYS.settings, v); },
  get hasSettings() { return localStorage.getItem(KEYS.settings) !== null; },
  get shifts() { return load(KEYS.shifts, []); },
  set shifts(v) { save(KEYS.shifts, v); },
  get deliveries() { return load(KEYS.deliveries, []); },
  set deliveries(v) { save(KEYS.deliveries, v); },
  get offers() { return load(KEYS.offers, []); },
  set offers(v) { save(KEYS.offers, v); },
  get active() { return load(KEYS.active, null); },
  set active(v) { save(KEYS.active, v); },
  get places() { return load(KEYS.places, []); },
  set places(v) { save(KEYS.places, v); },
  get order() { return { ...EMPTY_ORDER, ...load(KEYS.order, {}) }; },
  get area() { return load(KEYS.area, null) || DEFAULT_AREA; },
  set area(v) { save(KEYS.area, v); },
  set order(v) { save(KEYS.order, v); },
  get lastBackup() { return load(KEYS.lastBackup, null); },
  set lastBackup(v) { save(KEYS.lastBackup, v); },
  get platforms() { return normalisePlatforms(load(KEYS.platforms, [])); },
  set platforms(v) { save(KEYS.platforms, normalisePlatforms(v)); },
  get platform() {
    const id = load(KEYS.platform, 'just-eat');
    if (id === 'all') return load('sp.providerSettings', false) ? 'all' : 'just-eat';
    return store.platforms.some((p) => p.id === id) ? id : 'just-eat';
  },
  set platform(v) { save(KEYS.platform, v); save('sp.providerSettings', true); },
  get chartRange() { return load('sp.chartRange', 'today') === 'fortnight' ? 'fortnight' : 'today'; },
  set chartRange(v) { save('sp.chartRange', v); },
};

// ---------- Formatting ----------

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const money = (n) => gbp.format(n || 0);
const num = (n, dp = 1) => (n || 0).toLocaleString('en-GB', { maximumFractionDigits: dp });

function duration(hours) {
  const mins = Math.round(hours * 60);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

function dateLabel(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function timeLabel(iso) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

// Value for <input type="datetime-local"> in local time.
function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function startOfWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const $ = (sel, root = document) => root.querySelector(sel);

function toast(msg, action) {
  const el = $('#toast');
  el.textContent = msg;
  if (action) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'toast-action'; button.textContent = action.label;
    button.onclick = () => { clearTimeout(toast.t); el.hidden = true; action.run(); };
    el.appendChild(button);
  }
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, action ? 7000 : 2500);
}

// A native-style confirmation (replaces the browser's "localhost says" box). The first sentence becomes the title.
// Resolves true on the confirm button, false on Cancel, Esc or the Android back button.
function confirmDialog(message, { ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const text = String(message), cut = text.search(/[?.!](\s|$)/), title = cut > 0 ? text.slice(0, cut + 1) : text, body = cut > 0 ? text.slice(cut + 1).trim() : '';
    const dialog = document.createElement('dialog');
    dialog.className = 'app-dialog'; dialog.dataset.appDialog = '';
    dialog.setAttribute('aria-labelledby', 'app-dialog-title');
    dialog.innerHTML = `<h2 id="app-dialog-title">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}
      <div class="dialog-actions"><button type="button" data-dialog-cancel>${esc(cancel)}</button><button type="button" data-dialog-confirm class="${danger ? 'danger' : ''}">${esc(ok)}</button></div>`;
    const finish = (value) => { dialog.close(); dialog.remove(); try { previous?.focus?.(); } catch {} resolve(value); };
    dialog.querySelector('[data-dialog-confirm]').onclick = () => finish(true);
    dialog.querySelector('[data-dialog-cancel]').onclick = () => finish(false);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('[data-dialog-cancel]').focus();
  });
}

const PIN_ICON = '<svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

const LONG_SHIFT_HOURS = 12;

const hoursSince = (iso) => (Date.now() - new Date(iso)) / 3600000;

// One foreground-only, bounded capture. This is a completion point, not a route.

// ---------- Breaks ----------
// A shift can have breaks (lunch etc.): { start, end } periods, the last one open (end null) while on a break.
// Time on a break is not counted in hours, insurance or £/hr.
const isOnBreak = (shift) => !!shift?.breaks?.length && !shift.breaks[shift.breaks.length - 1].end;
const closeBreaks = (breaks, atIso) => (Array.isArray(breaks) ? breaks : []).map((b) => (b.end ? b : { ...b, end: atIso }));
function startBreak() {
  const active = store.active;
  if (!active || isOnBreak(active)) return;
  store.active = { ...active, breaks: [...(active.breaks || []), { start: new Date().toISOString(), end: null }] };
  render();
}
function endBreak() {
  const active = store.active;
  if (!active || !isOnBreak(active)) return;
  const breaks = [...active.breaks];
  breaks[breaks.length - 1] = { ...breaks[breaks.length - 1], end: new Date().toISOString() };
  store.active = { ...active, breaks };
  render();
}

function longShiftNote(active) {
  const h = hoursSince(active.start);
  return h >= LONG_SHIFT_HOURS
    ? `<p class="warn-note">⚠️ This shift has been running for ${duration(h)}. If you forgot to end it, change the <b>Finished</b> time when you end it.</p>`
    : '';
}

function profitClass(n) {
  return n < 0 ? 'neg' : 'pos';
}









// ---------- Routing (hash based, so the Android back button works) ----------

let timer = null;
let offerScreenshotCancel = null;
let disposeOfferTraffic = null;

// Screen titles and where the back arrow leads. Screens without a parent are the four main tabs.
const SCREENS = {
  '': { title: 'Shift' }, home: { title: 'Shift' }, order: { title: 'Offer' }, areas: { title: 'Pickup areas' }, history: { title: 'History' },
  settings: { title: 'Settings', parent: '#home' }, learning: { title: 'How it’s learning', parent: '#settings' },
  end: { title: 'End shift', parent: '#home' }, add: { title: 'Add a past shift', parent: '#history' }, edit: { title: 'Edit shift', parent: '#history' },
  shift: { title: 'Shift review', parent: '#history' },
};

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function render() {
  window.Diagnostics?.rendered();
  if(window.NativeTracking)setTimeout(()=>window.NativeTracking.sync(),0);
  if (disposeOfferTraffic) { disposeOfferTraffic(); disposeOfferTraffic = null; }
  if (disposeAreas) { disposeAreas(); disposeAreas = null; }
  if (offerScreenshotCancel) { offerScreenshotCancel(); offerScreenshotCancel = null; }
  clearInterval(timer);
  window.scrollTo(0, 0);
  const [route, id] = location.hash.slice(1).split('/');
  const view = $('#view');
  const tab = { order: 'order', areas: 'places', history: 'history', shift: 'history', edit: 'history', add: 'history', settings: 'settings', learning: 'settings' }[route] || 'home';
  document.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('#gear').classList.toggle('active', tab === 'settings');
  // App bar: the screen's own title; a back arrow (to its parent screen) instead of the Settings cog on inner screens.
  const screen = SCREENS[route] || SCREENS[''];
  $('#title').textContent = screen.title;
  const back = $('#nav-back');
  back.hidden = !screen.parent;
  back.dataset.parent = screen.parent || '';
  $('#gear').hidden = !!screen.parent;
  document.title = screen.title === 'Shift' ? 'Shift Profit' : screen.title + ' · Shift Profit';

  switch (route) {
    case 'end': return renderShiftForm(view, 'end');
    case 'add': return renderShiftForm(view, 'add');
    case 'edit': return renderShiftForm(view, 'edit', id);
    case 'shift': return renderShift(view, id);
    case 'order': return renderOrder(view);
    case 'areas': return renderAreas(view);
    case 'history': return renderHistory(view);
    case 'learning': return renderLearning(view);
    case 'settings': return renderSettings(view);
    default: return renderHome(view);
  }
}

window.addEventListener('hashchange', render);
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => go('#' + (b.dataset.route || b.dataset.tab))));
$('#gear').addEventListener('click', () => go('#settings'));
$('#nav-back').addEventListener('click', () => go($('#nav-back').dataset.parent || '#home'));

// ---------- Interactive profit charts ----------

const CHART_DAYS = 14;
const CH = 180, CL = 46, CR = 14, CT = 12, CB = 30;
let CW = 340;
let chartSelection = null;
let chartDragging = false;
const chartWidth = () => Math.max(200, Math.round(Math.min(window.innerWidth, 560) - 66));
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function dailyTotals(shifts) {
  const days = [];
  const byKey = new Map();
  for (let i = CHART_DAYS - 1; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const day = { date: d, key: toLocalInput(d).slice(0, 10), worked: false, profit: 0, fuel: 0, hours: 0, estimated: false };
    days.push(day); byKey.set(day.key, day);
  }
  for (const s of shifts) {
    const day = byKey.get(toLocalInput(s.start).slice(0, 10));
    if (!day) continue;
    const r = calcShift(s);
    day.worked = true; day.profit += r.profit; day.fuel += r.fuel; day.hours += r.hours;
  }
  const active = store.active;
  if (active && !shifts.some((s) => active.id && s.id === active.id)) {
    const day = byKey.get(toLocalInput(active.start).slice(0, 10));
    const points = profitTimeline([], store.deliveries, active, store.settings);
    if (day && points.length) {
      const latest = points[points.length - 1];
      day.worked = true; day.profit += latest.profit; day.estimated = true;
      day.hours += workedHours(active, Date.now());
    }
  }
  return days;
}

function niceStep(range) {
  const rough = Math.max(range, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].find((n) => n * power >= rough) * power;
}

function profitChartModel(range = store.chartRange) {
  if (range === 'fortnight') {
    const days = dailyTotals(store.shifts);
    const worked = days.filter((d) => d.worked);
    return { range, points: days.map((d, i) => ({ ...d, at: +d.date, xValue: i, label: dateLabel(d.date), earnings: null, vehicle: null, insurance: null })),
      total: worked.reduce((sum, d) => sum + d.profit, 0), estimated: worked.some((d) => d.estimated), hasData: worked.length > 0,
      hours: worked.reduce((sum, d) => sum + d.hours, 0), count: worked.length, xMin: 0, xMax: CHART_DAYS - 1 };
  }
  const todayKey = toLocalInput(new Date()).slice(0, 10);
  const shifts = store.shifts.filter((s) => toLocalInput(s.start).slice(0, 10) === todayKey);
  const points = profitTimeline(shifts, store.deliveries, store.active, store.settings).map((p) => ({ ...p, xValue: p.at, worked: true }));
  const last = points[points.length - 1];
  const firstAt = points.length ? points[0].at : new Date().setMinutes(0, 0, 0);
  const lastAt = last ? last.at : firstAt + 3600000;
  return { range, points, total: last?.profit || 0, estimated: !!last?.estimated, incomplete: !!last?.incomplete,
    hasData: points.length > 0, xMin: firstAt, xMax: Math.max(lastAt, firstAt + 60000) };
}

function chartCard() {
  const model = profitChartModel();
  const periodButtons = `<div class="chart-tabs" role="group" aria-label="Profit graph period">
    <button class="btn" type="button" data-chart-range="today" aria-pressed="${model.range === 'today'}">Today</button>
    <button class="btn" type="button" data-chart-range="fortnight" aria-pressed="${model.range === 'fortnight'}">Last 2 weeks</button>
  </div>`;
  CW = chartWidth();
  const { points } = model;
  const values = points.map((p) => p.profit);
  const range = Math.max(0, ...values) - Math.min(0, ...values);
  const step = model.hasData && range > 0 ? niceStep(range) : 25;
  const yMin = Math.floor(Math.min(0, ...values) / step) * step;
  const yMax = Math.max(yMin + step, Math.ceil(Math.max(0, ...values) / step) * step, range === 0 ? 100 : 0);
  const x = (value) => CL + (value - model.xMin) / (model.xMax - model.xMin) * (CW - CL - CR);
  const y = (value) => CT + (yMax - value) / (yMax - yMin) * (CH - CT - CB);
  let grid = '';
  for (let value = yMin; value <= yMax + step / 100; value += step) {
    grid += `<line class="${Math.abs(value) < step / 100 ? 'zero' : 'grid'}" x1="${CL}" x2="${CW - CR}" y1="${y(value)}" y2="${y(value)}"/>
      <text class="axis" x="${CL - 7}" y="${y(value) + 4}" text-anchor="end">${money(value).replace('.00', '')}</text>`;
  }
  let labels = '';
  const ticks = CW < 280 ? 3 : 4;
  for (let i = 0; i < ticks; i++) {
    const value = model.xMin + i / (ticks - 1) * (model.xMax - model.xMin);
    const label = model.range === 'today' ? timeLabel(value) : shortDate(points[Math.round(value)].date);
    labels += `<text class="axis" x="${x(value)}" y="${CH - 8}" text-anchor="${i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle'}">${label}</text>`;
  }
  const coordinates = points.map((p) => `${x(p.xValue)},${y(p.profit)}`).join(' ');
  const trace = model.hasData ? `<defs><linearGradient id="profit-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".18"/><stop offset="100%" stop-color="var(--accent)" stop-opacity=".02"/></linearGradient></defs>
    <polygon class="profit-area" points="${x(points[0].xValue)},${y(0)} ${coordinates} ${x(points[points.length - 1].xValue)},${y(0)}"/>
    <polyline class="profit-line" points="${coordinates}"/>
    ${points.map((p, i) => p.worked ? `<circle class="dot${p.estimated ? ' estimated-dot' : ''}" data-point="${i}" cx="${x(p.xValue)}" cy="${y(p.profit)}" r="4"/>` : '').join('')}`
    : `<text class="axis" x="${(CL + CW - CR) / 2}" y="${CH / 2}" text-anchor="middle">${model.range === 'today' ? 'Start a shift' : 'No shifts yet'}</text>`;
  const active = store.active;
  const overnight = active && toLocalInput(active.start).slice(0, 10) !== toLocalInput(new Date()).slice(0, 10);
  return `<section class="card chart profit-chart" id="chart">
    ${periodButtons}
    <div class="chart-heading"><h2>Profit before tax</h2><span class="chart-estimate">${!model.hasData ? 'No activity yet' : model.estimated ? 'Estimated live' : 'Saved totals'}</span></div>
    ${model.range === 'fortnight' ? `<div class="chart-headline"><div class="chart-total ${model.total < 0 ? 'neg' : ''}">${money(model.total)} <small>period total</small></div><div><b>${model.count} days</b><small>worked / 14 days</small></div></div>` : ''}
    <p class="muted small chart-status">All platforms${!model.hasData ? (model.range === 'fortnight' ? ' · No shifts in the last 2 weeks' : '') : ' · after ' + (model.estimated ? 'estimated expenses' : 'fuel, maintenance and insurance')}</p>
    <svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${model.range === 'today' ? 'Cumulative profit by time' : 'Daily profit for the last 2 weeks'}. ${money(model.total)} ${model.estimated ? 'estimated ' : ''}profit before tax. Tap or drag to explore points.">
      ${grid}${labels}${trace}
      <line class="cross" id="cross" x1="0" x2="0" y1="${CT}" y2="${CH - CB}" visibility="hidden"/>
      <circle class="chart-marker" id="chart-marker" cx="0" cy="0" r="7" visibility="hidden"/>
    </svg>
    <p class="muted small chart-x-title">${model.range === 'today' ? 'Time' : 'Date'}</p>
    ${model.hasData ? `<div class="chart-tools">
      <button type="button" class="btn chart-step" id="chart-previous" aria-label="Previous profit point"${!model.hasData ? ' disabled' : ''}>‹</button>
      <div class="chart-readout" id="chart-info" aria-live="polite">Your profit appears here as you record work.</div>
      <button type="button" class="btn chart-step" id="chart-next" aria-label="Next profit point"${!model.hasData ? ' disabled' : ''}>›</button>
    </div>
    <p class="muted small chart-position" id="chart-position">Tap or slide across the graph</p>` : ''}
    ${model.range === 'fortnight' ? `<div class="row3"><div><b>${model.count}</b><small>days worked</small></div><div><b>${duration(model.hours)}</b><small>shift hours</small></div><div><b>${money(model.count ? model.total / model.count : 0)}</b><small>avg profit / day</small></div></div>` : ''}
    ${model.hasData ? `<details class="chart-method"><summary>How this is estimated</summary><p class="muted small">${model.range === 'today'
      ? 'Live estimates use completed offer fees and miles, plus insurance for all elapsed shift time. Unrecorded travel is not included. Saved shift totals reconcile to final earnings and mileage; between-job costs are estimated.'
      : 'Daily totals are grouped by shift start date. Any shift still running is estimated.'} Costs use your configured fuel, maintenance and insurance allowances, before tax; depreciation is not included.</p></details>` : ''}
    ${model.incomplete ? '<p class="warn-note small">Missing offer fees or mileage: live profit is incomplete.</p>' : ''}${overnight && model.range === 'today' ? '<p class="muted small">Includes the current overnight shift from its start.</p>' : ''}
  </section>`;
}

function bindChart() {
  chartDragging = false;
  document.querySelectorAll('[data-chart-range]').forEach((button) => {
    button.onclick = () => {
      const range = button.dataset.chartRange;
      store.chartRange = range; chartSelection = null; refreshChart(true);
      $(`[data-chart-range="${range}"]`).focus({ preventScroll: true });
    };
  });
  const model = profitChartModel();
  const svg = $('#chart svg');
  if (!svg || !model.hasData) return;
  const points = model.points;
  const x = (p) => CL + (p.xValue - model.xMin) / (model.xMax - model.xMin) * (CW - CL - CR);
  const values = points.map((p) => p.profit);
  const range = Math.max(0, ...values) - Math.min(0, ...values);
  const step = model.hasData && range > 0 ? niceStep(range) : 25;
  const yMin = Math.floor(Math.min(0, ...values) / step) * step;
  const yMax = Math.max(yMin + step, Math.ceil(Math.max(0, ...values) / step) * step, range === 0 ? 100 : 0);
  const y = (p) => CT + (yMax - p.profit) / (yMax - yMin) * (CH - CT - CB);
  let at = Math.max(0, points.findIndex((p) => chartSelection && p.key === chartSelection.key && model.range === chartSelection.range));
  if (!chartSelection || chartSelection.range !== model.range || !points.some((p) => p.key === chartSelection.key)) at = Math.max(0, points.length - 1);
  const select = (index) => {
    if (!model.hasData) return;
    at = Math.max(0, Math.min(points.length - 1, index));
    const p = points[at];
    chartSelection = { range: model.range, key: p.key };
    const cx = x(p);
    $('#cross').setAttribute('x1', cx); $('#cross').setAttribute('x2', cx); $('#cross').setAttribute('visibility', 'visible');
    const marker = $('#chart-marker');
    marker.setAttribute('cx', cx); marker.setAttribute('cy', y(p)); marker.setAttribute('visibility', 'visible');
    $('#chart-info').innerHTML = model.range === 'today'
      ? `<span>${timeLabel(p.at)} · ${esc(p.label)}</span><b>${money(p.profit)} <small>${p.estimated ? 'estimated ' : ''}profit</small></b>`
      : `<span>${dateLabel(p.date)}${p.worked ? ' · ' + duration(p.hours) : ''}</span><b>${p.worked ? money(p.profit) + ` <small>${p.estimated ? 'estimated ' : ''}profit</small>` : 'No shift'}</b>`;
    $('#chart-position').textContent = model.range === 'today' ? `${money(p.earnings)} fees/earnings − ${money(p.costs)} ${p.estimated ? 'estimated ' : ''}costs` : `${at + 1} of ${points.length} days · tap or slide to explore`;
    $('#chart-previous').disabled = at === 0;
    $('#chart-next').disabled = at === points.length - 1;
  };
  const pick = (event) => {
    const box = svg.getBoundingClientRect();
    const target = (event.clientX - box.left) / box.width * CW;
    let nearest = 0;
    points.forEach((point, index) => { if (Math.abs(x(point) - target) <= Math.abs(x(points[nearest]) - target)) nearest = index; });
    select(nearest);
  };
  svg.addEventListener('pointerdown', (event) => { chartDragging = true; svg.setPointerCapture?.(event.pointerId); if (model.hasData) pick(event); });
  svg.addEventListener('pointermove', (event) => { if (model.hasData && (chartDragging || event.pointerType === 'mouse')) pick(event); });
  svg.addEventListener('pointerup', () => { chartDragging = false; });
  svg.addEventListener('pointercancel', () => { chartDragging = false; });
  $('#chart-previous').onclick = () => select(at - 1);
  $('#chart-next').onclick = () => select(at + 1);
  if (model.hasData) select(at);
}

// Re-draws the Net earnings card in place (keeping its details open and focus), so the live figure stays current.
function refreshNet() {
  if (!$('#net-today')) return;
  $('#net-today').outerHTML = netEarningsCard();
}

function refreshChart(force = false) {
  if (!$('#chart') || (!force && chartDragging)) return;
  refreshNet();
  const focused = document.activeElement?.closest('#chart') ? document.activeElement : null;
  const focusSelector = focused?.id ? `#${focused.id}` : focused?.dataset.chartRange
    ? `[data-chart-range="${focused.dataset.chartRange}"]` : focused?.matches('summary') ? '.chart-method summary' : null;
  const explanationOpen = !!$('.chart-method')?.open;
  $('#chart').outerHTML = chartCard();
  if ($('.chart-method')) $('.chart-method').open = explanationOpen;
  bindChart();
  if (focusSelector) $(focusSelector)?.focus({ preventScroll: true });
}

window.addEventListener('resize', () => { if ($('#chart')) refreshChart(true); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if ($('#chart')) refreshChart(); else refreshNet(); } });


// ---------- Home ----------

function netEarningsCard() {
  const model = profitChartModel('today');
  return `<section class="card net-today" id="net-today" data-platform-summary>
    <div class="net-heading"><h2>Net earnings today</h2>
      <div class="big net-total ${model.total < 0 ? 'neg' : ''}">${money(model.total)}</div></div>
    <p class="muted small net-context">${model.estimated ? 'Estimated · ' : ''}before tax</p>
    ${store.active && toLocalInput(store.active.start).slice(0, 10) !== toLocalInput(new Date()).slice(0, 10) ? '<p class="muted small">Includes the current overnight shift from its start.</p>' : ''}
    ${model.incomplete ? '<p class="warn-note small">Missing offer fees or mileage: net earnings are incomplete.</p>' : ''}
  </section>`;
}

// Automatic workflow: there is no live earnings figure during the shift (jobs are built at the end), so show what is happening instead.
function autoShiftCard() {
  const id = store.active?.id, checked = store.offers.filter((o) => id && o.shiftId === id).length;
  return `<section class="auto-shift" id="auto-shift">
    <div class="muted" id="offers-checked">${checked} offer${checked === 1 ? '' : 's'} checked</div>
    <p class="reminder small">Upload your Just Eat summary when you end the shift.</p>
  </section>`;
}

// One tap to your learning page: how your profit per hour is moving.
function learningRow() {
  const hourly = LearningModel.summarise({ shifts: store.shifts, deliveries: store.deliveries, offers: store.offers, places: store.places, settings: store.settings }).hourly;
  if (!hourly.shifts) return '';
  const change = hourly.change === null ? '' : ` · ${hourly.change >= 0 ? 'up' : 'down'} ${money(Math.abs(hourly.change))}`;
  return `<a class="row-link" id="learning-row" href="#learning"><span class="row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 18l4-6 4 3 4-8 4 5"/></svg></span><span class="row-text"><b>Last ${hourly.shifts >= 5 ? 5 : hourly.shifts} shift${hourly.shifts === 1 ? '' : 's'}</b><small>${money(hourly.recent)}/hr profit${change}</small></span><svg class="row-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>`;
}



document.addEventListener('click', (event) => {
  const options = $('.shift-options[open]');
  if (options && !options.contains(event.target)) options.open = false;
});
document.addEventListener('keydown', (event) => {
  const options = $('.shift-options[open]');
  if (event.key === 'Escape' && options) { options.open = false; $('summary', options).focus(); }
});

function renderHome(view) {
  const active = store.active;
  const shifts = store.shifts;
  const settingsNote = store.hasSettings ? '' : `
    <a class="card notice" href="#settings">
      <b>First time?</b> Put in your petrol price, MPG and insurance in <u>Settings</u> so the numbers are right.
    </a>`;

  if (active) {
    const onBreak = isOnBreak(active), breaksSoFar = breakMinutes(active, Date.now());
    // On a break the clock counts the break; otherwise it shows time worked (breaks taken out).
    const clockText = () => onBreak ? (() => { const h = (Date.now() - new Date(active.breaks[active.breaks.length - 1].start)) / 3600000; return h < 1 ? `${Math.max(0, Math.floor(h * 60))}m` : duration(h); })() : duration(workedHours(active, Date.now()));
    view.innerHTML = `
      <div class="card active-shift compact-active" data-break="${onBreak}">
        <div class="active-heading"><div><b><span class="state">${onBreak ? 'On a break' : 'On shift'}</span><span class="sep"> · </span><span id="clock">${clockText()}</span></b><small>${onBreak ? 'Break time isn’t counted in your hours' : `Started ${timeLabel(active.start)} · all platforms${breaksSoFar >= 1 ? ` · breaks ${Math.round(breaksSoFar)}m` : ''}`}</small></div></div>
        ${autoShiftCard()}
        <details class="shift-options"><summary aria-label="Shift options">•••</summary><div class="shift-options-panel">${active.startOdo ? `<p class="small muted">Starting odometer: ${esc(active.startOdo)}</p>` : ''}<button class="btn link danger-outline" id="cancel">Cancel this shift</button></div></details>
      </div>
      ${longShiftNote(active)}
      <div class="bottom-actions ${onBreak ? 'on-break' : ''}">
        <button class="btn ${onBreak ? 'primary huge' : 'tonal'} break-btn" type="button" id="break">${onBreak ? 'Resume shift' : 'On a break'}</button>
        <button class="btn danger-tonal" id="end">End shift</button>
      </div>
      ${settingsNote}`;
    timer = setInterval(() => {
      const c = $('#clock');
      if (c) c.textContent = clockText();
      refreshNet();
    }, 15000);
    $('#end').onclick = () => go('#end');
    $('#break').onclick = () => (onBreak ? endBreak() : startBreak());
    $('#cancel').onclick = async () => {
      if (await confirmDialog('Cancel this shift? Nothing will be saved.', { ok: 'Cancel shift', cancel: 'Keep shift', danger: true })) {
        store.active = null;
        window.NativeTracking?.endShift();
        render();
      }
    };
    return;
  }

  const lastOdo = shifts.length ? shifts[0].endOdo : '';

  view.innerHTML = `
    ${netEarningsCard()}
    <label class="field odo-field">
      <span>Starting odometer <small>${lastOdo ? 'from your last shift' : '(optional)'}</small></span>
      <input id="odo" type="number" inputmode="decimal" value="${esc(lastOdo)}" placeholder="${lastOdo ? 'Last: ' + esc(lastOdo) : 'e.g. 48210'}">
    </label>
    ${learningRow()}
    ${settingsNote}
    <div class="bottom-actions"><button class="btn primary huge" id="start">Start shift</button></div>
    `;

  $('#start').onclick = () => {
    store.active = { id: newId(), start: new Date().toISOString(), startOdo: $('#odo').value.trim() };
    toast('Shift started. Drive safe!');
    render();
  };
}

// ---------- Shift form (end shift / add past shift / edit) ----------

// ---------- End of shift: Just Eat summary import ----------

const SUMMARY_MAX = 5;

// For each offer read during the shift: did the GPS trace stop at its pickup (and drop-offs) afterwards? Android only.
async function gatherEvidence(offers, fromMs, toMs, breaks = []) {
  if (!window.NativeTracking?.points) return {};
  const onBreak = (at) => breaks.some((b) => at >= +new Date(b.start) && at <= +new Date(b.end || toMs));
  const points = (await window.NativeTracking.points(fromMs, toMs)).filter((p) => !onBreak(p.at));
  if (points.length < 10) return {};
  const postcodes = new Set();
  const parsed = offers.map((o) => {
    const pickups = String(o.pickup || '').split('\n').map((t) => t.trim()).filter(Boolean).map((t) => {
      const place = TrafficModel.matchPlace(t, store.places), known = place && (EarningsAreas.point(place.loc) || EarningsAreas.point(place.spot)), pc = TrafficModel.postcode(t);
      if (!known && pc) postcodes.add(pc);
      return { place, known, pc };
    });
    const drops = (o.dropoffs || []).map((t) => TrafficModel.postcode(t)).filter(Boolean);
    drops.forEach((pc) => postcodes.add(pc));
    return { o, pickups, drops };
  });
  const centres = await postcodeCentresBulk([...postcodes]);
  const out = {};
  for (const { o, pickups, drops } of parsed) {
    const at = +new Date(o.at);
    const pk = pickups.map((p) => p.known ? { lat: p.known.lat, lng: p.known.lng, precise: !p.place?.postcodeOnly } : centres[p.pc] ? { ...centres[p.pc], precise: false } : null).filter(Boolean);
    if (!pk.length || !Number.isFinite(at)) continue;
    const a = TrackModel.analyse({ points, pickups: pk, drops: drops.map((pc) => centres[pc]).filter(Boolean), from: at, to: Math.min(toMs, at + 90 * 60000) });
    out[o.id] = { pickupVisit: a.pickupVisit, dropVisit: a.dropVisit, pickupStop: a.pickupStop, dropStop: a.dropStop };
  }
  return out;
}

// Wires up the summary upload on the End shift screen and returns { apply } to save the matched jobs with the shift.
function setupSummaryImport(shift, read, f) {
  const card = $('#summary-import'), input = $('#summary-files'), bar = $('#summary-bar'), fill = $('#summary-bar-fill'), status = $('#summary-status'), result = $('#summary-result'), button = $('#summary-btn');
  let imported = null, autoEarnings = false, run = 0;
  const setState = (state) => { card.dataset.state = state; bar.hidden = state !== 'working'; button.textContent = state === 'idle' ? 'Upload summary screenshots' : state === 'working' ? 'Choose different screenshots' : 'Upload again (select all together)'; };
  const setBar = (fraction) => { const pct = Math.round(Math.min(1, fraction) * 100); bar.setAttribute('aria-valuenow', String(pct)); fill.style.width = Math.max(3, pct) + '%'; };
  const sameDay = (summaryDay, startIso) => { const d = new Date(startIso); return !summaryDay || (d.getDate() === summaryDay.dayOfMonth && d.toLocaleString('en-GB', { month: 'short' }).toLowerCase().slice(0, 3) === summaryDay.month); };
  input.onchange = async () => {
    const chosen = [...input.files].slice(0, SUMMARY_MAX), mine = ++run;
    if (!chosen.length) return;
    if (!window.OfferOCR?.recognize) { status.textContent = 'The screenshot reader is unavailable. Refresh the app, then try again.'; setState('error'); return; }
    imported = null; result.hidden = true; delete card.dataset.outcome; f.earnings.readOnly = false; setState('working'); setBar(0);
    const parts = [];
    try {
      for (let i = 0; i < chosen.length; i++) {
        const label = `Reading screenshot ${i + 1} of ${chosen.length}…`;
        status.textContent = label;
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
        try {
          const { text } = await OfferOCR.recognize(chosen[i], { signal: controller.signal, onProgress: (message, info) => {
            if (mine !== run || !card.isConnected) return;
            const pct = info?.stage === 'read' ? info.percent || 0 : 0;
            setBar((i + pct / 100) / chosen.length); status.textContent = label + (info?.stage === 'read' ? ' ' + pct + '%' : '');
          } });
          parts.push(SummaryModel.parse(text));
        } finally { clearTimeout(timer); }
        if (mine !== run || !card.isConnected) return;
      }
      setBar(1); status.textContent = 'Matching your jobs…';
      const summary = SummaryModel.merge(parts), s = read();
      const startMs = +new Date(s.start), endMs = +new Date(s.end || Date.now());
      const offers = store.offers.filter((o) => o.shiftId === shift.id || (+new Date(o.at) >= startMs - 10 * 60000 && +new Date(o.at) <= endMs));
      const evidence = await gatherEvidence(offers, startMs, endMs, s.breaks || []);
      if (mine !== run || !card.isConnected) return;
      const platform = store.platforms.find((p) => p.id === 'just-eat') || { id: 'just-eat', name: 'Just Eat' };
      const plan = ImportModel.plan({ runs: summary.runs, offers, evidence, shift: { id: shift.id, start: s.start, end: s.end || new Date().toISOString() },
        existing: store.deliveries.flatMap((d) => d.summaryIds || []), places: store.places, platform, settings: store.settings, newId, matchPlace: TrafficModel.matchPlace });
      imported = { summary, plan };
      const c = plan.counts, found = c.runs + plan.skipped, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      const dayOk = sameDay(summary.day, s.start);
      let banner;
      if (!dayOk) banner = { kind: 'day', head: `This summary is for ${summary.day.text}`, sub: 'This shift started on a different day, so this summary is not used. Choose the right day’s summary, or save without it.' };
      else if (summary.total === null) banner = { kind: 'missing', head: 'No total found', sub: 'Include the screenshot with “Total Earnings” at the top.' };
      else if (summary.missing === 0) banner = { kind: 'ok', head: `All ${plural(found, 'job')} found`, sub: `Matches Just Eat’s total${c.declined ? ` · ${plural(c.declined, 'offer')} you declined` : ''}` };
      else if (summary.missing > 0) banner = { kind: 'missing', head: `${money(summary.missing / 100)} isn’t in these screenshots`, sub: `${plural(found, 'job')} found. Add another screenshot (up to ${SUMMARY_MAX}, select them together) to find the rest. Or save now: the ${money(summary.missing / 100)} is kept as “Other earnings”, so your total stays ${money(summary.total / 100)}.` };
      else banner = { kind: 'missing', head: `These jobs add up to ${money(-summary.missing / 100)} more than the total`, sub: 'Check they are all from the same day.' };
      const detail = [];
      if (dayOk) {
        detail.push(`${c.matched} matched to offers you checked · ${c.unmatched} with pay only (no offer screenshot) · ${plural(c.declined, 'offer')} not taken` + (c.uncertain ? ` · ${plural(c.uncertain, 'pairing')} uncertain` : ''));
        if (c.gps) detail.push(`GPS confirmed the finish time of ${plural(c.gps, 'job')}`);
        if (plan.skipped) detail.push(`${plan.skipped} already imported or not delivered`);
      }
      card.dataset.outcome = banner.kind;
      result.innerHTML = `<div class="summary-banner ${banner.kind}" role="status"><b>${esc(banner.head)}</b><span>${esc(banner.sub)}</span></div>` + detail.map((l) => `<p class="summary-detail">${esc(l)}</p>`).join(''); result.hidden = false;
      if (!dayOk) { imported = null; f.earnings.readOnly = false; }
      else if (summary.total !== null) {
        // The Just Eat total is the shift's total: the typed figure is replaced, and any difference to the job rows is kept as "Other earnings".
        f.earnings.value = (summary.total / 100).toFixed(2); f.earnings.readOnly = true; autoEarnings = true;
        f.earnings.dispatchEvent(new Event('input', { bubbles: true }));
      }
      status.textContent = `Summary read — ${summary.orders} order${summary.orders === 1 ? '' : 's'}`; setState('done');
    } catch (error) {
      if (mine !== run || !card.isConnected) return;
      status.textContent = error?.name === 'AbortError' ? 'Reading took too long. Try fewer screenshots.' : 'Could not read these screenshots. Try again, or finish the shift without the summary.'; setState('error');
    } finally { input.value = ''; }
  };
  setState('idle');
  return { has() { return !!imported; }, other() { return imported && imported.summary.total !== null && imported.summary.missing > 0 ? imported.summary.missing / 100 : 0; },
  apply() {
    if (!imported) return 0;
    const { plan } = imported;
    if (plan.newPlaces.length) store.places = [...store.places, ...plan.newPlaces];
    for (const w of plan.waits) { const p = getPlace(w.placeId); if (p) updatePlace(w.placeId, { waits: [...(p.waits || []), w.wait] }); }
    store.deliveries = [...store.deliveries, ...plan.records];
    const outcomes = plan.outcomes;
    store.offers = store.offers.map((o) => outcomes[o.id] ? { ...o, outcome: outcomes[o.id] } : o);
    return plan.records.length;
  } };
}

function renderShiftForm(view, mode, id) {
  let shift, endedOnBreak = false;
  if (mode === 'end') {
    const active = store.active;
    if (!active) return go('#home');
    if (hasUnfinishedOrder()) return renderUnfinishedOrder(view);
    // A draft is kept while typing, so switching to Deliveroo to check a figure loses nothing.
    const { timesEdited, endEdited, ...draft } = active.draft || {};
    const nowIso = new Date().toISOString();
    endedOnBreak = isOnBreak(active);
    shift = { id: active.id, start: active.start, end: nowIso, startOdo: active.startOdo, endOdo: '', miles: '', earnings: '', note: '', ...draft, breaks: closeBreaks(active.breaks, nowIso), settings: store.settings };
  } else if (mode === 'edit') {
    shift = store.shifts.find((s) => s.id === id);
    if (!shift) return go('#history');
  } else {
    const end = new Date();
    shift = { start: new Date(end - 4 * 3600000).toISOString(), end: end.toISOString(), startOdo: '', endOdo: '', miles: '', earnings: '', note: '', settings: store.settings };
  }

  const startOdoField = `<label class="field"><span>Odometer start</span>
          <input name="startOdo" type="number" inputmode="decimal" value="${esc(shift.startOdo)}"></label>`;
  const milesField = `<label class="field"><span>Miles driven <small>(from the odometer, or type it)</small></span>
        <input name="miles" type="number" inputmode="decimal" step="0.1" min="0" value="${esc(shift.miles)}"></label>`;
  const startedField = `<label class="field"><span>Started</span>
        <input name="start" type="datetime-local" value="${toLocalInput(shift.start)}"></label>`;
  const finishedField = `<label class="field"><span>Finished</span>
        <input name="end" type="datetime-local" value="${toLocalInput(shift.end)}"></label>`;
  const breaksField = `<label class="field"><span>Breaks (minutes)</span>
        <input name="breakMins" type="number" inputmode="decimal" step="1" min="0" value="${Math.round(breakMinutes(shift, shift.end))}"></label>`;
  const noteField = `<label class="field"><span>Note <small>(optional)</small></span>
        <input name="note" type="text" value="${esc(shift.note)}" maxlength="120"></label>`;
  // The Just Eat summary can be added when the shift ends, or later to a shift that has none.
  const withSummary = mode === 'end' || (mode === 'edit' && !store.deliveries.some((d) => d.shiftId === shift.id && d.source === 'summary'));
  view.innerHTML = `
    <form id="f" class="end-form" novalidate>
      ${withSummary ? `<section class="summary-import" id="summary-import" data-state="idle" aria-labelledby="summary-heading">
        <h2 id="summary-heading">Add your Just Eat summary</h2>
        <p class="muted small">Today’s earnings summary: up to ${SUMMARY_MAX} screenshots, selected together.</p>
        <input id="summary-files" class="sr-file" type="file" multiple accept="image/png,image/jpeg,image/webp,image/bmp">
        <label class="btn primary upload-btn" for="summary-files" id="summary-btn">Upload summary screenshots</label>
        <div class="upload-bar" id="summary-bar" role="progressbar" aria-label="Reading the summary" aria-valuemin="0" aria-valuemax="100" hidden><span id="summary-bar-fill"></span></div>
        <p class="upload-status small" id="summary-status" role="status">Read on this phone. Never uploaded.</p>
        <div class="summary-result small" id="summary-result" hidden></div>
      </section>` : ''}
      <label class="field earn-field">
        <span>${mode === 'end' ? 'Total earnings (£) <small>from your Just Eat summary</small>' : 'Total earnings (£)'}</span>
        <input name="earnings" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(shift.earnings)}" placeholder="e.g. 75.40" required>
      </label>
      ${mode === 'end' ? longShiftNote(store.active) : ''}
      ${mode === 'end' ? `<label class="field"><span>Odometer end</span>
          <input name="endOdo" type="number" inputmode="decimal" value="${esc(shift.endOdo)}"></label>
        <p class="muted small" id="miles-line" aria-live="polite"></p>
        <details class="more-details" id="more-details"${shift.startOdo ? '' : ' open'}><summary>More details</summary>
          ${startOdoField}${milesField}${startedField}${finishedField}${breaksField}${noteField}
        </details>` : `<div class="pair">${startOdoField}
        <label class="field"><span>Odometer end</span>
          <input name="endOdo" type="number" inputmode="decimal" value="${esc(shift.endOdo)}"></label>
      </div>${milesField}${startedField}${finishedField}${breaksField}${noteField}`}
      <div id="preview" class="preview"></div>
      <p id="err" class="error" hidden></p>
      ${mode === 'end' ? '<div class="bottom-actions"><button class="btn primary huge" type="submit">Save shift</button></div>' : '<button class="btn primary huge" type="submit">Save</button>'}
    </form>`;

  const f = $('#f');
  const read = () => ({
    ...shift,
    earnings: f.earnings.value.trim(),
    startOdo: f.startOdo.value.trim(),
    endOdo: f.endOdo.value.trim(),
    miles: f.miles.value.trim(),
    start: f.start.value ? new Date(f.start.value).toISOString() : '',
    end: f.end.value ? new Date(f.end.value).toISOString() : '',
    note: f.note.value.trim(),
    ...breakFields(),
  });
  // Typed break minutes become a correction on top of the recorded break periods, so the periods are kept as they were.
  const breakFields = () => {
    const typed = parseFloat(f.breakMins.value), start = f.start.value ? new Date(f.start.value).toISOString() : shift.start, end = f.end.value ? new Date(f.end.value).toISOString() : shift.end;
    const recorded = breakMinutes({ start, end, breaks: shift.breaks }, end);
    const adjust = Number.isFinite(typed) ? Math.round((Math.max(0, typed) - recorded) * 10) / 10 : (Number(shift.breakAdjustMins) || 0);
    return { breaks: shift.breaks || [], breakAdjustMins: Math.abs(adjust) < 0.5 ? 0 : adjust };
  };

  const updatePreview = () => {
    const s = read();
    if (!s.start || !s.end || s.earnings === '') { $('#preview').innerHTML = ''; return; }
    const r = calcShift(s);
    $('#preview').innerHTML = `
      <div class="big ${profitClass(r.profitPerHour)}">${money(r.profitPerHour)}<span>/hr profit</span></div>
      <p class="muted center">${money(r.profit)} profit · ${money(r.costs)} costs · ${duration(r.hours)}</p>`;
  };

  const syncMiles = () => {
    const a = parseFloat(f.startOdo.value), b = parseFloat(f.endOdo.value);
    if (!isNaN(a) && !isNaN(b) && b >= a) f.miles.value = Math.round((b - a) * 10) / 10;
    const line = $('#miles-line');
    if (line) line.textContent = f.miles.value !== '' && !isNaN(parseFloat(f.miles.value)) ? `Miles this shift: ${num(parseFloat(f.miles.value))} mi` : '';
  };

  syncMiles();
  f.startOdo.addEventListener('input', syncMiles);
  f.endOdo.addEventListener('input', syncMiles);
  f.addEventListener('input', updatePreview);
  if (mode === 'end') {
    f.addEventListener('input', (e) => {
      const { earnings, startOdo, endOdo, miles, start, end, note } = read();
      const prev = store.active.draft || {};
      // Times are only kept if you changed them; otherwise Finished stays "now".
      const timesEdited = prev.timesEdited || e.target.name === 'start' || e.target.name === 'end';
      const endEdited = (prev.endEdited ?? !!prev.timesEdited) || e.target.name === 'end';
      const draft = { earnings, startOdo, endOdo, miles, note, timesEdited, endEdited, ...(timesEdited ? { start, end } : {}) };
      store.active = { ...store.active, draft };
    });
  }
  updatePreview();
  const summaryImport = withSummary ? setupSummaryImport(shift, read, f) : null;
  if (mode !== 'edit') f.earnings.focus();

  f.onsubmit = (e) => {
    e.preventDefault();
    const s = read();
    const fail = (msg) => { const el = $('#err'); el.textContent = msg; el.hidden = false; };
    if (mode === 'end') {
      if (!store.active || store.active.id !== shift.id) return fail('This shift is no longer active. Return to Shift to check it.');
      if (hasUnfinishedOrder()) return fail('Your current order is unfinished. Open Order to complete or cancel it before ending this shift.');
      // An untouched Finished field means now, rather than the minute when the
      // form first opened. Explicit minute-level edits must still include every
      // completed delivery linked to this shift.
      if (!(store.active.draft?.endEdited ?? store.active.draft?.timesEdited)) s.end = new Date().toISOString();
      const completed = store.deliveries.filter((d) => shift.id && d.shiftId === shift.id)
        .map((d) => +new Date(d.completedAt)).filter(Number.isFinite);
      const latest = completed.length ? Math.max(...completed) : null;
      if (latest !== null && latest > +new Date(s.end)) {
        if (latest >= +new Date(s.end) + 60000) return fail('The finish time is before your last completed delivery. Check Finished.');
        s.end = new Date(latest).toISOString();
      }
    }
    if (s.earnings === '' || isNaN(+s.earnings) || +s.earnings < 0) return fail('Enter your total earnings.');
    if (s.miles === '' || isNaN(+s.miles) || +s.miles < 0) return fail('Enter your odometer readings or the miles driven.');
    if (s.startOdo && s.endOdo && +s.endOdo < +s.startOdo) return fail('Odometer end is lower than odometer start.');
    if (!s.start || !s.end || new Date(s.end) <= new Date(s.start)) return fail('The finish time must be after the start time.');

    s.earnings = +s.earnings;
    s.miles = +s.miles;
    if (!s.id) s.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

    // Ending the shift while on a break: the break runs to the finish time.
    if (mode === 'end' && endedOnBreak && s.breaks?.length) s.breaks = s.breaks.map((b, i) => (i === s.breaks.length - 1 ? { ...b, end: s.end } : b));
    // Remember a shift saved without its summary, so History can flag it and the shift page can offer to add it later.
    if (summaryImport?.has?.()) delete s.noSummary; else if (mode === 'end') s.noSummary = true;
    const other = summaryImport?.other?.() || 0;
    if (other > 0) s.otherEarnings = other; else delete s.otherEarnings;
    summaryImport?.apply();
    const shifts = store.shifts.filter((x) => x.id !== s.id);
    shifts.push(s);
    shifts.sort((a, b) => new Date(b.start) - new Date(a.start));
    store.shifts = shifts;
    if (mode === 'end') { store.active = null; window.NativeTracking?.endShift(); }
    toast('Shift saved');
    // Replace the form in history so "back" doesn't return to it.
    location.replace('#shift/' + s.id);
  };
}

// ---------- Shift detail ----------

function renderShift(view, id) {
  const shift = store.shifts.find((s) => s.id === id);
  if (!shift) return go('#history');
  const r = calcShift(shift);
  const s = shift.settings;
  const review = calcShiftReview(shift, store.deliveries);
  const line = (label, value, cls = '') => `<div class="line ${cls}"><span>${label}</span><b>${value}</b></div>`;

  const jobs = store.deliveries.filter((d) => d.shiftId === shift.id).sort((x, y) => new Date(x.completedAt) - new Date(y.completedAt));
  const hasSummary = jobs.some((d) => d.source === 'summary');
  const offersChecked = store.offers.filter((o) => o.shiftId === shift.id).length;
  const dropArea = (d) => { const pc = TrafficModel.postcode((d.offerDetails?.dropoffs || []).slice(-1)[0]); return pc ? pc.split(' ')[0] : ''; };
  const waitOf = (d) => { const m = d.collectionStop?.eligible === true && Number.isFinite(+d.collectionStop.minutes) ? +d.collectionStop.minutes : deliveryWaitMinutes(d); return Number.isFinite(m) && m >= 0 ? `waited ${Math.round(m)} min` : ''; };
  const jobRow = (d) => `<div class="job-row"><span class="when">${timeLabel(d.completedAt)}</span><span class="what"><b>${esc(d.restaurantName || 'Job')}</b><small>${[dropArea(d) ? '→ ' + esc(dropArea(d)) : '', +d.miles > 0 ? num(+d.miles) + ' mi' : '', waitOf(d)].filter(Boolean).join(' · ')}</small></span><span class="pay">${money(+d.fee || 0)}</span></div>`;
  const other = Number(shift.otherEarnings) || 0;
  const grade = r.profitPerHour >= store.settings.goodPerHour ? 'good' : r.profitPerHour >= store.settings.okPerHour ? 'ok' : 'poor';

  view.innerHTML = `
    <p class="muted shift-when">${dateLabel(shift.start)} · ${timeLabel(shift.start)}–${timeLabel(shift.end)} · ${duration(r.hours)} worked${shift.note ? ' · ' + esc(shift.note) : ''}</p>
    <section class="card shift-hero" id="shift-hero">
      <div class="muted small">Total earnings</div>
      <div class="hero-earnings">${money(shift.earnings)}</div>
      <div class="chips-row"><span class="chip ${grade}">${money(r.profitPerHour)}/hr profit</span><span class="chip">${money(r.profit)} after costs</span>${jobs.length ? `<span class="chip">${jobs.length} job${jobs.length === 1 ? '' : 's'}</span>` : ''}</div>
    </section>
    ${!hasSummary && shift.noSummary ? `<div class="summary-missing" id="no-summary"><b>No Just Eat summary yet</b><span>Add it to see this shift’s jobs. Your total stays as saved.</span></div><button class="btn tonal" id="add-summary">Add Just Eat summary</button>` : ''}
    ${jobs.length || other > 0 ? `<h2 class="list-title">Jobs${jobs.length ? ` · ${jobs.length}` : ''}</h2>
      <div class="job-rows" id="job-rows">${jobs.map(jobRow).join('')}${other > 0 ? `<div class="job-row" id="other-earnings"><span class="when"></span><span class="what"><b>Other earnings</b><small>Not itemised in the screenshots</small></span><span class="pay">${money(other)}</span></div>` : ''}
        ${offersChecked ? `<div class="job-foot">Offers checked: ${offersChecked} · taken: ${jobs.length}</div>` : ''}</div>` : (!shift.noSummary ? '<p class="muted small">No individual jobs recorded for this shift.</p>' : '')}
    <details class="card breakdown" id="breakdown"><summary>Costs and time breakdown</summary>
    <div class="card">
      <div class="big ${profitClass(r.profitPerHour)}">${money(r.profitPerHour)}<span>/hr profit</span></div>
      <p class="muted center">Your apps paid ${money(r.grossPerHour)}/hr before costs</p>
      <div class="row3">
        <div><b>${money(r.profit)}</b><small>profit</small></div>
        <div><b>${money(r.costs)}</b><small>costs</small></div>
        <div><b>${money(r.profitPerMile)}</b><small>profit/mile</small></div>
      </div>
      <p class="muted small center">After configured fuel, maintenance and insurance, before tax. Depreciation is not included.</p>
    </div>
    <section class="card shift-review" aria-labelledby="review-time">
      <h2 id="review-time">How your time was spent</h2>
      ${line('Full shift', duration(r.hours))}
      ${breakMinutes(shift) >= 1 ? line('Breaks (not counted)', duration(breakMinutes(shift) / 60)) : ''}
      ${line('Recorded deliveries', String(review.count))}
      ${line('Deliveries per shift hour', num(review.perHour))}
      ${line('Recorded restaurant waiting', review.waitCount ? duration(review.waitHours) : 'Not recorded')}
      ${line('Outside timed deliveries', review.outsideHours !== null ? duration(review.outsideHours) : 'Not recorded')}
      <details class="net-details"><summary>What these timings mean</summary>
      <p class="muted small">All platforms. ${review.timedCount}/${review.count} deliveries have acceptance-to-completion timings; ${review.waitCount}/${review.count} have recorded waits. Overlapping timed intervals count once.${review.manualWaitCount ? ' ' + review.manualWaitCount + ' manually entered wait(s) added as durations; their exact timing and overlap are unknown.' : ''}</p>
      <p class="muted small">Outside timed deliveries includes time before, between and after recorded jobs: repositioning, waiting for offers, breaks and missing entries. ${review.timedCount < review.count ? 'Missing timings can make this amount too high.' : 'It is not a measure of idle time.'}</p>
      </details>
      ${review.timedCount < review.count || review.waitCount < review.count ? '<p class="muted small">Some timings are missing; recorded totals are incomplete.</p>' : ''}
      ${!review.count ? '<p class="muted small">No completed deliveries linked to this shift. The profit above still uses your saved shift totals.</p>' : ''}
    </section>
    <section class="card shift-review" aria-labelledby="review-miles">
      <h2 id="review-miles">Mileage comparison</h2>
      ${line('Actual shift mileage', num(r.miles) + ' mi')}
      ${line('Entered offer mileage', review.mileageCount ? num(review.offerMiles) + ' mi' : 'Not recorded')}
      ${line('Actual minus entered offers', review.mileageDifference !== null ? (review.mileageDifference > 0 ? '+' : '') + num(review.mileageDifference) + ' mi' : 'Not available')}
      <p class="muted small">Offer mileage entered for ${review.mileageCount}/${review.count} recorded deliveries. Profit uses actual shift mileage.</p>
      <details class="net-details"><summary>What the difference means</summary>
      <p class="muted small">${review.mileageDifference === null ? 'A difference is shown once all recorded deliveries have mileage.' : 'The difference can reflect repositioning, route changes and offer estimates; it is not exact unpaid mileage.'} Unrecorded jobs can also affect the comparison.</p></details>
    </section>
    <div class="card">
      <h2>Payments and expenses</h2>
      ${line('Earnings', money(r.earnings))}
      ${line(`Fuel (${num(r.litres)} L)`, '−' + money(r.fuel))}
      ${line('Maintenance', '−' + money(r.maintenance))}
      ${line(`Insurance (${money(insurancePerHour(s))}/hr)`, '−' + money(r.insurance))}
      ${line('Profit', money(r.profit), 'total')}
      <p class="muted small">Worked out with petrol at ${money(s.fuelPrice)}/L and ${num(s.mpg)} MPG.</p>
    </div>
    </details>
    <div class="actions">
      <button class="btn" id="edit">Edit</button>
      <button class="btn danger-outline" id="del">Delete</button>
    </div>
    <button class="btn primary" id="done">Done</button>`;

  $('#edit').onclick = () => go('#edit/' + id);
  $('#done').onclick = () => go('#home');
  const addSummary = $('#add-summary');
  if (addSummary) addSummary.onclick = () => go('#edit/' + id);
  // Deleting is instant and can be undone from the message that appears (no "Are you sure?" box).
  $('#del').onclick = () => {
    const removed = store.shifts.find((x) => x.id === id);
    if (!removed) return;
    store.shifts = store.shifts.filter((x) => x.id !== id);
    toast('Shift deleted', { label: 'Undo', run: () => { store.shifts = [...store.shifts.filter((x) => x.id !== id), removed].sort((p, q) => new Date(q.start) - new Date(p.start)); toast('Shift restored'); go('#shift/' + id); } });
    location.replace('#history');
  };
}

// ---------- Places (restaurant notebook) ----------


function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function getPlace(id) {
  return store.places.find((p) => p.id === id) || null;
}

function updatePlace(id, changes) {
  store.places = store.places.map((p) => (p.id === id ? { ...p, ...changes } : p));
}


// Lifetime recorded wait, in minutes, or null if never timed.
function avgWait(p) {
  const recorded = (p.waits || []).filter(w=>Number.isFinite(w.mins)&&w.mins>=0&&w.mins<=1440);
  return recorded.length ? recorded.reduce((a, w) => a + w.mins, 0) / recorded.length : null;
}




function directionsUrl(spot) {
  return `https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lng}&travelmode=driving`;
}


// ---------- Postcode positions (Postcodes.io; the postcode is the only thing sent) ----------

const DEFAULT_AREA = { name: 'Manchester', lat: 53.4808, lon: -2.2426 };





// Centre point of a full UK postcode (Postcodes.io; the postcode is the only thing sent). Used as an approximate pickup
// target for the Android stop detector when the restaurant has no saved location. Failures are not cached.
const postcodeCentres = new Map();
function postcodeCentre(postcode) {
  if (!postcode) return Promise.resolve(null);
  if (!postcodeCentres.has(postcode)) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
    postcodeCentres.set(postcode, fetch('https://api.postcodes.io/postcodes/' + encodeURIComponent(postcode), { signal: controller.signal })
      .then(async (response) => {
        const point = response.ok ? (await response.json()).result : null;
        return point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) ? { lat: point.latitude, lng: point.longitude } : null;
      }).catch(() => null).then((point) => { clearTimeout(timer); if (!point) postcodeCentres.delete(postcode); return point; }));
  }
  return postcodeCentres.get(postcode);
}
// How far the job's last drop-off leaves you from your zone (nothing is shown when it ends inside it).
function showZoneNote() {
  const drops = store.order?.offerDetails?.dropoffs || [], el = $('#zone-note');
  const centre = el && ZoneModel.centreOf(drops[drops.length - 1]); // offline: no address or postcode is sent anywhere
  const result = centre && ZoneModel.note(centre, { mph: store.settings.townMph });
  if (result) { el.textContent = result.text; el.hidden = false; }
}
const pickupCentreFor = (details) => postcodeCentre(TrafficModel.postcode(details?.pickup));
// Many postcodes in one request (Postcodes.io accepts up to 100), filling the same cache.
async function postcodeCentresBulk(postcodes) {
  const wanted = [...new Set(postcodes.filter(Boolean))].filter((pc) => !postcodeCentres.has(pc));
  for (let i = 0; i < wanted.length; i += 100) {
    try {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
      const response = await fetch('https://api.postcodes.io/postcodes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postcodes: wanted.slice(i, i + 100) }), signal: controller.signal });
      clearTimeout(timer);
      const body = response.ok ? await response.json() : null;
      for (const item of body?.result || []) {
        const p = item.result;
        if (p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) postcodeCentres.set(item.query, Promise.resolve({ lat: p.latitude, lng: p.longitude }));
      }
    } catch { /* offline or slow: single lookups below, or no GPS evidence for those offers */ }
  }
  return Object.fromEntries(await Promise.all(postcodes.filter(Boolean).map(async (pc) => [pc, await postcodeCentre(pc)])));
}






// ---------- Order: offer → pickup → waiting → deliver ----------

// Every offer screenshot that is read is remembered automatically (no taps) so the end-of-shift summary can be matched to it.
const OFFER_LOG_MAX = 300, OFFER_LOG_DAYS = 21;
function logOffer(entry) {
  const cutoff = Date.now() - OFFER_LOG_DAYS * 86400000;
  const list = store.offers.filter((o) => o && Number.isFinite(+new Date(o.at)) && +new Date(o.at) > cutoff);
  // Uploading the same screenshot again within ten minutes updates the earlier entry rather than adding a second offer.
  const key = (o) => [o.fee, o.miles, String(o.pickup || '').split('\n')[0]].join('|');
  const same = list.findIndex((o) => key(o) === key(entry) && Math.abs(+new Date(o.at) - +new Date(entry.at)) < 10 * 60000);
  if (same >= 0) list[same] = { ...list[same], ...entry, id: list[same].id };
  else list.push({ id: newId(), ...entry });
  store.offers = list.slice(-OFFER_LOG_MAX);
}

const EMPTY_ORDER = { step: 'offer', fee: '', miles: '', mins: '', placeId: null, arrivedAt: null, collectedAt: null };

function setOrder(changes) {
  store.order = { ...store.order, ...changes };
}


function renderOrder(view) { renderOffer(view); }

function renderOffer(view) {
  const o = store.order;
  view.innerHTML = `
    <form id="of" class="card offer-entry auto-offer" novalidate>
      <section class="screenshot-import upload-card" id="upload-card" data-state="idle" aria-labelledby="screenshot-heading">
        <div class="upload-head">
          <svg class="upload-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h3l1.5-2.5h7L17 8.5h3V19H4z"/><circle cx="12" cy="13.5" r="3.5"/></svg>
          <div><h2 id="screenshot-heading">Offer screenshot</h2>
            <p class="muted small" id="upload-hint">Screenshot the Just Eat offer, then upload it below to decide if it’s worth accepting</p></div>
        </div>
        <input id="offer-screenshot" class="sr-file" type="file" accept="image/png,image/jpeg,image/webp,image/bmp">
        <label class="btn primary upload-btn" for="offer-screenshot" id="upload-btn">Upload screenshot</label>
        <div class="reading-panel">
        <ol class="upload-steps" id="upload-steps" aria-hidden="true" hidden>
          <li data-step="load"><span class="step-dot"></span><span>Reader ready</span></li>
          <li data-step="read"><span class="step-dot"></span><span>Reading the offer <b id="read-percent"></b></span></li>
          <li data-step="rate"><span class="step-dot"></span><span>Your hourly rate</span></li>
        </ol>
        <div class="upload-bar" id="upload-bar" role="progressbar" aria-label="Reading the screenshot" aria-valuemin="0" aria-valuemax="100" hidden><span id="upload-bar-fill"></span></div>
        <p class="upload-status small" id="screenshot-status" role="status">Read on this phone. The image is never uploaded or saved.</p>
        <button class="btn link" id="cancel-screenshot" type="button" hidden>Cancel</button>
        </div>
        <div id="offer-values" hidden>
          <input name="fee" type="hidden" value="${esc(o.fee)}"><input name="miles" type="hidden" value="${esc(o.miles)}">
        </div>
      </section>
      <div id="order-result" class="offer-preview" aria-live="polite"></div>
      <p class="offer-warning small" id="offer-warning" role="status" hidden></p>
      <section id="offer-traffic" class="traffic-status" aria-label="Traffic estimate" hidden></section>
      <p class="error" id="offer-error" role="alert" hidden></p>
    </form>`;

  const f = $('#of');
  let offerGrade=null,etaState=null,traffic=null,trafficState={status:'idle',result:null},trafficDisposed=false,addressTimer=null,expiryTimer=null;
  const matchedPickup=()=>TrafficModel.matchPlace(store.order.offerDetails?.pickup,store.places);
  const trafficStops=()=>TrafficModel.stops(store.settings,matchedPickup(),store.deliveries,store.order.offerDetails?.dropoffs?.length||1);
  const requestTraffic=()=>{clearTimeout(addressTimer);traffic?.begin();traffic?.addresses(store.order.offerDetails,trafficStops());};
  const screenshot = $('#offer-screenshot'), importStatus = $('#screenshot-status'), cancelScreenshot = $('#cancel-screenshot');
  // Upload card: idle -> working (reader ready -> reading N% -> rate) -> done / error. Typing the fee and miles is only offered when reading fails.
  const upload = $('#upload-card'), uploadSteps = $('#upload-steps'), uploadBar = $('#upload-bar'), uploadFill = $('#upload-bar-fill'), uploadBtn = $('#upload-btn');
  let uploadStage = 'load';
  const markSteps = (active, failed) => ['load', 'read', 'rate'].forEach((name, index, all) => {
    const li = uploadSteps.querySelector(`[data-step="${name}"]`), at = all.indexOf(active);
    li.className = failed && index === at ? 'failed' : index < at ? 'done' : index === at ? 'active' : '';
  });
  const setUpload = (state, { stage, percent } = {}) => {
    upload.dataset.state = state;
    uploadSteps.hidden = state === 'idle';
    uploadBar.hidden = state !== 'working';
    if (state === 'working') {
      uploadStage = stage === 'read' ? 'read' : 'load';
      markSteps(uploadStage);
      uploadBar.classList.toggle('indeterminate', uploadStage === 'load');
      if (uploadStage === 'read') { uploadBar.setAttribute('aria-valuenow', String(percent || 0)); uploadFill.style.width = Math.max(3, percent || 0) + '%'; $('#read-percent').textContent = (percent || 0) + '%'; }
      else { uploadBar.removeAttribute('aria-valuenow'); uploadFill.style.width = ''; $('#read-percent').textContent = ''; }
    } else if (state === 'done') { markSteps('rate'); uploadSteps.querySelector('[data-step="rate"]').className = 'done'; $('#read-percent').textContent = ''; }
    else if (state === 'error') { markSteps(uploadStage, true); $('#read-percent').textContent = ''; }
    uploadBtn.textContent = state === 'idle' ? 'Upload screenshot' : state === 'working' ? 'Upload a different screenshot' : state === 'done' ? 'Upload next offer' : 'Upload another screenshot';
  };
  screenshot.onchange = () => {
    if (offerScreenshotCancel) offerScreenshotCancel();
    const file = screenshot.files[0];
    if (!file) return;
    clearTimeout(addressTimer);traffic?.begin();etaState=null;const readStarted=performance.now();
    // A new screenshot starts from nothing: the previous offer's rate must never sit next to a new (or failed) read.
    f.fee.value='';f.miles.value='';setOrder({fee:'',miles:'',offerDetails:null});update();
    if (!window.OfferOCR?.read) { screenshot.value=''; setUpload('error'); importStatus.textContent='The screenshot reader isn’t available. Restart the app.'; return; }
    const controller = new AbortController();let done = false;
    const before = {fee:f.fee.value,miles:f.miles.value};
    const stop = (message, state = 'error') => {
      if (done) return;done = true;controller.abort();clearTimeout(deadline);screenshot.value='';cancelScreenshot.hidden=true;
      if (message && f.isConnected) { importStatus.textContent=message; setUpload(state); }
      if(message)traffic?.cancel('Screenshot reading stopped. Using the mileage estimate.');
    };
    const deadline = setTimeout(()=>{window.Diagnostics?.record?.('ocr_timeout',{stage:OfferOCR.stage?.()||'unknown'});stop('Reading took too long. Try the screenshot again.');},30000);
    offerScreenshotCancel=()=>stop();
    cancelScreenshot.hidden=false;cancelScreenshot.onclick=()=>stop('Reading stopped. Choose a screenshot to try again.','idle');
    setUpload('working',{stage:'load'});importStatus.textContent='Starting the reader…';$('#offer-warning').hidden=true;
    OfferOCR.read(file,{signal:controller.signal,onProgress:(message,info)=>{if(!done&&f.isConnected){importStatus.textContent=message;setUpload('working',info);}}}).then(result=>{
      if(done || !f.isConnected || store.order.acceptedAt || store.order.step !== 'offer') return;
      // Without both the fee and the miles there is no honest rate: say so and let them try another screenshot (no typing fallback).
      if(result.fee===null||result.miles===null)throw new Error('Offer not read');
      const warnings=[...result.warnings];
      for(const key of ['fee','miles']) {
        if(result[key] !== null && f[key].value === before[key]) f[key].value=String(result[key]);
        else if(f[key].value !== before[key]) warnings.push('Your edited '+key+' was kept.');
      }
      setOrder({offerDetails:{source:'screenshot',importedAt:new Date().toISOString(),pickup:result.pickup.trim(),dropoffs:result.dropoffs.map(value=>value.trim()).filter(Boolean)}});
      update();
      traffic?.addresses(store.order.offerDetails,trafficStops());
      // Just Eat's own arrival times give the total job time immediately, with no GPS or network.
      const readAt=new Date();
      etaState=ETAModel.estimate({arrivals:result.arrivals,clocks:result.clocks,now:readAt,handoverMins:Number(store.settings.handoverMins)||0});
      if(etaState){
        // Remember the unadjusted prediction and when it was made, then add what your finished jobs say Just Eat's times miss.
        const learned=ETAModel.learnedOffset(store.deliveries);
        etaState={...etaState,base:etaState.minutes,at:(etaState.ref===null?readAt:new Date(ETAModel.timeAt(etaState.ref,readAt))).toISOString(),...(learned?{learned,minutes:Math.max(1,etaState.minutes+learned.offset)}:{})};
      }
      if(window.NativeTracking)pickupCentreFor(store.order.offerDetails); // warm the pickup-target lookup for Confirm
      const loggedFee=parseFloat(f.fee.value),loggedMiles=parseFloat(f.miles.value);
      if(loggedFee>0)logOffer({at:etaState?etaState.at:readAt.toISOString(),shiftId:store.active?.id||null,fee:loggedFee,miles:Number.isFinite(loggedMiles)?loggedMiles:null,pickup:store.order.offerDetails?.pickup||'',dropoffs:store.order.offerDetails?.dropoffs||[],base:etaState?.base??null,shown:etaState?.minutes??null,source:'screenshot'});
      if(etaState?.source==='stops')warnings.push('Screenshot time not found, so this uses Just Eat’s stop times plus about '+etaState.toFirst+' min to the pickup.');
      if(!etaState)warnings.push(result.arrivals?.length>1?'Could not use the offer’s arrival times (check they are current); using the mileage estimate.':'No arrival times found; using the mileage estimate.');
      update();
      importStatus.textContent='Reading complete—read in '+((performance.now()-readStarted)/1000).toFixed(1)+' s';
      // Only warnings that affect the rate are worth showing; address wording can't be edited here.
      const important=warnings.filter(w=>/payment|distance|arrival|Text quality/i.test(w));
      $('#offer-warning').textContent=important.join(' ');$('#offer-warning').hidden=!important.length;
      setUpload('done');
      // A short buzz tells you the verdict without looking: one tick = worth it, two = borderline, a long one = not worth it.
      try{navigator.vibrate?.(offerGrade==='good'?[40]:offerGrade==='ok'?[30,70,30]:[160]);}catch{}
    }).catch(error=>{
      if(!done&&f.isConnected){importStatus.textContent=error.message?.includes('Choose a')?error.message:'Couldn’t read this offer. Try another screenshot.';setUpload('error');traffic?.cancel('Screenshot could not be read. Using the mileage estimate.');}
    }).finally(()=>stop());
  };
  const update = () => {
    $('#offer-error').hidden = true;
    setOrder({ fee: f.fee.value.trim(), miles: f.miles.value.trim(), mins: '' });
    const { fee: feeText, miles: milesText, mins: minsText, placeId } = store.order;
    const s = store.settings;
    const place = TrafficSettings.config().enabled ? matchedPickup() : null;
    const wait = place ? avgWait(place) : null;
    const fee = parseFloat(feeText), miles = parseFloat(milesText), mins = parseFloat(minsText);
    const enabled=TrafficSettings.config().enabled;
    const route=enabled?trafficState.result:null,usingTraffic=!!route&&!(mins>0);
    const usingEta=!!etaState&&!usingTraffic&&!(mins>0);
    const basicTotal=enabled&&!route&&!usingEta&&!!store.order.offerDetails?.pickup&&!(mins>0);
    const stopEstimate=basicTotal?trafficStops():null;
    const basicMinutes=basicTotal?(s.townMph>0?miles/s.townMph*60:0)+stopEstimate.total:null;
    const r = feeText !== '' && milesText !== '' && fee >= 0 && miles >= 0 ? calcOrder(s, fee, usingTraffic?route.miles:miles, usingTraffic?route.total:usingEta?etaState.minutes:basicTotal?basicMinutes:mins, wait) : null;
    const trafficHost=$('#offer-traffic');trafficHost.hidden=!TrafficSettings.config().enabled;
    if(!trafficHost.hidden){
      const waitDescription=route?(route.stops.learned?`lifetime average of ${route.stops.samples} recorded waits at ${esc(route.stops.placeName)}`:`Settings default · ${route.stops.samples} recorded waits; needs 3`):'';
      trafficHost.innerHTML=`<p class="small" role="status">${esc(trafficState.message||'Upload an offer screenshot to include traffic.')}</p><details class="traffic-breakdown"><summary>Time breakdown & assumptions</summary>${route?`<div class="traffic-drive"><b>${num(route.drive)} min driving · ${num(route.miles)} mi</b><span class="google-attribution" translate="no">Google Maps</span></div><p class="muted small">${num(route.stops.wait)} min collection · ${waitDescription} + ${num(route.stops.handover)} min parking/handover across ${route.stops.dropoffs} drop-off(s). GPS ±${Math.ceil(route.accuracy)} m. Postcode centres are approximate.${mins>0?' Your entered Minutes overrides this prediction.':''}</p><p class="muted small">Effective profit/hour uses total job time. Preview costs use route mileage once; the original entered offer miles remain your saved job mileage. Excludes time/miles after the final drop-off, depreciation and tax.</p>`:'<p class="muted small">The current verdict uses entered miles, configured speed and stop allowance until traffic is available.</p>'}<button class="btn link" type="button" id="traffic-retry"${['finding','routing'].includes(trafficState.status)?' disabled':''}>${route?'Refresh traffic':'Retry traffic from these addresses'}</button></details>`;
      if(route)trafficHost.querySelector('.traffic-breakdown').insertAdjacentHTML('beforebegin','<span class="google-attribution" translate="no">Google Maps</span>');
      $('#traffic-retry').onclick=requestTraffic;
    }
    if (!r) {
      $('#order-result').innerHTML = `<div class="offer-empty muted">Upload an offer screenshot.<br>Your estimated £/hr appears here.</div>`;
      return;
    }
    offerGrade = r.grade;
    const [icon, word] = { good: ['✓', 'Worth taking'], ok: ['!', 'Borderline'], poor: ['✕', 'Not worth it'] }[r.grade];
    // Average wait already recorded at this pickup (shown for information; it does not change the £/hr).
    const pickupLines = String(store.order.offerDetails?.pickup || '').split('\n').map((t) => t.trim()).filter(Boolean);
    const waitPlaces = pickupLines.map((t) => TrafficModel.matchPlace(t, store.places)).filter(Boolean);
    const waitLines = waitPlaces.map((p) => {
      const w = TrafficModel.waitSummary(p, store.deliveries);
      return w.visits ? `Usual wait at ${esc(w.name)}: <b>${num(Math.round(w.mean))} min</b> (${w.visits} visit${w.visits === 1 ? '' : 's'}${w.reliable ? '' : ' · early figure'})` : `No waits recorded at ${esc(w.name)} yet`;
    });
    if (!waitLines.length && (pickupLines.length)) waitLines.push(pickupLines.length > 1 ? 'No wait history for these pickups yet' : 'No wait history for this pickup yet');
    $('#order-result').innerHTML = `
      <div class="offer-verdict ${r.grade}">
        <div class="hero-panel">
        <div class="verdict"><span class="verdict-icon" aria-hidden="true">${icon}</span>${word}</div>
        <div class="offer-rate">${money(r.hourly)}<small>${usingTraffic||basicTotal||usingEta?'/hr effective profit':'/hr profit'} · after ${money(r.costs)} costs</small></div>
        <p class="offer-meta">${money(fee)} offer · <b id="offer-total-time">${Math.round(r.mins)} min</b> <span>${usingEta ? `total time (${etaState.source==='stops'?'Just Eat stop times':'Just Eat ETAs'}${etaState.learned ? `, ${etaState.learned.offset >= 0 ? '+' : '−'}${num(Math.abs(etaState.learned.offset))} min learned` : ''})` : usingTraffic ? 'total job time (est.)' : basicTotal ? 'total time (basic)' : r.estimated ? 'estimated' : 'from offer'}</span></p>
        </div>
        ${waitLines.length ? `<p class="offer-wait small" id="offer-wait">${waitLines.join('<br>')}</p>` : ''}
        <p class="zone-note small" id="zone-note" hidden></p>
      </div>`;
    showZoneNote();
  };

  f.addEventListener('input', update);
  f.onsubmit = (e) => e.preventDefault();
  traffic=OfferTraffic.create(state=>{if(trafficDisposed||!f.isConnected)return;trafficState=state;clearTimeout(expiryTimer);if(state.result)expiryTimer=setTimeout(()=>traffic.cancel('Traffic estimate expired. Refresh or use the mileage estimate.'),90000);update();});
  const visibility=()=>{if(document.hidden&&['finding','routing'].includes(trafficState.status))traffic.cancel('Traffic lookup interrupted while the app was hidden. Using the mileage estimate.');};
  document.addEventListener('visibilitychange',visibility);
  disposeOfferTraffic=()=>{trafficDisposed=true;clearTimeout(addressTimer);clearTimeout(expiryTimer);document.removeEventListener('visibilitychange',visibility);traffic.cancel();};
  OfferTraffic.preload();
  if(!store.order.acceptedAt)setTimeout(()=>window.OfferOCR?.prepare?.()?.catch(()=>{}),400);
  update();
}




// A read-only list of jobs (used by the Areas detail): name, when, pay, and the wait and miles when known.
function deliveryHistory(deliveries = store.deliveries) {
  if (!deliveries.length) return '';
  const line = (label, value) => `<div class="line"><span>${label}</span><b>${value}</b></div>`;
  const waitOf = (d) => { const m = d.collectionStop?.eligible === true && Number.isFinite(+d.collectionStop.minutes) ? +d.collectionStop.minutes : deliveryWaitMinutes(d); return Number.isFinite(m) && m >= 0 ? m : null; };
  return [...deliveries].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt)).map((d) => `
      <details class="card delivery-record">
        <summary><b>${esc(getPlace(d.placeId)?.name || d.restaurantName || 'Job')}</b><small>${dateLabel(d.completedAt)} · ${timeLabel(d.completedAt)} · ${d.fee !== '' ? money(+d.fee) : 'Pay not recorded'}</small></summary>
        ${line('Finished', timeLabel(d.completedAt))}
        ${waitOf(d) !== null ? line('Wait at the pickup', num(Math.round(waitOf(d) * 10) / 10) + ' min') : ''}
        ${d.miles !== '' && d.miles != null ? line('Miles from offer', num(+d.miles)) : ''}
      </details>`).join('');
}




// ---------- History ----------

function renderHistory(view) {
  const shifts = store.shifts;
  if (!shifts.length) {
    view.innerHTML = `
      <div class="card"><p class="muted">No shifts yet. Start one from the Shift tab.</p></div>
      <button class="btn tonal" onclick="location.hash='#add'">+ Add a past shift</button>`;
    return;
  }

  const groups = new Map();
  for (const s of shifts) {
    const key = startOfWeek(s.start).toISOString();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  const jobsByShift = new Map();
  for (const d of store.deliveries) jobsByShift.set(d.shiftId, (jobsByShift.get(d.shiftId) || 0) + 1);
  let html = `${learningRow()}`;
  for (const [key, list] of groups) {
    const total = list.reduce((sum, s) => sum + (Number(s.earnings) || 0), 0);
    html += `
      <div class="week">
        <div class="week-head"><span>Week of ${dateLabel(key)}</span><span>${money(total)}</span></div>
        <div class="row-list">
        ${list.map((s) => {
          const r = calcShift(s), jobs = jobsByShift.get(s.id) || 0;
          return `
            <a class="setting-row shift-row" href="#shift/${esc(s.id)}">
              <span class="row-text"><b>${dateLabel(s.start)}</b>
                <small>${timeLabel(s.start)}–${timeLabel(s.end)} · ${duration(r.hours)}${jobs ? ` · ${jobs} job${jobs === 1 ? '' : 's'}` : ''}${s.note ? ' · ' + esc(s.note) : ''}</small></span>
              ${s.noSummary && !jobs ? '<span class="tag warn">No summary</span>' : ''}
              <b class="amount">${money(s.earnings)}</b>${CHEVRON}
            </a>`;
        }).join('')}
        </div>
      </div>`;
  }
  html += `<button class="btn tonal" onclick="location.hash='#add'">+ Add a past shift</button>`;
  view.innerHTML = html;
}

// ---------- Settings & data ----------

// "Android app · build 9 (b8a767a) · built 29 Nov 19:20" for an installed APK; "Browser version" otherwise.
function buildLabel() {
  const build = window.APP_BUILD;
  if (!window.NativeTracking && !build?.run) return 'Browser version';
  if (!build?.run) return 'Android app · local build';
  const when = Number.isFinite(+new Date(build.builtAt)) ? ` · built ${dateLabel(build.builtAt)} ${timeLabel(build.builtAt)}` : '';
  return `Android app · build ${build.run}${build.commit ? ` (${build.commit})` : ''}${when}`;
}

// Settings are list rows; tapping one opens a bottom sheet with a single large number box. The hidden form #sf holds the values.
const SETTING_ROWS = {
  fuelPrice: { label: 'Petrol price', unit: '£ per litre', step: '0.001', show: (v) => `£${(Math.round(v * 1000) / 1000).toFixed(Math.round(v * 100) === v * 100 ? 2 : 3)} / litre` },
  mpg: { label: 'Average MPG', unit: 'miles per gallon (UK)', step: '0.1', show: (v) => `${num(v)} mpg` },
  maintPence: { label: 'Maintenance', unit: 'pence per mile (5–10p is typical)', step: '0.1', show: (v) => `${num(v)}p / mile` },
  insurancePerHour: { label: 'Insurance', unit: '£ per hour on shift', step: '0.01', show: (v) => `${money(v)} / hour` },
  goodPerHour: { label: 'Worth taking from', unit: '£ per hour', step: '0.01', show: (v) => `${money(v)} / hr` },
  okPerHour: { label: 'Borderline from', unit: '£ per hour', step: '0.01', show: (v) => `${money(v)} / hr` },
  townMph: { label: 'Average town speed', unit: 'miles per hour', step: '1', show: (v) => `${num(v)} mph` },
  stopMins: { label: 'Stop time per order', unit: 'minutes, for restaurants you haven’t timed', step: '1', show: (v) => `${num(v)} min` },
  handoverMins: { label: 'Parking & handover', unit: 'minutes', step: '1', show: (v) => `${num(v)} min` },
};
const CHEVRON = '<svg class="row-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

// A native-style bottom sheet for editing one number. Resolves to the new text, or null if cancelled.
function numberSheet({ title, unit, step, value, validate }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'app-sheet'; dialog.dataset.appSheet = ''; dialog.setAttribute('aria-labelledby', 'sheet-title');
    dialog.innerHTML = `<form novalidate><div class="grab" aria-hidden="true"></div>
      <h2 id="sheet-title">${esc(title)}</h2><p class="muted">${esc(unit)}</p>
      <input id="sheet-input" type="number" inputmode="decimal" step="${esc(step)}" min="0" value="${esc(value)}" aria-label="${esc(title)}">
      <p class="error" id="sheet-error" role="alert" hidden></p>
      <div class="sheet-actions"><button type="button" class="btn tonal" data-sheet-cancel>Cancel</button><button type="submit" class="btn primary" data-sheet-save>Save</button></div></form>`;
    const finish = (result) => { dialog.close(); dialog.remove(); try { previous?.focus?.(); } catch {} resolve(result); };
    dialog.querySelector('[data-sheet-cancel]').onclick = () => finish(null);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(null); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) finish(null); });
    dialog.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      const text = dialog.querySelector('#sheet-input').value.trim();
      const problem = text === '' ? '' : validate?.(parseFloat(text));
      if (problem) { const el = dialog.querySelector('#sheet-error'); el.textContent = problem; el.hidden = false; return; }
      finish(text);
    };
    document.body.appendChild(dialog);
    dialog.showModal();
    const input = dialog.querySelector('#sheet-input'); input.focus(); input.select();
  });
}

function renderSettings(view) {
  const s = store.settings;
  const settingRow = (name) => `<button type="button" class="setting-row" data-setting="${name}"><span class="row-text"><b>${SETTING_ROWS[name].label}</b></span><span class="row-value" data-value-for="${name}">${SETTING_ROWS[name].show(s[name])}</span>${CHEVRON}</button>`;
  const hiddenInput = (name) => `<input name="${name}" type="number" step="${SETTING_ROWS[name].step}" min="0" value="${esc(s[name])}" tabindex="-1">`;
  const lastBackup = store.lastBackup ? `${dateLabel(store.lastBackup)} (${Math.floor(hoursSince(store.lastBackup) / 24)} days ago)` : 'never';
  const dataIcon = (path) => `<span class="row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></span>`;

  view.innerHTML = `
    <a class="row-link" id="learning-link" href="#learning"><span class="row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 18l4-6 4 3 4-8 4 5"/></svg></span><span class="row-text"><b>How it’s learning</b><small>Profit per hour, waits, areas</small></span>${CHEVRON}</a>
    <form id="sf" hidden novalidate>${Object.keys(SETTING_ROWS).map(hiddenInput).join('')}</form>
    <h2 class="list-title">Your costs</h2>
    <div class="row-list">${['fuelPrice', 'mpg', 'maintPence', 'insurancePerHour'].map(settingRow).join('')}</div>
    <div id="derived" class="list-note small"></div>
    <h2 class="list-title">Decision colours</h2>
    <div class="row-list">${['goodPerHour', 'okPerHour'].map(settingRow).join('')}</div>

    <h2 class="list-title">Order estimates</h2>
    <div class="row-list">${['townMph', 'stopMins', 'handoverMins'].map(settingRow).join('')}</div>

    <h2 class="list-title">Your data</h2>
    <div class="row-list">
      <button type="button" class="setting-row" id="backup">${dataIcon('M12 4v11M7 10l5 5 5-5M5 20h14')}<span class="row-text"><b>Download backup file</b><small>Last backup: ${lastBackup}</small></span>${CHEVRON}</button>
      <button type="button" class="setting-row" id="restore">${dataIcon('M12 20V9M7 14l5-5 5 5M5 4h14')}<span class="row-text"><b>Restore from backup file</b><small>Replaces everything on this phone</small></span>${CHEVRON}</button>
      <button type="button" class="setting-row" id="csv">${dataIcon('M5 4h14v16H5zM9 9h6M9 13h6')}<span class="row-text"><b>Export shifts as spreadsheet (CSV)</b></span>${CHEVRON}</button>
      <input type="file" id="file" accept=".json,application/json" hidden>
    </div>
    <p class="muted small list-note">Stored only on this phone. Back up now and then: uninstalling deletes everything.</p>
    <p class="center"><a class="btn link" href="privacy.html" target="_blank" rel="noopener">Privacy</a> <a class="btn link" href="terms.html" target="_blank" rel="noopener">Terms</a></p>
    <p class="muted small center" id="build-info">${esc(buildLabel())}</p>`;

  const f = $('#sf');
  // A box left empty keeps its previous value rather than becoming 0.
  const read = () => {
    const saved = store.settings;
    return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => {
      const v = parseFloat(f[k].value);
      return [k, isNaN(v) ? saved[k] : Math.max(0, v)];
    }));
  };
  const updateDerived = () => {
    const d = read();
    $('#derived').innerHTML = `Fuel cost per mile: <b>${money(fuelCostPerMile(d))}</b>. Costs only affect new shifts.`;
  };
  const refreshRows = () => {
    const d = store.settings;
    document.querySelectorAll('[data-value-for]').forEach((el) => { el.textContent = SETTING_ROWS[el.dataset.valueFor].show(d[el.dataset.valueFor]); });
    updateDerived();
  };
  document.querySelectorAll('.setting-row[data-setting]').forEach((row) => {
    row.onclick = async () => {
      const name = row.dataset.setting, spec = SETTING_ROWS[name];
      const text = await numberSheet({ title: spec.label, unit: spec.unit, step: spec.step, value: store.settings[name], validate: (v) => (Number.isNaN(v) ? 'Enter a number.' : name === 'mpg' && v <= 0 ? 'MPG must be more than 0' : v < 0 ? 'Enter 0 or more.' : '') });
      if (text === null || text === '') return;
      f[name].value = text;
      store.settings = { ...store.settings, ...read() };
      refreshRows();
      toast('Saved');
    };
  });
  updateDerived();

  $('#csv').onclick = exportCsv;
  $('#backup').onclick = exportBackup;
  $('#restore').onclick = () => $('#file').click();
  $('#file').onchange = (e) => { importBackup(e.target.files[0]); e.target.value = ''; };
}

async function download(filename, text, type) {
  if(window.NativeTracking)return window.NativeTracking.exportFile(filename,text,type,filename.startsWith('shift-profit-backup-'));
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

const today = () => new Date().toISOString().slice(0, 10);

function exportCsv() {
  const shifts = store.shifts;
  if (!shifts.length) return toast('No shifts to export yet');
  const cols = ['date', 'start', 'end', 'hours', 'start_odometer', 'end_odometer', 'miles', 'earnings',
    'fuel_litres', 'fuel_cost', 'maintenance', 'insurance', 'total_costs', 'profit', 'profit_per_hour',
    'petrol_price', 'mpg', 'note'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const f2 = (n) => n.toFixed(2);
  const rows = [...shifts].reverse().map((s) => {
    const r = calcShift(s);
    return [toLocalInput(s.start).slice(0, 10), timeLabel(s.start), timeLabel(s.end), f2(r.hours), s.startOdo, s.endOdo,
      r.miles, f2(r.earnings), f2(r.litres), f2(r.fuel), f2(r.maintenance), f2(r.insurance), f2(r.costs), f2(r.profit),
      f2(r.profitPerHour), s.settings.fuelPrice, s.settings.mpg, s.note].map(q).join(',');
  });
  download(`shifts-${today()}.csv`, [cols.join(','), ...rows].join('\n'), 'text/csv');
}

async function exportBackup() {
  const data = { app: 'shift-profit', version: 3, exportedAt: new Date().toISOString(), settings: store.settings, shifts: store.shifts, deliveries: store.deliveries, offers: store.offers, order: store.order, active: store.active, places: store.places, area: store.area, platforms: store.platforms, selectedPlatform: store.platform, captureDeliveryLocation:true, workflowMode:'auto' };
  if(!await download(`shift-profit-backup-${today()}.json`, JSON.stringify(data, null, 2), 'application/json'))return;
  store.lastBackup = new Date().toISOString();
  toast(window.NativeTracking?'Backup saved to your chosen location':'Backup saved to your Downloads folder');
}

async function importBackup(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'shift-profit' || !Array.isArray(data.shifts)) throw new Error('bad file');
    const shifts = data.shifts
      .filter((s) => s && s.id && !isNaN(new Date(s.start)) && !isNaN(new Date(s.end)))
      .map((s) => ({ ...s, settings: { ...DEFAULT_SETTINGS, ...s.settings } }));
    const places = (Array.isArray(data.places) ? data.places : [])
      .filter((p) => p && p.id && p.name)
      .map((p) => ({ area: '', note: '', parkType: '', parkLimit: '', ease: '', spot: null, ...p, waits: Array.isArray(p.waits) ? p.waits : [] }));
    const deliveries = (Array.isArray(data.deliveries) ? data.deliveries : [])
      .filter((d) => d && d.id && (d.workflowMode === 'simple' || (d.collectedAt && !isNaN(new Date(d.collectedAt)))) && d.completedAt && !isNaN(new Date(d.completedAt)));
    const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    if (!await confirmDialog(`Restore ${count(shifts.length, 'shift')} and ${count(places.length, 'place')} from this backup? It also contains ${count(deliveries.length, 'completed delivery')}. This replaces all records and the current order on the phone.`, { ok: 'Restore', cancel: 'Cancel', danger: true })) return;
    if(window.NativeTracking)await window.NativeTracking.restore(data);
    store.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    store.shifts = shifts;
    store.places = places;
    store.deliveries = deliveries;
    store.offers = (Array.isArray(data.offers) ? data.offers : []).filter((o) => o && o.id && Number.isFinite(+new Date(o.at)) && Number.isFinite(+o.fee));
    store.platforms = data.platforms;
    store.platform = 'just-eat';
    store.order = { ...EMPTY_ORDER }; // a job half-way through an older workflow is not carried over
    if (data.area && isFinite(data.area.lat) && isFinite(data.area.lon)) store.area = data.area;
    store.active = data.active || null;
    toast('Backup restored');
    render();
  } catch {
    toast("That doesn't look like a Shift Profit backup file");
  }
}

// ---------- Start up ----------

// Older versions could leave a Simple or Detailed job half-way through, or "All" selected as the provider. Neither exists any more.
try {
  if (store.order && (store.order.step !== 'offer' || store.order.acceptedAt)) store.order = { ...EMPTY_ORDER };
  if (store.platform !== 'just-eat') store.platform = 'just-eat';
} catch { /* storage unavailable: nothing to tidy */ }

render();

if ('serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.()) {
  // When an update takes over, reload to show it, but only on screens where
  // nothing can be half typed. Elsewhere it shows next time the app opens.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && /^(#home|#history)?$/.test(location.hash)) location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // Once the app is up, quietly save the offline screenshot reader so it's ready on a shift.
  navigator.serviceWorker.ready.then((r) => setTimeout(() => r.active?.postMessage('warm-ocr'), 3000)).catch(() => {});
}
// Ask Chrome not to clear our data when the phone is low on space.
navigator.storage?.persist?.().catch(() => {});
