// Places: how many may be awake at once. A place counts from the moment a start is let through, not from the birth, or ten who
// are started in one step would all find it free. It comes back when nobody is born after all: the app says so, or its own
// record of the step shows it. No clock decides, so a slow start keeps its place and none is lost for good.
import fs from 'node:fs';
import path from 'node:path';
import { agentFile, agentMeta, follow } from '../core/transcript.mjs';
import { appendLine, readLines, STATE } from '../core/util.mjs';

export const ALIVE = path.join(STATE, 'agents.jsonl');
const GIVEN = path.join(STATE, 'places.jsonl');
const add = (what, use, more = {}) => appendLine(GIVEN, { t: Date.now(), what, use, ...more });
// Which kind of place a role takes. Everybody who thinks takes one: whoever the app or the project brings along counts as a
// worker, and half of a worker is one more. Only the judge never waits for a place, because it reads for a moment and the score
// hangs on it, and a "plain" one runs without the harness, which never hears of its end.
export const tierOf = (role) => (role === 'manager' ? 'manager' : ['judge', 'plain'].includes(role) ? '' : 'worker');

// Which step somebody came from is not said at the birth. The app tells it a moment later, with the answer to that step, and
// writes it into its own note. id -> { use, parent, task, called }
function origins() { const all = new Map(); for (const e of readLines(GIVEN)) if (e.what === 'is') all.set(e.id, e); return all; }
// Everybody the harness ever noted, by id, as at the last start: { role, parent, session, transcript, use, task, called, on, how }.
// on: at work right now; how: stop after a report, cut when something ended them in the middle.
export function everyone() {
  const all = new Map(), from = origins();
  for (const e of readLines(ALIVE)) {
    if (e.what === 'start') { const o = from.get(e.id); all.set(e.id, { ...all.get(e.id), ...e, parent: o?.parent ?? (e.parent || ''), use: o?.use || e.use || '', task: e.task || o?.task || '', called: o?.called || '', on: true }); } else if (e.what === 'stop' || e.what === 'cut') { const a = all.get(e.id); if (a) all.set(e.id, { ...a, on: false, how: e.what }); }
  }
  return all;
}
// Who works right now, in one conversation or in all of them.
export const working = (session) => new Map([...everyone()].filter(([, a]) => a.on && (!session || a.session === session)));

// The steps of a conversation that were let through and are not known to have come to nothing, or to somebody else:
// use -> { use, role, parent, id, session, transcript }. id: whom it wakes, if it is a message and not a start.
function steps(session) {
  const open = new Map();
  for (const e of readLines(GIVEN)) { if (e.what === 'give') { if (!session || e.session === session) open.set(e.use, e); } else if (e.what === 'back') open.delete(e.use); }
  return open;
}
// Places that were given out and that nobody has taken up yet. Everybody who is born takes up one: their own, as soon as it is
// known which one that is, and until then the oldest one of their role, because it is the number that counts.
export function given(session) {
  const open = steps(session), from = origins(), unsure = [], known = new Set();
  for (const e of readLines(ALIVE)) {
    if (e.what !== 'start') continue;
    const mine = from.get(e.id)?.use || e.use;
    for (const [use, g] of open) if (g.id === e.id && e.t >= g.t) open.delete(use);
    if (known.has(e.id)) continue; known.add(e.id);
    if (mine) open.delete(mine); else if (!session || e.session === session) unsure.push(e);
  }
  for (const e of unsure) for (const [use, g] of open) if (!g.id && g.role === e.role && g.session === e.session && g.t <= e.t) { open.delete(use); break; }
  return open;
}
export const give = (use, role, { parent = '', session = '', transcript = '', id = '', name = '' } = {}) => add('give', use, { role, parent, session, transcript, ...(id ? { id } : {}), ...(name ? { name } : {}) });
// The step is over and nobody came of it.
export function back(use, session) { if (use && steps(session).has(use)) add('back', use); }
// Who came of each step, use -> id, and the steps that came to nothing.
export const takers = () => new Map([...everyone()].filter(([, a]) => a.use).map(([id, a]) => [a.use, id]));
export const nothing = () => new Set(readLines(GIVEN).filter((e) => e.what === 'back').map((e) => e.use));
// This one came of that step.
export function is(use, id, more = {}) { if (use && id && !origins().has(id)) add('is', use, { id, ...more }); }

const noteFile = (transcript, id) => agentFile(transcript, id).replace(/\.jsonl$/, '.meta.json');
// Whoever is born without a word about where they come from is looked up in the app's own notes, which it writes a little later.
function prove(session) { for (const a of everyone().values()) if (!a.use && a.session === session && a.transcript) { const m = agentMeta(a.transcript, a.id); if (m?.toolUseId) is(m.toolUseId, a.id, { parent: m.parentAgentId || '', task: m.description || '', called: m.name || '' }); } }
// The step this one was born from: its number once that is certain, '' while several fit, and null when none does.
export function origin(id, role, session) {
  prove(session);
  const from = origins(), mine = from.get(id)?.use; if (mine) return mine;
  const taken = new Set([...everyone().values()].map((a) => a.use)), left = [...steps(session).values()].filter((g) => !g.id && g.role === role && !taken.has(g.use));
  return left.length > 1 ? '' : left[0]?.use ?? null;
}
// The app's notes on everybody of one conversation, by the step that started them.
function notes(transcript) {
  const out = new Map(); let all = []; try { all = fs.readdirSync(path.dirname(agentFile(transcript, 'x'))); } catch { /* nobody yet */ }
  for (const f of all) { const id = /^agent-(\w+)\.meta\.json$/.exec(f)?.[1], m = id && agentMeta(transcript, id); if (m?.toolUseId) out.set(m.toolUseId, { ...m, id }); }
  return out;
}
// Asked only when somebody would have to wait: is everyone who holds a place really there? An event can get lost, and a step
// can be refused by somebody else after its place was given. The app's own records tell. Returns how many places came back.
export function settle(session) {
  prove(session);
  let n = 0; const all = everyone(), known = new Map(), of = (t) => { if (!known.has(t)) known.set(t, notes(t)); return known.get(t); };
  // A note from before the last start says nothing about this time.
  const over = (a) => { try { return agentMeta(a.transcript, a.id)?.finished && fs.statSync(noteFile(a.transcript, a.id)).mtimeMs >= a.t; } catch { return false; } };
  for (const a of all.values()) if (a.on && a.session === session && a.transcript && over(a)) { appendLine(ALIVE, { t: Date.now(), what: 'stop', id: a.id, role: a.role, session, found: true }); n += 1; }
  for (const g of given(session).values()) {
    if (!g.transcript) continue;
    const step = follow(g.parent ? agentFile(g.transcript, g.parent) : g.transcript).byCall.get(g.use), born = of(g.transcript).get(g.use);
    // Refused, or over although nobody heard of it, or the one who asked has gone and nobody came of it.
    if (step?.ok === false || born?.finished || (g.parent && !born && !all.get(g.parent)?.on)) { add('back', g.use); n += 1; }
  }
  return n;
}
