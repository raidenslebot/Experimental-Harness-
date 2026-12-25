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

const READINGS = path.join(STATE, 'usage.jsonl'), SEEN = path.join(STATE, 'usage-seen.json'), CLOCK = path.join(STATE, 'clock.json');
const LIMITS = { five_hour: '5-hour limit', seven_day: 'weekly limit', spend_limit: 'spend limit' };

// The real time, in ms: the computer's clock corrected by what a server's clock said.
export const realNow = () => Date.now() + (keptJson(CLOCK, null)?.offMs || 0);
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
    if (Number.isFinite(Number(used)) && used !== null && used !== undefined) { const label = `${name} ${o.name || ''} ${o.type || ''} ${o.window || ''} ${o.label || ''}`.toLowerCase(); const key = /week|seven|7.?d/.test(label) ? 'seven_day' : /spend|month|extra/.test(label) ? 'spend_limit' : /5.?h|five|session/.test(label) ? 'five_hour' : ''; if (key && !found[key]) found[key] = { used: Number(used), resets }; }
    for (const [k, x] of Object.entries(o)) if (x && typeof x === 'object') walk(x, k);
  };
  walk(v, '');
  return saveReading(found, source);
}
function textLimits(t) {
  const out = {};
  for (const l of t.split('\n')) { const p = /(\d+(?:\.\d+)?)\s*%/.exec(l); if (!p) continue; const key = /5[\s-]*h|five|session/i.test(l) ? 'five_hour' : /week|7[\s-]*d|seven/i.test(l) ? 'seven_day' : ''; if (key && !out[key]) out[key] = { used: +p[1], resets: /resets?\s*(?:at|in|:)?\s*(.+)$/i.exec(l)?.[1] }; }
  return out;
}
const fromText = (t, source) => saveReading(textLimits(t), source);
// "You've hit your session limit · resets 2:30pm (Zone)": the limit is used up.
export function fromLimitMessage(t) { const m = /hit your (session|weekly|[\w ]+?) limit.*?resets?\s+(.+)/i.exec(t); return m ? saveReading({ [/week/i.test(m[1]) ? 'seven_day' : 'five_hour']: { used: 100, resets: m[2] } }, 'limit message') : null; }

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
      const key = Math.floor(at / 6e4), b = m.minutes[key] || (m.minutes[key] = { main: 0, agents: 0, cost: 0, unpriced: 0 });
      b[x.agent ? 'agents' : 'main'] += t; x.sum += t;
      if (c === null) b.unpriced += t; else b.cost += c;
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
  const e = { at: realNow(), resets: l.resets, used: per === null ? l.used : Math.min(100, Math.round((l.used + unit(since) / per) * 10) / 10), read: l.used, readAt: l.at, main: whole.main, agents: whole.agents, perPercent: per === null ? null : (done.main + done.agents) / (last.used - first.used), agentSize: sizes[Math.floor(sizes.length / 2)] || null, pace: per === null || !recent ? null : unit(recent) / per / Math.min(w, Math.max(1, (nowMs - begin) / 6e4)) };
  writeJson(ESTIMATE, e);
  return e;
}
// The last estimate if it belongs to this window and is newer than the reading.
const estimated = (l) => { const e = keptJson(ESTIMATE, null); return e && l.resets && Math.abs(e.resets - l.resets) < 6e4 && e.at >= l.at ? e : null; };

export function plan() {
  const target = value('usage.target'), lead = value('usage.lead'), l = limit();
  if (!l) return { known: false };
  if (l.over) return { known: true, fresh: true, l };
  const e = estimated(l);
  if (e) { l.read = l.used; l.used = Math.max(l.used, e.used); }
  const p = pace(), minutes = l.minutesLeft === null || lead === null ? null : l.minutesLeft - lead;
  const room = target === null ? null : target - l.used;
  const needed = room !== null && minutes !== null && minutes > 0 ? room / minutes : null;
  return { known: true, l, target, lead, p, minutes, room, needed, alone: target !== null && l.used >= target, ends: p !== null && minutes !== null ? l.used + p * Math.max(0, minutes) : null };
}
// While true, only tier 1 works.
export const tier1Only = () => { const p = plan(); return p.alone ? p : null; };

