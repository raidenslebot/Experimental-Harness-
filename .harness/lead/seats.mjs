// Starting, waking, holding and hearing the minds that DeepSeek answers. What runs them is run/seat.mjs, a process beside the
// conversation; here is what the harness decides about them, and what everybody else sees of them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { alive } from '../core/store.mjs';
import { AT_WORK, change, forget, forgetSteps, idOf, letters, mark, owes, seat, seats, send, waiting } from '../core/seats.mjs';
import { appendLine, ROOT, short, STATE } from '../core/util.mjs';
import * as bank from './bank.mjs';
import { each, fold, money, ready, seatFor, standing } from './deepseek.mjs';
import { spent } from './meter.mjs';
import { noteAgent } from './minds.mjs';
import * as places from './places.mjs';

const nameOf = (s) => bank.byId(s.id)?.name || s.name || s.id, noted = (s) => ({ agent_id: s.id, agent_type: s.role, session_id: s.session, transcript_path: s.record });
export const said = (s) => `${nameOf(s)}${nameOf(s) === s.id ? '' : ` (${s.id})`}`;
// How the report arrives: tier 1 is woken by it, whoever leads below tier 1 asks for it.
const arrives = (s) => (s.parent ? 'Their report comes with: h wait' : 'Their report wakes you');
// The first step of somebody: they are on record and hold their place from here on, before their process is there.
export function start(e, { role, name = '', task }) {
  const a = e.args, uuid = crypto.randomUUID(), id = idOf(uuid), s = standing();
  const copy = a.isolation === 'worktree' ? path.join(ROOT, '.claude', 'worktrees', id) : '';
  const it = change(id, () => ({ id, uuid, role, name, called: a.name || '', about: a.description || '', parent: e.agent_id || '', session: e.session_id, use: e.tool_use_id, record: path.join(path.dirname(e.transcript_path || path.join(STATE, 'x')), `${uuid}.jsonl`), mode: e.permission_mode || '', copy, seat: seatFor(role), state: 'starts', at: Date.now(), begun: false, next: [task] }));
  noteAgent('start', noted(it), { use: e.tool_use_id, task: it.about });
  places.is(e.tool_use_id, id, { parent: it.parent, task: it.about, called: it.called });
  if (name) bank.born(name, { id, session: e.session_id, transcript: it.record });
  mark(e.tool_use_id, id);
  return `This is no error: ${said(it)} is at work on it now, on DeepSeek, because ${s.why}. ${arrives(it)}; a message to "${name || id}" reaches them like anybody else. Don't start this again.`;
}
// Nobody can start there right now. The brief is kept, and the plan is not used for it unasked.
export function keep(e, { role, name = '', task }, r) {
  const uuid = crypto.randomUUID(), id = idOf(uuid);
  change(id, () => ({ id, uuid, role, name, called: '', about: e.args.description || '', parent: e.agent_id || '', session: e.session_id, use: '', record: path.join(path.dirname(e.transcript_path || path.join(STATE, 'x')), `${uuid}.jsonl`), mode: e.permission_mode || '', copy: e.args.isolation === 'worktree' ? path.join(ROOT, '.claude', 'worktrees', id) : '', seat: seatFor(role), state: 'waits', why: r.why, at: Date.now(), begun: false, next: [task] }));
  return `Nobody started: ${r.why}. ${r.mend}. The brief is kept as ${id}; a message to it ("go on") starts it once that is mended. New minds go to DeepSeek because ${standing().why}, so don't look for a way to start this on the plan: only the human decides that, by writing "deepseek off". Say so to them in one line, and go on with what you can do yourself.`;
}
// A message to one of them. Whoever is at work gets it at their next step, everybody else goes on with it.
export async function tell(e, id, text) {
  mend(e.session_id);
  const was = seat(id), busy = AT_WORK.includes(was.state);
  if (!busy) { const r = await ready(); if (!r.ok) return `${said(was)} can't go on right now: ${r.why}. ${r.mend}. Nothing they know is lost, and your message was not kept.`; }
  const s = change(id, (x) => (AT_WORK.includes(x.state) ? { ...x, next: [...x.next, text] } : { ...x, state: 'starts', at: Date.now(), hold: '', why: '', session: e.session_id, use: e.tool_use_id, mode: e.permission_mode || x.mode, next: [...x.next, text] }));
  if (busy && s.use !== e.tool_use_id) return `This is no error: ${said(s)} has your message and reads it at the next step. ${arrives(s)}.`;
  noteAgent('start', noted(s), { use: e.tool_use_id, task: s.about });
  const m = bank.byId(id); if (m) bank.woken(m.name); else if (s.name && !was.begun) bank.born(s.name, { id, session: s.session, transcript: s.record });
  mark(e.tool_use_id, id);
  return `This is no error: ${said(s)} goes on now, on DeepSeek, with everything they know. ${arrives(s)}.`;
}
// Ended without a report: the place is free, and what they knew is kept.
export function over(s, status) {
  const all = places.everyone();
  for (const [id, a] of all) if (a.on && id !== s.id && a.transcript === s.record) appendLine(places.ALIVE, { t: Date.now(), what: 'cut', id, session: a.session });
  if (all.get(s.id)?.on) noteAgent('stop', noted(s), { status });
  const m = bank.byId(s.id); if (m) bank.keep(m.name, s.record, s.id);
  bank.clearRest(s.id);
}
// Whoever's process is gone without a word is no longer at work.
export function cut(id, pid, why) {
  let changed = false;
  const next = change(id, (x) => {
    if (!x || x.pid !== pid || !AT_WORK.includes(x.state)) return null;
    changed = true;
    return { ...x, state: 'cut', pid: 0, why, told: false };
  });
  if (changed) over(next, 'CUT OFF');
}

