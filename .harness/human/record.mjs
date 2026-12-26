// What the human said, word for word, and what happened around it. Everything else about them rests on this.
import path from 'node:path';
import { appendLine, kept, LEDGER, newId, now, plural, Problem, readJson, readLines, STATE, withLock, writeJson } from '../core/util.mjs';
import { measure } from './signals.mjs';
import { isTaskText, lake } from '../lead/lake.mjs';
import { ensureRunner } from '../lead/lake-runner.mjs';

export const DIR = path.join(LEDGER, 'human');
const MESSAGES = path.join(DIR, 'messages.jsonl'), REVIEWS = path.join(DIR, 'reviews.jsonl'), HEARD = path.join(DIR, 'heard.jsonl'), WAITING = path.join(STATE, 'human-pending.json'), AROUND = path.join(STATE, 'human-around.json');
export const messages = () => readLines(MESSAGES);
export function message(key) {
  const m = messages().find((x) => x.id === key || (key && x.id.endsWith(key)));
  if (!m) throw new Problem(`No message "${key || ''}". Waiting for a review: ${pending().map((p) => p.id).join(', ') || 'none'}`);
  return m;
}
export const measured = (m) => measure(m.text, m.context);

// Stops, refusals, the last answer and when it was given: the ground on which the next message is read.
export function around(change) { const c = readJson(AROUND, {}); writeJson(AROUND, { ...c, ...change(c) }); }
// Messages from before the harness, and answers to questions of tier 1, wait for their review without holding up the work.
const LATER = new Set(['import', 'answer']);
// Who waits for a review follows from the record alone: every message without one. No list can lose it or fall behind.
export const pending = () => kept('waiting', [MESSAGES, REVIEWS], () => {
  const done = new Set(readLines(REVIEWS).filter((r) => r.by !== 'judge').map((r) => r.id));
  return messages().filter((m) => !done.has(m.id)).map((m) => (LATER.has(m.source) ? { id: m.id, session: '', at: m.at, old: true } : { id: m.id, session: m.session, at: m.at }));
}).slice();
// The same list as a file, for whoever watches from outside.
export const show = () => writeJson(WAITING, pending());

