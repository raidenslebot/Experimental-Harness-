// Who answers a new tier 2 or tier 3 mind: the human's own plan, or DeepSeek while that plan runs low. Only a start chooses.
// Whoever is there stays with whoever answers them, with everything they know. The key is the human's: it is read from their
// environment at the moment somebody starts, and it is never written down, printed, or given to a mind.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { HERE } from '../core/seats.mjs';
import { appendLine, now, plural, readJson, readLines, short, STATE, withLock, write, writeJson } from '../core/util.mjs';
import { current, value } from '../core/values.mjs';
import { costOf } from './meter.mjs';
import { limit, plan, realNow, showTime } from './usage.mjs';

const FILE = path.join(STATE, 'deepseek.json'), LOOKED = path.join(STATE, 'deepseek-looked.json'), COSTS = path.join(STATE, 'deepseek-costs.jsonl'), DAY = 864e5, MIN = 6e4;
const table = () => readJson(path.join(import.meta.dirname, 'deepseek.json'), { prices: {}, peak: { days: [], hours: [], times: 1 } });
export const KEY = 'DEEPSEEK_API_KEY';
// For the tests, and only on this computer: a key must never go to any other address.
export const address = () => (/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.HARNESS_DEEPSEEK_URL || '') ? process.env.HARNESS_DEEPSEEK_URL : 'https://api.deepseek.com');