const GRACE = 9e4;
export function mend(session = '') {
  for (const s of seats()) {
    if (!AT_WORK.includes(s.state) || (session && s.session !== session) || (s.pid ? alive(s.pid) : Date.now() - s.at < GRACE)) continue;
    cut(s.id, s.pid, s.pid ? 'their process ended in the middle of the work' : 'no process took them up. This chat may still run with its settings of before: it has to be opened anew once');
  }
}
export const busy = (session, lead = null) => { mend(session); return seats().filter((s) => owes(s) && s.session === session && (lead === null || s.parent === lead)); };
// The human's stop, or their switch: everybody ends the step they are in, and keeps everything.
export function hold(session, why) {
  const all = seats().filter((s) => AT_WORK.includes(s.state) && (!session || s.session === session));
  // Whoever has no process yet is held right here, and none takes them up any more.
  for (const s of all) { const next = change(s.id, (x) => (!AT_WORK.includes(x.state) ? null : x.pid ? { ...x, hold: why } : { ...x, state: 'held', why, hold: '', told: false })); if (next.state === 'held' && !next.pid && s.state === 'starts') over(next, 'HELD'); }
  return all;
}
export function halt() { const all = hold('', 'held by the human'); return all.length ? `${all.map(said).join(', ')}: held within a second, with everything they know. They go on when you say so. New ones still start as before; deepseek off changes that.` : 'Nobody is at work on DeepSeek.'; }
// What tier 1 has to know about those who were held or cut off, once.
export function news(session) {
  mend(session); const all = seats().filter((s) => s.session === session && ['held', 'cut'].includes(s.state) && !s.told); if (!all.length) return '';
  for (const s of all) change(s.id, (x) => ({ ...x, told: true }));
  return `On DeepSeek, not at work any more and with everything they know: ${all.map((s) => `${said(s)}${s.about ? ` "${s.about}"` : ''}, ${s.why}`).join('; ')}. A message goes on where they were${all.some((s) => s.state === 'held') ? ', if the human wants the work to go on; if they don\'t say, ask in one line' : ''}.`;
}
// The next report for somebody who leads below tier 1. Waiting costs nothing.
export async function wait(who, most = 25 * 6e4) {
  if (!who.id) return waiting('', who.session) ? letters('', who.session).join('\n\n') : 'Nothing yet. Their reports wake you by themselves.';
  for (const until = Date.now() + most; ;) {
    const got = letters(who.id, who.session); if (got.length) return got.join('\n\n');
    const left = busy(who.session, who.id); if (!left.length) return waiting(who.id, who.session) ? letters(who.id, who.session).join('\n\n') : 'Nobody works for you on DeepSeek.';
    if (Date.now() > until) return `Nothing yet from ${left.map(said).join(', ')}. Ask again: h wait`;
    await new Promise((done) => { setTimeout(done, 250); });
  }
}
// What such a mind says to somebody outside its own process: tier 1 and their lead get a letter, others like them the message.
// Nothing if it is one of their own people, whom the app reaches by itself.
export function outside(e, to) {
  const me = seat(e.seat), text = typeof e.args.message === 'string' ? e.args.message : JSON.stringify(e.args.message ?? ''), key = String(e.args.to || '').trim().toLowerCase(), from = bank.byId(e.agent_id)?.name || e.agent_id;
  const own = places.everyone().get(to.to); if (own?.transcript === me.record && to.to !== me.id && !['main', 'tier 1'].includes(key)) return null;
  if (to.to === me.id && e.agent_id !== me.id) return null;
  // Nobody in there holds the key, so they reach whoever is at work, and wake nobody.
  if (seat(to.to) && to.to !== me.id) return () => (AT_WORK.includes(seat(to.to).state) ? tell(e, to.to, `From ${from}: ${text}`) : `${said(seat(to.to))} is not at work, and only tier 1 can call them from here. Write to "main" what they should do, or go on without it.`);
  const lead = ['main', 'tier 1'].includes(key) ? '' : own && to.to !== me.id ? to.to : null;
  if (lead === null) return () => `Nobody you can reach is called "${e.args.to}". Your lead hears you as "${me.parent || 'main'}".`;
  return () => { send(lead, me.session, `${from} (${e.role} on DeepSeek) says: ${text}\nAn answer reaches them as "${me.id}".`); return 'This is no error: it is on its way to them. Go on with whatever doesn\'t depend on the answer; if nothing is left, end your turn with a report that repeats the question.'; };
}
export const tellLead = (s, text) => { send(s.parent, s.session, text); change(s.id, (x) => (x.owes === process.pid ? { ...x, owes: 0 } : null)); };
// One line for each of them.
export const lines = () => { mend(); const cost = each(); return seats().sort((a, b) => b.at - a.at).slice(0, 20).map((s) => `${s.role} ${said(s)}${s.about ? ` "${s.about}"` : ''}: ${{ starts: 'begins', works: 'at work', rests: 'rests with all they know', held: `held (${s.why})`, cut: `cut off (${s.why})`, waits: `waits (${s.why})` }[s.state]}, ${short(spent(s.record, s.id).used)}, ${money(cost.get(s.id) || 0)}`); };
// Whoever has no record any more and is in nobody's bank is of no use to anyone. A brief that waits is kept for a month.
const DAY = 864e5;
export function tidy(at = Date.now()) {
  for (const s of seats()) if (!AT_WORK.includes(s.state) && at - s.at > (s.begun ? DAY : 30 * DAY) && !bank.byId(s.id) && !fs.existsSync(s.record)) forget(s.id);
  forgetSteps(at - DAY); fold(at);
}
