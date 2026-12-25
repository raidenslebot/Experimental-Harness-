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
import { byId } from './bank.mjs';
import { ALIVE, everyone } from './places.mjs';
import { freeGB, fresh, thresholds, watchStep } from './watchman.mjs';

const LOG = ALIVE;
// The hooks note when an agent starts, when it stops, and what went wrong on the way.
export const noteAgent = (what, i, extra = {}) => appendLine(LOG, { t: Date.now(), what, id: i.agent_id, role: i.agent_type, session: i.session_id, transcript: i.transcript_path, ...extra });
const nameOf = (id) => byId(id)?.name || '';

function known(session) {
  const all = new Map();
  for (const e of readLines(LOG)) {
    if (session && e.session !== session) continue;
    const a = all.get(e.id) || { id: e.id, role: e.role, session: e.session, transcript: e.transcript, started: e.t, trouble: [] };
    if (e.what === 'cut') { all.delete(e.id); continue; }
    if (e.what === 'start') Object.assign(a, { stopped: 0, started: e.t, role: e.role }); else if (e.what === 'stop') Object.assign(a, { stopped: e.t, status: e.status }); else a.trouble.push({ t: e.t, text: e.text });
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
    estimate();
    const p = plan();
    for (const t of watchStep(st, { now: Date.now(), rows, free: freeGB(), reset: !!(p.known && p.fresh) }, thresholds())) print(t);
    const next = !p.known ? '' : p.alone ? 'alone' : p.needed === null || p.p === null ? '' : p.p > p.needed ? 'fast' : p.minutes > 0 && p.ends < p.target ? 'room' : '';
    // Said once per change, and not while the pace only wavers around the plan.
    if (next && next !== state && (next === 'alone' || Math.abs(p.ends - p.target) >= need('watch.drift'))) { state = next; print(line()); }
    sleep(every * 1000);
  }
}
export function stopped(i, status) {
  if (!i.agent_id) throw new Problem('No mind.');
  const use = i.transcript_path ? agentMeta(i.transcript_path, i.agent_id)?.toolUseId : '';
  noteAgent('stop', i, { status, ...(use ? { use } : {}) });
}
export const summary = () => { const r = look(); return r.length ? `${plural(r.length, 'mind')} at work` : ''; };
