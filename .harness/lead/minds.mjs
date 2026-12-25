// The agents of a session, one line each, and a watcher that speaks up only when something is wrong. Whoever leads
// many agents should pay for the exceptions, not for looking.
import fs from 'node:fs';
import path from 'node:path';
import { budgetFor, spent } from './meter.mjs';
import { agentFile, agentMeta, parseLines, tail, textOf } from '../core/transcript.mjs';
import { appendLine, plural, Problem, readJson, readLines, rel, sleep, STATE } from '../core/util.mjs';
import { estimate, line, plan, showTime } from './usage.mjs';
import { need, value } from '../core/values.mjs';
import { isSeat } from '../core/seats.mjs';
import { config } from '../core/config.mjs';
import { byId } from './bank.mjs';
import { ALIVE, everyone } from './places.mjs';
import { freeGB, fresh, thresholds, watchStep } from './watchman.mjs';

const LOG = ALIVE;
// The hooks note when an agent starts, when it stops, and what went wrong on the way.
export const noteAgent = (what, i, extra = {}) => appendLine(LOG, { t: Date.now(), what, id: i.agent_id, role: i.agent_type, session: i.session_id, transcript: i.transcript_path, ...extra });
const nameOf = (id) => byId(id)?.name || '';
// The project's standing lines of work: config "standing", a list of names. Nothing declared means nothing is watched.
export const standingLines = () => (Array.isArray(config().standing) ? config().standing.map(String).filter(Boolean) : []);
// What has nobody on it: a standing line that no live mind's task names, and each fault noted as mendable now whose mind has
// stopped. Faults come oldest first; the standing lines keep the order the project declared them in.
export function staffing(rows, standing = []) {
  const live = rows.filter((a) => !a.stopped);
  const open = standing.filter((l) => !live.some((a) => String(a.task || '').toLowerCase().includes(l.toLowerCase())));
  // A fault leaves when somebody is on it: a live mind under the same name as the stopped one (its kept knowledge goes on there).
  const faults = rows.filter((a) => a.stopped && !(a.name && live.some((x) => x.name === a.name))).flatMap((a) => a.trouble.filter((t) => t.mend).map((t) => ({ id: a.id, t: t.t, text: t.text }))).sort((x, y) => x.t - y.t);
  return { open, faults };
}
// The same lines the watch says, for a message that has to show them: each one a status, never an instruction.
// Stopped minds are needed too: a fault belongs to the mind that stopped on it.
export function gapLines(rows = look({ all: true }), standing = standingLines()) {
  const gaps = staffing(rows, standing);
  return [...gaps.faults.map((f) => `Mend now, nobody on it: ${f.text}`), ...gaps.open.map((l) => `Line of work with nobody on it: ${l}`)];
}

export function known(session) {
  const all = new Map();
  for (const e of readLines(LOG)) {
    if (session && e.session !== session) continue;
    const a = all.get(e.id) || { id: e.id, role: e.role, session: e.session, transcript: e.transcript, started: e.t, trouble: [] };
    if (e.what === 'cut') { all.delete(e.id); continue; }
    if (e.what === 'start') Object.assign(a, { stopped: 0, started: e.t, role: e.role }); else if (e.what === 'stop') Object.assign(a, { stopped: e.t, status: e.status }); else a.trouble.push({ t: e.t, text: e.text, mend: e.mend === true });
    all.set(e.id, a);
  }
  const now = everyone(); for (const a of all.values()) a.parent = now.get(a.id)?.parent || '';
  return [...all.values()];
}
const target = (b) => { const x = b.input || {}; const v = x.file_path || x.notebook_path || x.command || x.query || x.url || x.pattern || x.description || x.to || ''; return String(v).split('\n')[0]; };
// The last thing an agent did, from the end of its transcript.
function lastStep(a) {
  const file = agentFile(a.transcript, a.id);
  let text = 'no step yet', at = a.started, effort = null;
  for (const e of parseLines(tail(file, 2 ** 17))) {
    if (e.timestamp) at = Date.parse(e.timestamp) || at;
    if (e.type !== 'assistant') continue;
    // Only what the record says of the step itself; a role's setting is no proof of it.
    effort = [e.perTurnEffort, e.effort].find((x) => typeof x === 'string') || effort;
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) { if (b.type === 'tool_use') text = `${b.name} ${target(b)}`.trim(); else if (b.type === 'text' && b.text.trim()) text = `says: ${textOf([b]).trim().split('\n')[0]}`; }
  }
  return { at, text, effort };
}
const short = (t, n) => (t.length > n ? `${t.slice(0, n - 3)}...` : t);
const ago = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; };
const k = (n) => `${Math.round(n / 1000)}k`;