// Turns that the app or another program starts are not the human speaking. "<designer>" marks whoever maintains the harness.
const PROGRAM = /^\s*<(?:task-notification|cross-session-message|agent-message|system-reminder|system-note|teammate-message|coordinator-relay|project_claude_message|relay|designer|wake|local-command|command-name|bash-|user-prompt-submit-hook)|^\s*\[(?:SYSTEM|MESSAGE FROM NON-USER|Request interrupted)|^\s*(?:Caveat: The messages below were generated|This session is being continued from a previous conversation)/i;
export const isAutomatic = (text) => PROGRAM.test(text);

// One line of a conversation is one message, however often it is read. The app gives each line an id; which message it stands
// for is on record too, so a lost bookmark or a conversation that is read again brings nothing twice.
const lines = () => kept('heard', HEARD, () => { const l = new Map(); for (const x of readLines(HEARD)) l.set(x.line, x.id); return l; });
// The message on record that these words are, if any: the nearest in time with the same words that stands for nothing else.
// What was typed at the entrance of this conversation is there already, whatever the clocks say. All else has to be close:
// the same words said again later ("go on") are a message of their own, and often the clearest complaint there is.
function same(rows, x, session, taken) {
  let best = null, least = Infinity;
  for (const m of rows) {
    if (taken.has(m.id)) continue;
    const apart = x.at ? Math.abs(Date.parse(m.at) - Date.parse(x.at)) : 0, here = !!session && m.session === session;
    if ((here || !session || !m.session) && apart < least && (apart < 12e4 || (here && x.typed))) { best = m; least = apart; }
  }
  return best;
}
const HANDFUL = 500;
// Takes in what the human said, out of a conversation or a file: { text, at, line, typed }. What is on record already is
// found there. Returns only what is new.
export function hear(list, { session = '', ...how } = {}) {
  const out = [], used = new Set();
  // In handfuls, so that nobody waits long for the lock and an interruption costs nothing.
  for (let i = 0; i < list.length; i += HANDFUL) withLock('human', () => {
    const known = lines(), taken = new Set([...used, ...(list[i].line ? known.values() : [])]), rows = new Map(), ids = new Set(), fresh = [], heard = [];
    for (const m of messages()) { const k = m.text.trim(); ids.add(m.id); if (rows.has(k)) rows.get(k).push(m); else rows.set(k, [m]); }
    for (const x of list.slice(i, i + HANDFUL)) {
      if (x.line && known.has(x.line)) continue;
      const there = same(rows.get(x.text.trim()) || [], x, session, taken), r = there ? null : row(x.text, { ...how, session, at: x.at, ...(x.source ? { source: x.source } : {}) }, ids);
      const { id } = there || r.message;
      taken.add(id); used.add(id); if (x.line) heard.push({ line: x.line, id }); if (r) { fresh.push(r.message); out.push(r); }
    }
    // The messages first: a line whose message is there is found again, a message that was never written is not.
    if (fresh.length) appendLine(MESSAGES, ...fresh); if (heard.length) appendLine(HEARD, ...heard);
    show();
  });
  return out;
}
// What the human typed just now. An entrance that is asked twice for the same moment lets it in once.
export function record(text, how = {}) {
  return withLock('human', () => {
    const at = how.at || now(), twin = messages().find((m) => m.text === text && m.session === (how.session || '') && m.at === at && !m.context.whileWorking);
    // Intake is part of recording the human's words, before any model work.
    // The message id is the idempotency key; a crash between both ledgers is
    // repaired when the same message is seen again as a twin.
    const intake = (message) => {
      if (how.intake === false || isAutomatic(message.text) || !isTaskText(message.text)) return;
      const l = lake();
      l.submit({ text: message.text, source: 'human', at: message.at, dedupeKey: `human:${message.id}`, context: { humanMessageId: message.id, session: message.session || '', source: message.source } });
      // Normal path: an enqueue starts the resident only when runtime policy has worker commands.
      try { ensureRunner({ lake: l }); } catch { /* intake is already durable; a later enqueue or operator can start the runner */ }
    };
    if (twin) { intake(twin); return { message: twin, known: true, measured: measured(twin) }; }
    const r = row(text, { ...how, at }, new Set(messages().map((x) => x.id))); appendLine(MESSAGES, r.message); intake(r.message); show(); return r;
  });
}
function row(text, { session = '', at = now(), source = 'live', attachments = [], whileWorking = false }, ids) {
  const live = !LATER.has(source), c = live ? readJson(AROUND, {}) : {};
  const context = { gapMinutes: c.answeredAt ? Math.round((Date.parse(at) - Date.parse(c.answeredAt)) / 6e4) : undefined, interrupts: c.interrupts || [], attachments, whileWorking };
  const m = measure(text, context), id = newId('M', ids), message = { id, at, session, source, text, context, answered: !!c.answeredAt, after: c.answer || '', signals: Object.fromEntries(m.signals.map((s) => [s.id, s.value])) };
  ids.add(id);
  if (live) writeJson(AROUND, { ...c, interrupts: [], answeredAt: '', answer: '' });
  return { message, measured: m };
}
// Messages from before the harness existed, one JSON object per line: { "at": "...", "text": "..." }.
export function importMessages(file) {
  const rows = readLines(file).filter((r) => r.text);
  if (!rows.length) throw new Problem(`${file} has no lines of the form {"at":"2026-01-31T12:00:00Z","text":"..."}.`);
  const fresh = hear(rows.map((r) => ({ text: r.text, at: r.at })), { source: 'import' });
  return `${plural(fresh.length, 'message')} recorded, ${rows.length - fresh.length} known already. Review them in order, oldest first: h review ${pending()[0]?.id || ''}`;
}
