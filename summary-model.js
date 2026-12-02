'use strict';

// Reads the text of a Just Eat earnings summary screenshot ("Friday 27 November", total, breakdown, Delivery Runs list).
// Pure text handling: no network, storage or location. Amounts are kept as whole pence to avoid rounding drift.
const SummaryModel = (() => {
  const pence = text => Math.round(Number(String(text).replace(',', '.')) * 100);
  const amountIn = line => { const m = String(line).match(/£\s*(\d+[.,]\d{2})/); return m ? pence(m[1]) : null; };
  const ID = /#\s*(\d{3,5})\s*(\d{4,6})\b/;
  const DAY = /^(?:mon|tues?|wednes|thurs?|fri|satur|sun)day\s+(\d{1,2})\s+([A-Za-z]{3,9})/i;
  const BREAKDOWN = [['transit', /^transit\s+pay/i], ['bonus', /^bonus\b/i], ['reimbursements', /^reimbursements?/i], ['tips', /^tips?\b/i]];

  // Restaurant text as printed: "Name - Branch City (Name - Branch City)"; keep the first copy, joined across wrapped lines.
  const cleanName = text => String(text).replace(/\(.*$/, '').replace(/[>›»]+\s*$/, '').replace(/\s+/g, ' ').trim();

  function parse(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/^[\s|]+|[\s|]+$/g, '')).filter(Boolean);
    const out = { day: null, total: null, breakdown: {}, runs: [], warnings: [] };
    let current = null, inRuns = false;
    const finish = () => { current = null; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const id = line.match(ID);
      if (id) {
        inRuns = true;
        const key = id[1] + ' ' + id[2], status = (line.replace(ID, '').trim().match(/^[A-Za-z]+/) || ['Delivered'])[0];
        // Further order ids before an amount belong to the same run (one payment for several orders).
        // Only when no restaurant name has been read in between: "Delivered" with a name below it is a new run, even if its amount comes later.
        if (current && current.amount === null && !current.restaurant) { current.ids.push(key); }
        else { current = { ids: [key], status, restaurant: '', amount: null }; out.runs.push(current); }
        continue;
      }
      if (!inRuns) {
        const day = line.match(DAY);
        if (day && !out.day) { out.day = { dayOfMonth: Number(day[1]), month: day[2].toLowerCase().slice(0, 3), text: line }; continue; }
        if (/^total\s+earnings/i.test(line)) {
          const before = amountIn(lines[i - 1] || ''), after = amountIn(lines[i + 1] || '');
          out.total = before !== null ? before : after;
          continue;
        }
        for (const [name, pattern] of BREAKDOWN) {
          if (!pattern.test(line)) continue;
          const same = amountIn(line), next = amountIn(lines[i + 1] || '');
          const value = same !== null ? same : next;
          if (value !== null) out.breakdown[name] = value;
        }
        continue;
      }
      if (!current) continue;
      const amount = amountIn(line);
      // A bare amount (read in a separate block from the names) belongs to the oldest run still waiting for one.
      if (amount !== null && !line.slice(0, line.indexOf('£')).replace(/[^A-Za-z]/g, '')) {
        const waiting = out.runs.find(r => r.amount === null);
        if (waiting) { waiting.amount = amount; continue; }
      }
      if (current.amount === null) {
        const beforeAmount = amount !== null ? line.slice(0, line.indexOf('£')) : line;
        const name = cleanName(beforeAmount);
        if (name && !/^[()]/.test(beforeAmount.trim()) && !/^delivery\s+runs/i.test(name)) current.restaurant = (current.restaurant ? current.restaurant + ' ' : '') + name;
        if (amount !== null) current.amount = amount;
      }
      else if (!current.restaurant && amount === null && !/^[()]/.test(line)) current.restaurant = cleanName(line); // amount was read before the name
      // Otherwise the remaining lines are the repeated name in brackets: ignored.
    }
    if (!out.runs.length) out.warnings.push('No delivery runs found in this screenshot.');
    for (const run of out.runs) {
      run.restaurant = run.restaurant.trim();
      run.orders = run.ids.length;
      if (run.amount === null) out.warnings.push('Could not read the amount for order ' + run.ids[0] + '.');
    }
    return out;
  }

  // Several screenshots of one day: de-duplicate overlapping runs by order id, take the header from whichever has it,
  // and check the runs add up to the stated total so the user knows if a screenshot is missing.
  function merge(parts) {
    const seen = new Map(), warnings = [];
    let day = null, total = null, breakdown = {};
    for (const part of parts) {
      day = day || part.day;
      if (part.total !== null && total === null) { total = part.total; breakdown = part.breakdown; }
      warnings.push(...part.warnings);
      for (const run of part.runs) {
        const keys = run.ids;
        const existing = keys.map(k => seen.get(k)).find(Boolean);
        if (existing) { if (existing.amount === null && run.amount !== null) existing.amount = run.amount; continue; }
        const copy = { ...run, ids: [...run.ids] };
        keys.forEach(k => seen.set(k, copy));
        seen.set('run:' + keys.join('+'), copy);
      }
    }
    const runs = [...new Set([...seen.values()])];
    const counted = runs.filter(r => r.status.toLowerCase() === 'delivered' && r.amount !== null);
    const sum = counted.reduce((s, r) => s + r.amount, 0);
    const gap = total === null ? null : total - sum, missing = gap === null ? null : Math.abs(gap) <= 1 ? 0 : gap;
    return { day, total, breakdown, runs, sum, missing, orders: counted.reduce((s, r) => s + r.orders, 0), warnings: [...new Set(warnings)] };
  }

  return { parse, merge, pence };
})();
if (typeof module !== 'undefined') module.exports = SummaryModel;
