// The account's usage limits: how much is used, when they reset, and what pace reaches the goal without running out.
// Every time is kept as an absolute moment (seconds since 1970). Time zones matter only when a time is shown, and the
// computer's own clock is compared with a server's, because a clock or zone that is off makes every countdown wrong.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { costOf, isForeign, prices, transcriptDirs, transcripts } from './meter.mjs';
import { events, isAgentFile, placeOf } from '../core/transcript.mjs';
import { appendLine, keptJson, Problem, readJson, readLines, short, STATE, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { learn, WINDOW, weekPlan, worked } from './week.mjs';

const READINGS = path.join(STATE, 'usage.jsonl'), SEEN = path.join(STATE, 'usage-seen.json'), CLOCK = path.join(STATE, 'clock.json');
// A weekly limit of one seat alone is not the week's limit.
const week = (label) => { const own = /fable|opus|sonnet|haiku/i.exec(label)?.[0].toLowerCase(); return own ? `seven_day_${own}` : 'seven_day'; };
const LIMITS = { five_hour: '5-hour limit', seven_day: 'weekly limit', spend_limit: 'spend limit' };

// The real time, in ms: the computer's clock corrected by what a server's clock said.
export const realNow = () => Date.now() + (keptJson(CLOCK, null)?.offMs || 0);
// How far the computer's clock is ahead of the real time, in ms, or null while nobody has compared it.
export const clockAhead = () => { const c = keptJson(CLOCK, null); return c ? -c.offMs || 0 : null; };
export async function checkClock(hosts = ['https://api.anthropic.com', 'https://www.google.com', 'https://github.com']) {
  for (const h of hosts) try {
    const before = Date.now();
    const r = await fetch(h, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(5000) });
    const after = Date.now(), server = Date.parse(r.headers.get('date'));
    if (!server) continue;
    // The header has whole seconds, so a smaller difference than the request itself plus that second means nothing.
    const off = server - (before + after) / 2, noise = (after - before) / 2 + 1000;
    const c = { at: new Date().toISOString(), host: h, offMs: Math.abs(off) <= noise ? 0 : Math.round(off) };
    writeJson(CLOCK, c);
    return c;
  } catch { /* try the next one */ }
  return null;
}
export const zone = () => config().timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
// "Etc/GMT+8" and the like are fixed offsets without daylight saving, with the sign the other way round.
export const fixedZone = (z = zone()) => /^(?:Etc\/)?(?:GMT|UTC)(?:[+-]\d+)?$|^Etc\//.test(z);
export const showTime = (ms, z = zone()) => new Intl.DateTimeFormat('en-US', { timeZone: z, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(ms);
const span = (min) => { const m = Math.max(0, Math.round(min)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

// Any of the forms a reset time comes in, as ms since 1970.
export function parseReset(v, base = realNow()) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number' || /^\d+(?:\.\d+)?$/.test(v)) return Number(v) * (Number(v) > 1e11 ? 1 : 1000);
  const iso = Date.parse(v);
  if (/\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(iso)) return iso;
  // Text such as "2:30pm (America/Los_Angeles)": the next moment at which the clocks of that zone show this time.
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*\(?([A-Za-z_]+(?:\/[\w+-]+)*)?\)?/i.exec(v);
  if (!m) return null;
  const want = ((+m[1] % 12) + (/pm/i.test(m[3] || '') ? 12 : m[3] ? 0 : +m[1] >= 12 ? 12 : 0)) * 60 + +(m[2] || 0);
  const z = m[4] || zone();
  let fmt; try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hour12: false }); } catch { return null; }
  const start = Math.ceil(base / 6e4) * 6e4;
  for (let t = start; t <= start + 864e5; t += 6e4) { const [h, mi] = fmt.format(t).split(':').map(Number); if (h * 60 + mi === want) return t; }
  return null;
}