const round = (n) => Math.round(n * 100) / 100;
// One line to steer by, for the moments when tier 1 or a manager decides about starting more.
export function line() {
  const p = plan(), fresh = value('usage.fresh');
  const ask = 'Get one: call the app\'s get_usage tool, or: h usage set <percent> --resets <time>';
  if (!p.known) return value('usage.target') === null ? '' : `No reading of the 5-hour limit yet. ${ask}`;
  if (p.fresh) return `The 5-hour limit was reset at ${showTime(p.l.resets)}. All tiers may work again. ${ask}`;
  const age = (realNow() - p.l.at) / 6e4, old = fresh !== null && age > fresh ? ` The last reading is ${span(age)} old. ${ask}` : '';
  if (p.alone) return `5-hour limit ${p.l.used}% used: tier 1 works alone until ${showTime(p.l.resets)}.${old}`;
  if (p.needed === null) return `5-hour limit ${p.l.used}% used.${old}`;
  const how = p.p === null ? '' : p.p <= 0 ? ' Nothing is being used right now.' : p.p > p.needed ? ` Too fast: go down to ${Math.round((p.needed / p.p) * 100)}% of this pace.` : ` Room for ${round(p.needed / p.p)} times this pace.`;
  return `5-hour limit ${p.l.used}% used, goal ${p.target}% in ${span(p.minutes)}.${how}${old}`;
}
export function report({ detail = false } = {}) {
  const p = plan();
  const how = 'Get a reading: call the app\'s get_usage tool, its answer is stored; or: h usage set <percent> --resets <time>';
  if (!p.known) return `No reading of the usage limits yet. ${how}`;
  if (p.fresh) return `The 5-hour window ended at ${showTime(p.l.resets)}. Managers and workers may run again. ${how}`;
  const age = span((realNow() - p.l.at) / 6e4);
  const out = [`5-hour limit: ${p.l.read !== undefined && p.l.read !== p.l.used ? `about ${p.l.used}% used (${p.l.read}% was read ${age} ago, the rest is counted from the transcripts since)` : `${p.l.used}% used (read ${age} ago, ${p.l.source})`}${p.l.resets ? `, resets ${showTime(p.l.resets)}, in ${span(p.l.minutesLeft)}` : ''}`];
  if (p.target === null || p.lead === null) out.push('usage.target and usage.lead are undecided: h values');
  else if (p.alone) out.push(`${p.target}% is reached. Everybody else finishes the step they are in, reports and rests primed with all they know. Tier 1 carries on alone until ${showTime(p.l.resets)}, in ${span(p.l.minutesLeft)}, with small steps and few of them, so that the rest lasts; then everybody goes on from where they were.`);
  else {
    if (p.minutes <= 0) out.push(`Less than ${p.lead} minutes are left and ${round(p.room)}% is unused. Use as many workers as useful work allows.`);
    else {
      out.push(`Goal: ${p.target}% at ${showTime(p.l.resets - p.lead * 6e4)}, in ${span(p.minutes)}. That takes ${round(p.needed)}% per minute.`);
      if (p.p !== null) out.push(p.p > 0 ? `Now: ${round(p.p)}% per minute, which ends at ${Math.round(p.ends)}%. ${p.p > p.needed ? `Slow down to ${Math.round((p.needed / p.p) * 100)}% of this pace: fewer workers at a time, or smaller tasks.` : `There is room for ${round(p.needed / p.p)} times this pace: tell the managers to start more workers.`}` : 'Now: nothing is being used. Start managers and workers.');
    }
    if (detail) {
      const e = estimated(p.l);
      if (e?.perPercent) out.push(`This window on this computer: ${short(e.main + e.agents)} new tokens (tier 1 and other main sessions ${short(e.main)}, everyone else ${short(e.agents)}), about ${short(e.perPercent)} per percent. The ${round(p.room)}% left is about ${short(e.perPercent * p.room)}${e.agentSize ? `, or ${Math.floor((e.perPercent * p.room) / e.agentSize)} more tasks of the usual ${short(e.agentSize)}` : ''}. Use on other computers or in the cloud moves the percentage without showing up here.`);
    }
  }
  for (const k of ['seven_day', 'spend_limit']) { const x = limit(k); if (x && !x.over) out.push(`${LIMITS[k]}: ${x.used}% used${x.resets ? `, resets ${new Intl.DateTimeFormat('en-US', { timeZone: zone(), weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(x.resets)}` : ''}`); }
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

