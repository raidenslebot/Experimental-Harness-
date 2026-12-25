// The weekly limit and the 5-hour limit as one plan. Both fill from the same work, so how much of the week one percent of a
// 5-hour window takes can be read off any two readings that show both. Nothing here is assumed: percentages come in steps, so
// every pair of readings gives a range, and the ranges narrow each other down. Pure arithmetic: no files, no clock.
export const WINDOW = 5 * 36e5;
const near = (a, b) => Math.abs((a || 0) - (b || 0)) < 6e4;
// How far off the difference of two readings can be: they are shown in whole percents, or in the decimals they carry.
const grain = (...n) => Math.max(...n.map((x) => 10 ** -(String(x).split('.')[1]?.length || 0)));

// rows: { at, five: { used, resets }, week: { used, resets } }, oldest first. Returns stretches in which nothing was reset.
function stretches(rows) {
  const out = [];
  for (const r of rows) {
    const s = out.at(-1), b = s?.at(-1);
    if (b && near(b.five.resets, r.five.resets) && near(b.week.resets, r.week.resets) && r.five.used >= b.five.used && r.week.used >= b.week.used) s.push(r);
    else out.push([r]);
  }
  return out;
}
// Percent of the week for each percent of a 5-hour window: { low, high, best }, or null while the readings can't tell.
// The newest stretch counts first. Where an older one contradicts it, the limits themselves were changed in between, so
// everything older is left out and "since" says from when on it holds.
export function learn(rows) {
  const s = stretches(rows), spans = [];
  for (let i = s.length - 1; i >= 0; i -= 1) {
    const a = s[i][0], b = s[i].at(-1), before = s[i - 1]?.at(-1);
    spans.push({ at: a.at, week: b.week.used - a.week.used, least: b.five.used - a.five.used, most: b.five.used - a.five.used, e: grain(a.five.used, b.five.used, a.week.used, b.week.used) });
    // From the last reading of one window to the next window: what the first one still took, and windows nobody read, are
    // unknown, but they can't have taken more than what was left in them. So this gives a least cost only: a reset of both
    // limits that nobody saw would hide there, and then the week took more than it shows.
    if (before && near(before.week.resets, b.week.resets) && b.five.resets - before.five.resets >= 6e4 && b.week.used >= before.week.used) {
      const unseen = Math.max(0, Math.floor((b.five.resets - WINDOW - before.five.resets) / WINDOW + 1e-6));
      spans.push({ at: before.at, week: b.week.used - before.week.used, least: 0, most: b.five.used + 100 - before.five.used + 100 * unseen, e: grain(before.five.used, b.five.used, before.week.used, b.week.used) });
    }
  }
  let low = 0, high = Infinity, since = null, changed = false;
  for (const x of spans) {
    const l = Math.max(0, (x.week - x.e) / (x.most + x.e)), h = x.least > x.e ? (x.week + x.e) / (x.least - x.e) : Infinity;
    if (Math.max(low, l) > Math.min(high, h)) { changed = true; break; }
    low = Math.max(low, l); high = Math.min(high, h); since = x.at;
  }
  return high === Infinity || high <= 0 ? null : { low, high, best: (low + high) / 2, since, changed };
}
// The share of 5-hour windows that were used at all since the first reading of the last seven days, and out of how many.
export function worked(rows, now) {
  const from = rows.find((r) => r.at > now - 7 * 864e5 && r.five.resets);
  if (!from) return { share: 1, seen: 0, possible: 0 };
  const seen = new Set(rows.filter((r) => r.at >= from.at && r.five.used > 0 && r.five.resets).map((r) => Math.round(r.five.resets / 6e4 / 5))).size;
  const possible = Math.max(1, Math.max(now, rows.at(-1).five.resets) - (from.five.resets - WINDOW)) / WINDOW;
  return { share: Math.min(1, Math.max(seen, 1) / possible), seen, possible };
}

// How far this window may go so that the week reaches its goal at its moment, with the rest spread evenly over the windows
// that are left. full: how far a window goes at most (usage.target). five: this window, or null when none is running.
export function weekPlan({ now, week, five, full, target, lead, cost, share = 1 }) {
  const end = week.resets - lead * 6e4, room = target - week.used, running = five && five.resets > now ? five : null;
  const base = { used: week.used, resets: week.resets, target, end, room, cost };
  if (room <= 0) return { ...base, done: true, goal: 0 };
  if (!cost || end <= now) return { ...base, goal: full, open: !cost };
  const used = running?.used || 0, start = running ? running.resets - WINDOW : now, next = running ? running.resets : now;
  const here = running ? full * Math.min(1, Math.max(0, end - start) / WINDOW) : 0, later = (Math.max(0, end - next) / WINDOW) * full * share;
  const at = (c) => {
    // Counted from the start of this window, so that the goal stands still while the window fills.
    const need = (room + c * used) / c, part = need / (here + later);
    return { goal: Math.min(full, part * full), part, need, reach: week.used + c * (Math.max(0, here - used) + later) };
  };
  const m = at(cost.best), left = m.need - used, inThis = running ? Math.max(0, here - used) : 0;
  // When the week would be used up if every window were filled.
  const dry = left <= inThis ? (running ? running.resets : next) : next + ((left - inThis) / (full * share)) * WINDOW;
  return { ...base, goal: m.goal, range: [at(cost.high).goal, at(cost.low).goal], part: m.part, reach: Math.min(100, m.reach), windows: { worth: Math.max(0, left) / full, left: later / full + (running && here ? inThis / full : 0) }, dry: dry < end ? dry : null, over: running ? (used - m.goal) * cost.best : 0 };
}
