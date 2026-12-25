// Minds that work in a process of their own, because DeepSeek answers them. The app sends whatever belongs to a conversation to
// one address, so whoever is answered from another one can't live inside it. To the harness they are minds like all others:
// this file knows who they are, where their record lies, and turns what their own process reports into the events of a mind.
import fs from 'node:fs';
import path from 'node:path';
import { STATE } from './places.mjs';
import { alive, appendLine, keptJson, readJson, readLines, withLock, write, writeJson } from './store.mjs';
import { sha } from './text.mjs';

const DIR = path.join(STATE, 'seats'), LETTERS = path.join(STATE, 'letters.jsonl'), ID = /^ds[0-9a-f]{12}$/;
// Set in the process of such a mind and in everything it starts.
export const HERE = () => process.env.HARNESS_SEAT || '';
// The number comes from the name of their record, so each of the two leads to the other.
export const idOf = (uuid) => `ds${String(uuid).replaceAll('-', '').slice(0, 12)}`;
const file = (id) => path.join(DIR, `${id}.json`);
// Shared and not to be changed; change() is the way to do that. id, uuid, record, role, name, about, parent, session, use, mode,
// state (starts, works, rests, held, cut, waits), pid, next: what it has not been told yet, why.
export const seat = (id) => (ID.test(id || '') ? keptJson(file(id), null) : null);
export const isSeat = (id) => !!seat(id);
export const seats = () => { let all = []; try { all = fs.readdirSync(DIR); } catch { /* nobody yet */ } return all.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => ID.test(id)).map(seat).filter(Boolean); };
export const AT_WORK = ['starts', 'works'];
// At work, or done with it while the report is still on its way: whoever waits for it must not leave in between.
export const owes = (s) => AT_WORK.includes(s.state) || (!!s.owes && alive(s.owes));
export function change(id, fn) { return withLock(id, () => { const s = readJson(file(id), null), next = fn(s); if (next) writeJson(file(id), next); return next || s; }); }
// Whose record this is, if it is one of theirs.
export const seatOfRecord = (f) => { const m = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/.exec(f); return m && isSeat(idOf(m[1])) ? idOf(m[1]) : ''; };
// The app's note on such a mind, in the same words as for all others.
export const noteOn = (id) => { const s = seat(id); return s && { agentType: s.role, description: s.about, toolUseId: s.use, parentAgentId: s.parent || undefined, spawnDepth: s.parent ? 2 : 1, name: s.called || undefined, seat: 'deepseek' }; };
// Which step started or woke whom: the process that is to run them finds them by it.
const step = (use) => path.join(DIR, 'steps', sha(use));
export const mark = (use, id) => write(step(use), id);
export const marked = (use) => { try { return fs.readFileSync(step(use), 'utf8'); } catch { return ''; } };
// Only what this file wrote itself goes, by its full name.
export function forget(id) { if (!ID.test(id)) return; for (const f of [path.join(DIR, id, 'settings.json'), file(id)]) fs.rmSync(f, { force: true }); try { fs.rmdirSync(path.join(DIR, id)); } catch { /* there was none */ } }
export function forgetSteps(before) { const dir = path.join(DIR, 'steps'); let all = []; try { all = fs.readdirSync(dir); } catch { /* nobody started yet */ } for (const f of all.map((x) => path.join(dir, x))) try { if (fs.statSync(f).mtimeMs < before) fs.unlinkSync(f); } catch { /* somebody else was faster */ } }

const RUNNING = { SessionStart: 'SeatStart', UserPromptSubmit: 'SeatSaid', StopFailure: 'SeatFailed', Interrupt: 'SeatHeld' };
const list = (v) => { if (Array.isArray(v)) return v; try { const l = JSON.parse(v); return Array.isArray(l) ? l : []; } catch { return []; } };
// An event of such a process as the event of a mind in the conversation it belongs to. Whoever they started themselves is
// already a mind there and only changes the conversation. Nobody in such a process ever counts as tier 1.
export function seated(i) {
  const id = HERE(); if (!id || i.seat) return i;
  const s = seat(id) || { role: 'worker', session: i.session_id }, name = i.hook_event_name, all = { ...i, seat: id, app_event: name, session_id: s.session };
  if (i.agent_id) return all;
  // As long as somebody or something they started goes on, the end of a turn is no report.
  const waits = name === 'Stop' && list(i.background_tasks).some((t) => t.status === 'running');
  return { ...all, agent_id: id, agent_type: s.role, hook_event_name: name === 'Stop' ? (waits ? 'SeatWaits' : 'SubagentStop') : RUNNING[name] || name, ...(name === 'Stop' ? { agent_transcript_path: i.transcript_path } : {}) };
}

// What they have to say to whoever leads them ('' is tier 1), until it is handed over. Exactly one takes each letter.
export const send = (to, session, text) => withLock('letters', () => appendLine(LETTERS, { t: Date.now(), to: to || '', session, text }));
const forThem = (to, session) => (l) => l.to === (to || '') && l.session === session;
export const waiting = (to, session) => readLines(LETTERS).some(forThem(to, session));
export function letters(to, session) {
  if (!waiting(to, session)) return [];
  return withLock('letters', () => { const all = readLines(LETTERS), mine = forThem(to, session), rest = all.filter((l) => !mine(l)); write(LETTERS, rest.map((l) => `${JSON.stringify(l)}\n`).join('')); return all.filter(mine).map((l) => l.text); });
}