// Windows gives a program the variables of the moment it was started. The app may have been open for days, so the newest value
// is asked for where Windows keeps it.
export const inRegistry = (text) => /^\s*DEEPSEEK_API_KEY\s+REG_(?:EXPAND_)?SZ\s+(\S+)\s*$/m.exec(text || '')?.[1] || '';
let kept = { at: -Infinity, key: '' };
function registry() { if (performance.now() - kept.at > 1e4) kept = { key: looked(), at: performance.now() }; return kept.key; }
function looked() { try { return inRegistry(execFileSync('reg', ['query', 'HKCU\\Environment', '/v', KEY], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return ''; } }
export const key = (env = process.env, there = process.platform === 'win32' ? registry() : '') => there || (env[KEY] || '').trim();

// The windows of the plan, each with the share from which on it counts as low.
const WINDOWS = { five_hour: ['deepseek.five', '5-hour limit'], seven_day: ['deepseek.week', 'weekly limit'] };
const markOf = (w) => value(WINDOWS[w][0]) ?? value('usage.target');
// low: which windows count as low, since when and until when. A share only falls when its window begins anew, so once low stays
// low until that reset, however much the readings waver around the mark. seen: the readings now. marks: 0 or null for never.
export function weigh(low, seen, marks, at) {
  const next = {};
  for (const w of Object.keys(WINDOWS)) {
    const l = seen[w] && !seen[w].over ? seen[w] : null, mark = marks[w]; let is = low[w] || null;
    if (is && (!mark || is.used < mark || (is.resets ? at >= is.resets || (l?.resets > is.resets + 10 * MIN && l.used < mark) : l && l.used < is.used / 2))) is = null;
    if (!is && mark && l && l.used >= mark) is = { since: at, used: l.used, resets: l.resets || null };
    if (is) next[w] = is;
  }
  return next;
}
const state = () => ({ mode: 'auto', low: {}, ...readJson(FILE, {}) });
function lowNow() {
  const five = plan(), week = limit('seven_day'), seen = { five_hour: five.known && !five.fresh ? five.l : null, seven_day: week }, was = state().low;
  const next = weigh(was, seen, { five_hour: markOf('five_hour'), seven_day: markOf('seven_day') }, realNow());
  if (JSON.stringify(next) !== JSON.stringify(was)) withLock('deepseek', () => writeJson(FILE, { ...state(), low: next }));
  return next;
}
const when = (ms) => { const far = ms - realNow() > DAY; return far ? new Intl.DateTimeFormat('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(ms) : showTime(ms); };
// on: whether a new mind starts there. why: in one sentence. asleep: low, but nobody ever set this up here, so nothing changes.
export function standing() {
  const { mode, at } = state(), low = lowNow(), lows = Object.entries(low), day = String(at || '').slice(0, 16).replace('T', ' ');
  if (mode === 'on') return { on: true, mode, low, why: `the human switched it on${day ? ` (${day} UTC)` : ''}`, back: 'It stays that way until they write: deepseek auto' };
  if (mode === 'off') return { on: false, mode, low, why: `the human switched it off${day ? ` (${day} UTC)` : ''}`, back: 'It stays that way until they write: deepseek auto' };
  if (!lows.length) return { on: false, mode, low, why: `the plan has room: ${Object.keys(WINDOWS).map((w) => { const l = w === 'five_hour' ? plan().l : limit(w); return `${l && !l.over ? `${Math.round(l.used)}%` : 'no reading'} of the ${WINDOWS[w][1]}, ${markOf(w) ? `low from ${markOf(w)}% on` : 'which never counts as low here'}`; }).join('; ')}`, back: '' };
  const why = lows.map(([w, l]) => `${Math.round(l.used)}% of the ${WINDOWS[w][1]} was used, and from ${markOf(w)}% on that counts as low`).join('; '), last = Math.max(...lows.map(([, l]) => l.resets || 0));
  const asleep = !key() && !Object.values(WINDOWS).some(([v]) => current().has(v));
  return { on: !asleep, asleep, mode, low, why, back: lows.every(([, l]) => l.resets) ? `New ones start on the plan again after its reset, ${when(last)}` : 'New ones start on the plan again as soon as a reading shows that it was reset' };
}
export const ROLES = ['manager', 'worker', 'artist', 'dreamer'];
// Whether a new mind of this role starts there. Whoever is answered by DeepSeek starts their own people in their own process.
export const goes = (role) => !HERE() && ROLES.includes(role) && standing().on;
export const seatFor = (role) => value(`deepseek.${role === 'manager' ? 'manager' : 'worker'}`);
export function switchTo(mode) {
  withLock('deepseek', () => writeJson(FILE, { ...state(), mode, at: now() }));
  const s = standing();
  return mode === 'auto' ? `The harness decides again by itself. Now new minds start on ${s.on ? 'DeepSeek' : 'your plan'}: ${s.why}.${s.back ? ` ${s.back}.` : ''}` : `From now on every new tier 2 and tier 3 mind starts on ${mode === 'on' ? 'DeepSeek' : 'your plan'}. Whoever is at work stays where they are.${mode === 'on' && !key() ? ` But no key is set on this computer (your user variable ${KEY}), so nobody can start there yet.` : ''} Back to deciding by itself: deepseek auto`;
}
// The human's own words in the chat.
export const said = (text) => /^\s*deepseek(?:\s+(on|off|auto|stop))?\s*[.!]?\s*$/i.exec(text || '');

// Whether DeepSeek takes somebody right now. A good answer holds for a minute, so that ten who start at once ask once.
export async function ready(at = Date.now()) {
  const most = value('deepseek.dollars'), k = key(), bad = (kind, why, mend) => { const r = { ok: false, kind, why, mend }; writeJson(LOOKED, { at, ...r }); return r; };
  if (!k) return bad('key', 'no key for DeepSeek is set on this computer', `The human sets it as their user variable ${KEY}; it never goes into this chat`);
  if (most && spentSince(at - DAY) >= most) return bad('dollars', `DeepSeek has cost ${money(spentSince(at - DAY))} in the last 24 hours, and $${most} is the most it may (deepseek.dollars)`, 'It goes on by itself once the day has moved on, or with a higher value');
  const was = readJson(LOOKED, null); if (was?.ok && at - was.at >= 0 && at - was.at < MIN) return was;
  let r; try { r = await fetch(`${address()}/user/balance`, { headers: { authorization: `Bearer ${k}`, accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); } catch (e) { return bad('away', `DeepSeek can't be reached (${e?.cause?.code || e?.name || 'no answer'})`, 'Try again in a few minutes'); }
  if (r.status === 401 || r.status === 403) return bad('refused', 'DeepSeek refuses the key', `The human makes a new one and sets it as their user variable ${KEY}; it never goes into this chat`);
  const b = await r.json().catch(() => null), left = (b?.balance_infos || []).map((x) => `${x.total_balance} ${x.currency}`).join(' and ');
  if (r.status === 402 || b?.is_available === false) return bad('balance', `the balance at DeepSeek is used up${left ? ` (${left} left)` : ''}`, 'The human tops it up at DeepSeek');
  // Anything else is a trouble of that one page. Whether the work itself is answered shows in a moment.
  const ok = { ok: true, left, at }; writeJson(LOOKED, ok); return ok;
}
export const doubt = () => writeJson(LOOKED, { at: 0, ok: false });

// What it cost, by the prices of the day the table was made or by those somebody recorded since (h price).
export const peak = (at, p = table().peak) => { const d = new Date(at); return p.days.includes(d.getUTCDay()) && p.hours.some(([a, b]) => d.getUTCHours() >= a && d.getUTCHours() < b); };
export function costs(seat, u, at = Date.now()) {
  const own = costOf(seat, { write: 0, ...u }); if (own !== null) return own;
  const t = table(), p = t.prices[seat] || Object.entries(t.prices).find(([k]) => String(seat).startsWith(k))?.[1]; if (!p) return null;
  return ((u.input * p.in + u.read * p.read + u.output * p.out) / 1e6) * (peak(at, t.peak) ? t.peak.times : 1);
}
export const paid = (row) => withLock('deepseek-costs', () => appendLine(COSTS, row));
const sum = (rows) => rows.reduce((n, r) => ({ dollars: n.dollars + (r.dollars || 0), input: n.input + r.input, read: n.read + r.read, output: n.output + r.output, steps: n.steps + (r.steps || 1) }), { dollars: 0, input: 0, read: 0, output: 0, steps: 0 });
export const spentSince = (from, who = '') => sum(readLines(COSTS).filter((r) => r.t >= from && (!who || r.seat === who))).dollars;
// What each of them cost so far.
export const each = () => { const all = new Map(); for (const r of readLines(COSTS)) all.set(r.seat, (all.get(r.seat) || 0) + (r.dollars || 0)); return all; };
// What is older than two days only has to add up, so one row for each mind and day is enough.
export const fold = (at = Date.now(), many = 2000) => (readLines(COSTS).length < many ? 0 : withLock('deepseek-costs', () => {
  const days = new Map(), young = [];
  for (const r of readLines(COSTS)) {
    if (r.t >= at - 2 * DAY) { young.push(r); continue; }
    const k = `${Math.floor(r.t / DAY)} ${r.seat} ${r.by}`, d = days.get(k); if (!d) { days.set(k, { ...r, who: r.seat, steps: r.steps || 1 }); continue; }
    for (const n of ['input', 'read', 'output', 'dollars']) d[n] = (d[n] || 0) + (r[n] || 0);
    d.steps += r.steps || 1;
  }
  write(COSTS, [...days.values(), ...young].map((r) => `${JSON.stringify(r)}\n`).join('')); return days.size;
}));
export const total = (from = 0) => sum(readLines(COSTS).filter((r) => r.t >= from));
export const money = (n) => `$${n.toFixed(n < 0.01 ? 4 : n < 1 ? 3 : 2)}`;
export const shownCost = (s) => `${money(s.dollars)} for ${plural(s.steps, 'step')} (${short(s.input)} new, ${short(s.read)} known already, ${short(s.output)} written)`;
// Everything about it in a few lines, for the human and for tier 1.
export function report(people = []) {
  const s = standing(), l = readJson(LOOKED, null), all = total();
  return [`New tier 2 and tier 3 minds start on ${s.on ? 'DeepSeek' : 'the plan'}: ${s.why}.${s.back ? ` ${s.back}.` : ''}`,
    s.asleep ? `DeepSeek could take them, but no key is set on this computer (${KEY}).` : key() ? `The key is set.${l?.ok === false && l.at ? ` But ${l.why}. ${l.mend}.` : l?.left ? ` ${l.left} left there (${new Date(l.at).toISOString().slice(0, 16).replace('T', ' ')} UTC).` : ''}` : `No key is set on this computer (${KEY}), so nobody can start there.`,
    `Tier 2 is answered by ${seatFor('manager')}, tier 3 by ${seatFor('worker')}.`,
    all.steps ? `Cost, apart from the plan: ${shownCost(total(Date.now() - DAY))} in the last 24 hours, ${shownCost(all)} in all. Prices of ${table().at}.` : 'It has cost nothing so far.',
    people.length ? `On DeepSeek:\n${people.join('\n')}` : '', 'The human switches it by writing in the chat: deepseek on | deepseek off | deepseek auto, and deepseek stop holds whoever works there now'].filter(Boolean).join('\n');
}
// The same for the panel, as data.
export const glance = () => { const s = standing(), l = readJson(LOOKED, null); return { on: s.on, mode: s.mode, why: s.why, back: s.back, key: !!key(), trouble: l?.ok === false && l.at ? l.why : null, left: l?.left || null, day: total(Date.now() - DAY).dollars, all: total().dollars, at: Date.now() }; };