// Stores a reading. limits: { five_hour: { used, resets }, seven_day: ... }; used in percent, resets in any form. at: the real
// moment it was true.
export function saveReading(limits, source, at = realNow()) {
  const out = {};
  for (const [k, l] of Object.entries(limits || {})) { const used = Number(l?.used ?? l?.used_percentage ?? l?.utilization), resets = parseReset(l?.resets ?? l?.resets_at); if (Number.isFinite(used)) out[k] = { used, resets }; }
  if (!Object.keys(out).length) return null;
  const last = latest();
  if (last && JSON.stringify(last.limits) === JSON.stringify(out) && last.source === source) { writeJson(SEEN, { at }); return last; }
  const r = { at, source, limits: out };
  appendLine(READINGS, r);
  return r;
}
// Finds the limits inside whatever a tool answered: objects with a percentage and a reset time.
export function readAnswer(answer, source) {
  let v = answer;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return fromText(v, source); } }
  const found = {};
  const walk = (o, name) => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.text === 'string' && !('used_percentage' in o)) { try { walk(JSON.parse(o.text), name); } catch { const t = textLimits(o.text); Object.assign(found, t); } }
    const used = o.used_percentage ?? o.utilization ?? o.percent_used ?? o.percentUsed ?? o.usedPercent ?? o.percent;
    const resets = o.resets_at ?? o.resetsAt ?? o.reset_at ?? o.resetAt ?? o.reset;
    if (Number.isFinite(Number(used)) && used !== null && used !== undefined) { const label = `${name} ${o.name || ''} ${o.type || ''} ${o.window || ''} ${o.label || ''}`.toLowerCase(); const key = /week|seven|7.?d/.test(label) ? week(label) : /spend|month|extra/.test(label) ? 'spend_limit' : /5.?h|five|session/.test(label) ? 'five_hour' : ''; if (key && !found[key]) found[key] = { used: Number(used), resets }; }
    for (const [k, x] of Object.entries(o)) if (x && typeof x === 'object') walk(x, k);
  };
  walk(v, '');
  return saveReading(found, source);
}
function textLimits(t) {
  const out = {};
  for (const l of t.split('\n')) { const p = /(\d+(?:\.\d+)?)\s*%/.exec(l); if (!p) continue; const key = /5[\s-]*h|five|session/i.test(l) ? 'five_hour' : /week|7[\s-]*d|seven/i.test(l) ? week(l) : ''; if (key && !out[key]) out[key] = { used: +p[1], resets: /resets?\s*(?:at|in|:)?\s*(.+)$/i.exec(l)?.[1] }; }
  return out;
}
const fromText = (t, source) => saveReading(textLimits(t), source);
// "You've hit your session limit · resets 2:30pm (Zone)": the limit is used up.
export function fromLimitMessage(t) { const m = /hit your (session|weekly|[\w ]+?) limit.*?resets?\s+(.+)/i.exec(t); return m ? saveReading({ [/week/i.test(m[1]) ? week(m[1]) : 'five_hour']: { used: 100, resets: m[2] } }, 'limit message') : null; }

// The mod inside the app writes down the plan's own limits. That is the best source there is, so it is taken in whenever
// it is newer than what is known.
const FROM_APP = path.join(STATE, 'limits.json'); let taken = 0;
function takeIn() {
  const x = keptJson(FROM_APP, null);
  if (!x?.limits || x.at <= taken) return;
  taken = x.at;
  const at = x.at + realNow() - Date.now(), known = Math.max(readLines(READINGS).at(-1)?.at || 0, keptJson(SEEN, null)?.at || 0);
  if (at > known) saveReading(Object.fromEntries(x.limits.filter((l) => /^(?:five_hour|seven_day)$/.test(l.kind)).map((l) => [l.kind, { used: l.percentUsed, resets: l.resetsAt }])), 'the app itself', at);
}
const all = () => { if (!busy) { busy = true; try { takeIn(); } finally { busy = false; } } return readLines(READINGS); };
let busy = false;
export const latest = () => all().at(-1) || null;
// The newest reading of one limit whose window has not ended yet.
export function limit(kind = 'five_hour') {
  const now = realNow();
  const r = all().findLast((x) => x.limits[kind]);
  if (!r) return null;
  const l = r.limits[kind];
  const seen = keptJson(SEEN, null)?.at;
  return { ...l, at: r === latest() && seen ? Math.max(r.at, seen) : r.at, source: r.source, over: !!l.resets && l.resets <= now, minutesLeft: l.resets ? (l.resets - now) / 6e4 : null };
}