// The order in which work is looked over: first everybody who leads, then the people of each one in the same order, and last
// whoever belongs to nobody of them. Within a group whoever began first comes first.
export function inOrder(rows) {
  const by = new Map(rows.map((a) => [a.id, a])), lead = (a) => { for (const seen = new Set(); by.get(a.parent) && !seen.has(a.id);) { seen.add(a.id); a = by.get(a.parent); if (a.role === 'manager') break; } return a.id; };
  const leads = rows.filter((a) => a.role === 'manager'), at = new Map(leads.map((a, i) => [a.id, i])), others = rows.filter((a) => a.role !== 'manager');
  return [...leads, ...others.map((a, i) => ({ a, i, n: at.get(lead(a)) ?? Infinity })).sort((x, y) => (x.n === y.n ? x.i - y.i : x.n - y.n)).map((x) => x.a)];
}
export function look({ session, all = false } = {}) {
  const latest = session || readLines(path.join(STATE, 'transcripts.jsonl')).at(-1)?.session;
  const silent = value('watch.silent'), rows = inOrder(known(latest)).filter((a) => all || !a.stopped);
  return rows.map((a) => {
    const meta = agentMeta(a.transcript, a.id) || {}, s = spent(a.transcript, a.id), most = budgetFor(a.role), step = lastStep(a);
    const quiet = !a.stopped && silent !== null && Date.now() - step.at > silent * 6e4 ? `silent for ${ago(Date.now() - step.at)}` : '';
    return { ...a, name: nameOf(a.id) || meta.name || '', task: meta.description || '', seat: isSeat(a.id) ? 'deepseek' : '', used: s.used, context: s.context, most, step, quiet };
  });
}
export function agents(options = {}) {
  const rows = look(options), width = need('answer.line');
  if (!rows.length) return options.all ? 'Nobody has worked in this conversation yet.' : 'Nobody is at work.';
  return rows.map((a) => short(`${a.role} ${a.name || a.id}${a.seat ? ' on DeepSeek' : ''}${a.task ? ` "${a.task}"` : ''}: ${a.stopped ? `${a.status || 'stopped'} ${ago(Date.now() - a.stopped)} ago` : `${ago(Date.now() - a.step.at)} ago ${a.step.text}`}, ${k(a.used)}${a.most ? ` of ${k(a.most)}` : ''}${[a.quiet, ...a.trouble.slice(-1).map((t) => t.text)].filter(Boolean).map((t) => ` ! ${t}`).join('')}`, width)).join('\n');
}

// Prints one line whenever an agent gets stuck or the pace leaves the plan. Made for the Monitor tool: tier 1 sleeps
// until a line comes.
// The notice when a five-hour limit was reset: the lead may wake the minds that rested primed.
export const resetNotice = (p) => `The 5-hour limit was reset at ${showTime(p.l.resets)}. Everybody who rests primed may go on.`;
export function watch(print) {
  const every = need('watch.seconds'), told = new Set();
  const tell = (key, text) => { if (!told.has(key)) { told.add(key); print(text); } };
  for (const a of look()) for (const t of a.trouble) told.add(`${a.id} ${t.t}`);
  let state = '';
  const st = fresh();
  for (;;) {
    const rows = look();
    for (const a of rows) {
      const who = `${a.role} ${a.name || a.id}${a.task ? ` "${a.task}"` : ''}`;
      for (const t of a.trouble) tell(`${a.id} ${t.t}`, `${who}: ${t.text}`);
      if (a.quiet) tell(`${a.id} quiet ${a.step.at}`, `${who}: ${a.quiet}, last: ${a.step.text}`);
    }
    // The faults belong to stopped minds, so they are read from every mind; the open lines from the live ones.
    const gaps = staffing(look(), standingLines()), faults = staffing(look({ all: true }), []).faults;
    for (const f of faults) tell(`mend ${f.id} ${f.t}`, `Mend now, nobody on it: ${f.text}`);
    // A standing line is said once for each time it has nobody on it, and is said again only after somebody has taken it up.
    for (const l of standingLines()) { if (gaps.open.includes(l)) tell(`open ${l}`, `Line of work with nobody on it: ${l}`); else told.delete(`open ${l}`); }
    estimate();
    const p = plan();
    // The reset is said by resetNotice below, once per change, so the watchman does not say it a second time.
    for (const t of watchStep(st, { now: Date.now(), rows, free: freeGB(), reset: false }, thresholds())) print(t);
    const next = !p.known ? '' : p.fresh ? 'fresh' : p.alone ? 'alone' : p.needed === null || p.p === null ? '' : p.p > p.needed ? 'fast' : p.minutes > 0 && p.ends < p.target ? 'room' : '';
    // Said once per change, and not while the pace only wavers around the plan.
    if (next && next !== state && (next === 'fresh' || next === 'alone' || Math.abs(p.ends - p.target) >= need('watch.drift'))) { state = next; print(next === 'fresh' ? resetNotice(p) : line()); }
    sleep(every * 1000);
  }
}
export function stopped(i, status) {
  if (!i.agent_id) throw new Problem('No mind.');
  const use = i.transcript_path ? agentMeta(i.transcript_path, i.agent_id)?.toolUseId : '';
  noteAgent('stop', i, { status, ...(use ? { use } : {}) });
}
export const summary = () => { const r = look(); return r.length ? `${plural(r.length, 'mind')} at work` : ''; };