// Percent per minute over the recent readings of the same window.
function pace(kind = 'five_hour') {
  const w = value('usage.window'), cur = limit(kind);
  if (w === null || !cur || cur.over) return null;
  const e = kind === 'five_hour' ? estimated(cur) : null;
  if (e && e.pace !== null && e.pace !== undefined) return e.pace;
  const from = realNow() - w * 6e4;
  const same = all().filter((r) => r.limits[kind] && Math.abs((r.limits[kind].resets || 0) - (cur.resets || 0)) < 6e4);
  const older = same.filter((r) => r.at <= from).at(-1), rows = [...(older ? [older] : []), ...same.filter((r) => r.at > from)];
  if (rows.length < 2) return null;
  const minutes = (Math.max(cur.at, rows.at(-1).at) - rows[0].at) / 6e4;
  return minutes > 0 ? (rows.at(-1).limits[kind].used - rows[0].limits[kind].used) / minutes : null;
}
// What every session on this computer has used since a moment, minute by minute. Only the lines added since the last
// count are read. "cost" is in dollars where the price of the model is recorded, which is how the limits weigh models too.
export function counted(ms) {
  const file = path.join(STATE, 'usage-minutes.json'), known = readJson(file, null);
  const m = known && known.from <= ms ? known : { from: ms, files: {}, minutes: {} };
  const list = prices(), offset = realNow() - Date.now();
  for (const dir of transcriptDirs(true)) for (const f of transcripts(dir)) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs + offset < m.from) continue;
    const x = m.files[f] || (m.files[f] = { next: 0, agent: isAgentFile(f), id: '', size: 0, cost: 0, sum: 0 });
    if (st.size === x.next) continue;
    const place = { from: x.next || placeOf(f, m.from - offset) };
    for (const e of events(f, place)) {
      const u = e.type === 'assistant' && e.message?.usage, at = Date.parse(e.timestamp) + offset;
      if (!u || !(at >= m.from) || isForeign(e.message.model)) continue;
      const v = { input: u.input_tokens || 0, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0, output: u.output_tokens || 0 };
      const now = { size: v.input + v.write + v.output, cost: costOf(e.message.model, v, list) };
      // One answer is written as several lines that repeat its use; only what is new counts.
      const old = x.id === e.message.id ? x : { size: 0, cost: 0 };
      const t = Math.max(0, now.size - old.size), c = now.cost === null ? null : Math.max(0, now.cost - (old.cost || 0));
      const key = Math.floor(at / 6e4), b = m.minutes[key] || (m.minutes[key] = { main: 0, agents: 0, cost: 0, unpriced: 0, by: {} });
      b[x.agent ? 'agents' : 'main'] += t; x.sum += t;
      if (c === null) b.unpriced += t; else { b.cost += c; (b.by ||= {})[e.message.model] = (b.by[e.message.model] || 0) + c; }
      Object.assign(x, { id: e.message.id, size: Math.max(now.size, old.size), cost: Math.max(now.cost || 0, old.cost || 0) });
    }
    x.next = place.next;
  }
  // Minutes before the oldest moment anyone still asks about are of no use.
  const l = limit(), begin = l?.resets ? Math.min(ms, l.resets - 5 * 36e5) : ms;
  for (const k of Object.keys(m.minutes)) if (k * 6e4 < begin - 6e4) delete m.minutes[k];
  m.from = Math.max(m.from, begin);
  writeJson(file, m);
  return m;
}
const between = (m, a, b) => { const o = { main: 0, agents: 0, cost: 0, unpriced: 0 }; for (const [k, v] of Object.entries(m.minutes)) if (k * 6e4 >= a && k * 6e4 < b) for (const x of Object.keys(o)) o[x] += v[x]; return o; };
const seats = (m, a, b) => { const o = {}; for (const [k, v] of Object.entries(m.minutes)) if (k * 6e4 >= a && k * 6e4 < b) for (const [s, c] of Object.entries(v.by || {})) o[s] = (o[s] || 0) + c; return o; };
const ESTIMATE = path.join(STATE, 'usage-estimate.json');
// The share used right now: the last reading plus what was used here since, at the rate the readings of this window show.
export function estimate() {
  const l = limit();
  if (!l || l.over || !l.resets) return null;
  const begin = l.resets - 5 * 36e5, m = counted(begin);
  const rows = [{ at: begin, used: 0 }, ...all().filter((r) => r.limits.five_hour && Math.abs((r.limits.five_hour.resets || 0) - l.resets) < 6e4).map((r) => ({ at: r.at, used: r.limits.five_hour.used }))];
  const first = rows.length > 2 ? rows[1] : rows[0], last = rows.at(-1), done = between(m, first.at, last.at), since = between(m, last.at, Infinity);
  const unit = done.unpriced || since.unpriced ? (x) => x.main + x.agents : (x) => x.cost;
  const per = last.used > first.used && unit(done) ? unit(done) / (last.used - first.used) : null;
  const w = value('usage.window'), nowMs = realNow(), recent = w === null ? null : between(m, nowMs - w * 6e4, Infinity);
  const sizes = Object.values(m.files).filter((f) => f.agent && f.sum).map((f) => f.sum).sort((a, b) => a - b), whole = between(m, begin, Infinity);
  const e = { at: realNow(), resets: l.resets, used: per === null ? l.used : Math.min(100, Math.round((l.used + unit(since) / per) * 10) / 10), read: l.used, readAt: l.at, main: whole.main, agents: whole.agents, perPercent: per === null ? null : (done.main + done.agents) / (last.used - first.used), agentSize: sizes[Math.floor(sizes.length / 2)] || null, by: last.at > first.at ? seats(m, first.at, last.at) : {}, moved: last.used - first.used, pace: per === null || !recent ? null : unit(recent) / per / Math.min(w, Math.max(1, (nowMs - begin) / 6e4)) };
  writeJson(ESTIMATE, e);
  return e;
}
// The last estimate if it belongs to this window and is newer than the reading.
const estimated = (l) => { const e = keptJson(ESTIMATE, null); return e && l.resets && Math.abs(e.resets - l.resets) < 6e4 && e.at >= l.at ? e : null; };

// Everything known about the week: how much of it a window costs, and how far this window may go because of it.
function weekNow(l) {
  const w = limit('seven_day'), target = value('week.target'), lead = value('week.lead'), full = value('usage.target');
  if (!w || w.over || !w.resets || target === null || lead === null || full === null) return null;
  const rows = all().filter((r) => r.limits.five_hour?.resets && r.limits.seven_day?.resets).map((r) => ({ at: r.at, five: r.limits.five_hour, week: r.limits.seven_day }));
  const now = realNow(), known = learn(rows), habit = worked(rows, now), five = l && !l.over && l.resets ? { used: l.used, resets: l.resets } : null;
  // The week moves with the window, so what was counted since the week was read is added to it as well.
  const then = five && rows.findLast((r) => Math.abs(r.five.resets - five.resets) < 6e4), since = known && then && then.week.used === w.used ? Math.max(0, five.used - then.five.used) : 0;
  const used = Math.min(100, w.used + since * (known?.best || 0));
  return { ...weekPlan({ now, week: { used, resets: w.resets }, five, full, target, lead, cost: known, share: habit.share }), read: w.used, lead, habit, at: w.at };
}
// target is the goal of this window: the human's for every window, or less where the week needs it (by: 'week'). alone: only
// tier 1 works, until "until". held: the week is too far ahead for anybody new.
export function plan() {
  const full = value('usage.target'), lead = value('usage.lead'), l = limit();
  if (l && !l.over) { const e = estimated(l); if (e) { l.read = l.used; l.used = Math.max(l.used, e.used); } }
  const week = weekNow(l), dry = !!week?.done;
  if (!l || l.over) return { known: !!l || dry, fresh: !!l && !dry, l, week, alone: dry, by: dry ? 'week' : 'window', until: dry ? week.resets : null };
  const less = !!week?.cost && week.goal < full, target = less ? week.goal : full;
  const p = pace(), minutes = l.minutesLeft === null || lead === null ? null : l.minutesLeft - lead;
  const room = target === null ? null : target - l.used;
  const needed = room !== null && minutes !== null && minutes > 0 ? Math.max(0, room) / minutes : null;
  const ahead = value('week.ahead'), reached = full !== null && l.used >= full;
  return { known: true, l, target, full, lead, p, minutes, room, needed, week, by: dry || (less && !reached) ? 'week' : 'window', alone: dry || reached, until: dry ? week.resets : l.resets, held: !dry && !reached && less && ahead !== null && week.over > ahead, ends: p !== null && minutes !== null ? l.used + p * Math.max(0, minutes) : null };
}
// While true, only tier 1 works.
export const tier1Only = () => { const p = plan(); return p.alone ? p : null; };
// While true, whoever is at work goes on, but nobody new starts.
export const held = () => { const p = plan(); return p.held ? p : null; };
export const whyAlone = (p) => (p.by === 'week' ? `${round(p.week.used)}% of the weekly limit` : `${p.l.used}% of the five-hour limit`);
const showDay = (ms, z = zone()) => new Intl.DateTimeFormat('en-US', { timeZone: z, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(ms);
export const showUntil = (p) => (p.by === 'week' ? showDay(p.until) : showTime(p.until));
const whole = (n) => Math.round(n);
// The week in one sentence, for whoever steers.
function weekLine(p) {
  const w = p.week;
  if (!w || w.done) return '';
  const head = `Weekly limit ${whole(w.used)}% used, goal ${w.target}% at ${showDay(w.end)}.`;
  if (w.open) return `${head} How much of the week a window costs is not measured yet: it takes two readings of both limits.`;
  if (w.goal >= p.full) return `${head} Every window can be filled${w.reach < w.target ? `, and even then the week ends near ${whole(w.reach)}%` : ''}.`;
  const steer = !p.l || p.l.over ? '' : w.over > 0 ? ` This window is at ${whole(p.l.used)}%, so the work is ${round(w.over)} points of the week ahead.` : '';
  return `${head} An even week lets this window go to ${whole(w.goal)}%.${steer}`;
}

const round = (n) => Math.round(n * 100) / 100;
// The even pace of the week: the share that should be used by now, a straight line from the start of the week to the goal,
// which stands at week.target two hours (week.lead) before the reset. Nobody new is told to start while the week is ahead of it.
const WEEK = 7 * 864e5;
// The week is ahead of its even pace when the share used is more than the straight line from the start of the week to the goal gives now.
function weekAhead(p) {
  const w = p.week;
  if (!w || w.done) return '';
  const start = w.resets - WEEK, even = w.target * Math.min(1, Math.max(0, (realNow() - start) / (w.end - start)));
  return w.used > even ? `The week is ${round(w.used - even)} points ahead of its even pace, which is ${round(even)}% now. The work goes on: what is hands-on goes to the open outside providers first, and leaders take fewer, larger steps.` : '';
}
// Pace advice changes who works and how many leading steps are taken. A share of 0% would tell a mind to stop, so it is never said.
const slower = (need, have) => { const n = have > 0 ? Math.round((need / have) * 100) : 0; return n > 0 ? `${n}%` : ''; };
function weekRoom(p, ratio) {
  const ahead = weekAhead(p), w = p.week, hours = w && !w.open && !w.done && w.cost ? (w.end - realNow()) / 36e5 : 0;
  if (!(hours > 0)) return ahead || 'The weekly pace is unknown, so nothing here tells anybody to take on more work.';
  const even = Math.max(0, w.room) / hours, measured = Math.max(0, p.p) * w.cost.best * 60, share = slower(even, measured);
  const down = share ? `The week runs ahead of its even pace: go down to ${share} of this pace.` : 'The week runs ahead of its even pace. The work goes on: leaders take fewer, larger steps.';
  if (ahead) return measured > even ? `${ahead} ${down}` : ahead;
  if (measured > even) return down;
  if (ratio === Infinity) return 'Start managers and workers.';
  const by = measured > 0 ? Math.min(ratio, even / measured) : ratio;
  return `There is room for ${round(by)} times this pace: tell the managers to start more workers.`;
}
// The even pace of the 5-hour window: the share that should be used by now, a straight line from the start of the window to its goal (usage.lead before the reset).
// It says by how much the window is over that line; nothing is said while it is on or under the line, and never a negative number.
export function windowOver(p) {
  const l = p.l;
  if (!l || !l.resets || p.target === null || p.lead === null || p.minutes === null || p.minutes <= 0 || !(p.room > 0)) return '';
  const start = l.resets - WINDOW, goal = l.resets - p.lead * 6e4, now = realNow();
  const even = p.target * Math.min(1, Math.max(0, (now - start) / (goal - start))), over = l.used - even;
  return over > 0 ? `The window is ${round(over)} points over its even pace, which is ${round(even)}% now.` : '';
}
// One line to steer by, for the moments when tier 1 or a manager decides about starting more.
export function line() {
  const p = plan(), fresh = value('usage.fresh');
  const ask = 'Get one: call the app\'s get_usage tool, or: h usage set <percent> --resets <time>';
  if (!p.known) return value('usage.target') === null ? '' : `No reading of the 5-hour limit yet. ${ask}`;
  if (p.alone && p.by === 'week') return `Weekly limit ${round(p.week.used)}% used, goal ${p.week.target}%: tier 1 works alone until ${showUntil(p)}.`;
  if (p.fresh) return [`The 5-hour limit was reset at ${showTime(p.l.resets)}. All tiers may work again. ${ask}`, weekLine(p)].filter(Boolean).join(' ');
  const age = (realNow() - p.l.at) / 6e4, old = fresh !== null && age > fresh ? ` The last reading is ${span(age)} old. ${ask}` : '';
  if (p.alone) return `5-hour limit ${p.l.used}% used: tier 1 works alone until ${showTime(p.l.resets)}.${old}`;
  if (p.needed === null) return `5-hour limit ${p.l.used}% used.${old}`;
  const how = p.p === null ? '' : p.p <= 0 ? ` Nothing is being used right now. ${weekRoom(p, Infinity)}` : p.needed === 0 ? ` The work goes on:${weekAhead(p) ? ' ' + weekAhead(p) : ''}` : p.p > p.needed ? (slower(p.needed, p.p) ? ` Too fast: go down to ${slower(p.needed, p.p)} of this pace.` : ' The work goes on: leaders take fewer, larger steps.') : ` ${weekRoom(p, p.needed / p.p)}`;
  const more = weekLine(p), slow = p.by !== 'week' || p.room > 0 ? '' : p.held ? ' The week is ahead: new work goes to the open outside providers first, and leaders take fewer, larger steps; whoever is at work goes on.' : ' Go easy: cheaper seats, fewer at a time, unless the human wants something finished now. The work goes on:';
  return `5-hour limit ${p.l.used}% used, goal ${whole(p.target)}% in ${span(p.minutes)}.${how}${windowOver(p) ? ' ' + windowOver(p) : ''}${more ? ` ${more}${slow}` : ''}${old}`;
}
const aloneText = (p) => `${p.by === 'week' ? p.week.target : p.target}% ${p.by === 'week' ? 'of the week ' : ''}is reached. Everybody else finishes the step they are in, reports and rests primed with all they know. Tier 1 carries on alone until ${showUntil(p)}, in ${span((p.until - realNow()) / 6e4)}, with small steps and few of them, so that the rest lasts; then everybody goes on from where they were.`;
function weekReport(p) {
  const w = p.week;
  if (!w) return [];
  const out = [`Weekly limit: ${Math.abs(w.used - w.read) >= 0.5 ? `about ${round(w.used)}% used (${w.read}% was read)` : `${w.read}% used`}, resets ${showDay(w.resets)}. Goal: ${w.target}% at ${showDay(w.end)}.`];
  if (w.done) return out;
  if (w.open) return [...out, w.cost ? 'The goal lies in the past: use what is left as useful work allows.' : 'How much of the week one window costs is not measured yet. It takes two readings that show both limits and lie far enough apart.'];
  const c = w.cost;
  out.push(`Measured since ${showDay(c.since)}: a whole 5-hour window costs ${whole(c.low * 100)} to ${whole(c.high * 100)}% of the week${c.changed ? '. Before that it was different, so the limits were changed' : ''}. What is left of the week is worth ${round(w.windows.worth)} windows filled to ${p.full}%, and ${round(w.windows.left)} still fit in${w.habit.share < 1 ? `, going by the ${w.habit.seen} of ${round(w.habit.possible)} windows that were used so far` : ''}.`);
  if (w.goal >= p.full) out.push(w.reach < w.target ? `Even with every window filled the week ends near ${whole(w.reach)}%.` : 'So every window can be filled.');
  else out.push(`Spread evenly, a window goes to ${whole(w.goal)}% (${whole(w.range[0])} to ${whole(w.range[1])}% within what is measured).${w.dry ? ` Filled one after another, the week is used up around ${showDay(w.dry)}.` : ''}${w.over > 0 ? ` This window is ${round(w.over)} points of the week ahead of that.` : ''}`);
  return out;
}
export function report({ detail = false } = {}) {
  const p = plan();
  const how = 'Get a reading: call the app\'s get_usage tool, its answer is stored; or: h usage set <percent> --resets <time>';
  if (!p.known) return `No reading of the usage limits yet. ${how}`;
  if (!p.l || p.l.over) return [p.alone ? aloneText(p) : `The 5-hour window ended at ${showTime(p.l.resets)}. Managers and workers may run again. ${how}`, ...weekReport(p)].join('\n');
  const age = span((realNow() - p.l.at) / 6e4);
  const out = [`5-hour limit: ${p.l.read !== undefined && p.l.read !== p.l.used ? `about ${p.l.used}% used (${p.l.read}% was read ${age} ago, the rest is counted from the transcripts since)` : `${p.l.used}% used (read ${age} ago, ${p.l.source})`}${p.l.resets ? `, resets ${showTime(p.l.resets)}, in ${span(p.l.minutesLeft)}` : ''}`];
  if (p.target === null || p.lead === null) out.push('usage.target and usage.lead are undecided: h values');
  else if (p.alone) out.push(aloneText(p));
  else {
    if (p.minutes <= 0) out.push(p.room > 0 ? `Less than ${p.lead} minutes are left and ${round(p.room)}% is unused. Use as many workers as useful work allows.` : `Less than ${p.lead} minutes are left, and this window is past its goal by ${round(-p.room)}%. Its work carries on in the next window.`);
    else {
      out.push(`Goal: ${whole(p.target)}%${p.by === 'week' ? ` (not ${p.full}%, because of the week)` : ''} at ${showTime(p.l.resets - p.lead * 6e4)}, in ${span(p.minutes)}.${p.needed > 0 ? ` That takes ${round(p.needed)}% per minute.` : ''}${windowOver(p) ? ' ' + windowOver(p) : ''}`);
      if (p.needed === 0) out.push(p.held ? `That is passed, by more than week.ahead allows: new work goes to the open outside providers first, and leaders take fewer, larger steps; whoever is at work goes on.` : `That is passed. Later windows get less for it. The work goes on: Go easy with cheaper seats and fewer at a time, unless the human wants something finished now.${weekAhead(p) ? ' ' + weekAhead(p) : ''}`);
      else if (p.p !== null) out.push(p.p > 0 ? `Now: ${round(p.p)}% per minute, which ends at ${Math.round(p.ends)}%. ${p.p > p.needed ? (slower(p.needed, p.p) ? `Slow down to ${slower(p.needed, p.p)} of this pace: fewer workers at a time, or smaller tasks.` : 'The work goes on: leaders take fewer, larger steps.') : weekRoom(p, p.needed / p.p)}` : `Nothing is being used right now. ${weekRoom(p, Infinity)}`);
    }
    if (detail) {
      const e = estimated(p.l);
      if (e?.perPercent) out.push(`This window on this computer: ${short(e.main + e.agents)} new tokens (tier 1 and other main sessions ${short(e.main)}, everyone else ${short(e.agents)}), about ${short(e.perPercent)} per percent. ${p.room > 0 ? `The ${round(p.room)}% left is about ${short(e.perPercent * p.room)}${e.agentSize ? `, or ${Math.floor((e.perPercent * p.room) / e.agentSize)} more tasks of the usual ${short(e.agentSize)}` : ''}.` : `This window is past its goal, so its tasks go to the next window.`} Use on other computers or in the cloud moves the percentage without showing up here.`);
      const by = Object.entries(e?.by || {}).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]), sum = by.reduce((n, [, c]) => n + c, 0);
      if (sum) out.push(`Counted here between the first and the last reading of this window: ${by.map(([s, c]) => `${s} ${whole((c / sum) * 100)}%`).join(', ')}, by list price.${by.length === 1 && e.moved > 0 ? ` One percent of the window stood for $${round(sum / e.moved)} of it.` : ''}`);
    }
  }
  out.push(...weekReport(p));
  for (const k of ['seven_day_fable', 'seven_day_opus', 'seven_day_sonnet', 'seven_day_haiku', 'spend_limit', ...(p.week ? [] : ['seven_day'])]) { const x = limit(k); if (x && !x.over) out.push(`${LIMITS[k] || `weekly limit for ${k.slice(10)}`}: ${x.used}% used${x.resets ? `, resets ${new Intl.DateTimeFormat('en-US', { timeZone: zone(), weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(x.resets)}` : ''}`); }
  const c = keptJson(CLOCK, null);
  if (Math.round((c?.offMs || 0) / 6e4)) out.push(`This computer's clock is ${span(Math.abs(c.offMs) / 6e4)} ${c.offMs > 0 ? 'behind' : 'ahead of'} the real time. The times above are corrected.`);
  if (fixedZone() && !config().timeZone && process.platform === 'win32') out.push(`This computer's time zone, ${zone()}, is a fixed offset without daylight saving, so clock times can be an hour off for part of the year. The countdown is not affected. Set the real zone as "timeZone" in .harness/project.json.`);
  return out.join('\n');
}
export function setReading(percent, { resets, week, weekResets } = {}) {
  if (!Number.isFinite(Number(percent))) throw new Problem('Write: h usage set <percent> --resets <epoch, ISO time, or "2:30pm (Zone)">');
  saveReading({ five_hour: { used: Number(percent), resets }, ...(week !== undefined ? { seven_day: { used: Number(week), resets: weekResets } } : {}) }, 'entered by hand');
  return report();
}

