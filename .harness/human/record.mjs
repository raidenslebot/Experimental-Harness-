// What the human said, word for word, and what happened around it. Everything else about them rests on this.
import path from 'node:path';
import { appendLine, LEDGER, newId, now, plural, Problem, readJson, readLines, STATE, withLock, writeJson } from '../core/util.mjs';
import { measure } from './signals.mjs';

export const DIR = path.join(LEDGER, 'human');
const MESSAGES = path.join(DIR, 'messages.jsonl'), REVIEWS = path.join(DIR, 'reviews.jsonl'), PENDING = path.join(STATE, 'human-pending.json'), AROUND = path.join(STATE, 'human-around.json');
export const messages = () => readLines(MESSAGES);
export function message(key) {
  const m = messages().find((x) => x.id === key || (key && x.id.endsWith(key)));
  if (!m) throw new Problem(`No message "${key || ''}". Waiting for a review: ${pending().map((p) => p.id).join(', ') || 'none'}`);
  return m;
}
export const measured = (m) => measure(m.text, m.context);

// Stops, refusals, the last answer and when it was given: the ground on which the next message is read.
export function around(change) { const c = readJson(AROUND, {}); writeJson(AROUND, { ...c, ...change(c) }); }
// Who waits for a review. Where that list is missing or damaged, it follows from the record: what has no review yet.
export const pending = () => readJson(PENDING, null) ?? unreviewed();
function unreviewed() {
  const done = new Set(readLines(REVIEWS).filter((r) => r.by !== 'judge').map((r) => r.id));
  return messages().filter((m) => !done.has(m.id)).map((m) => (m.source === 'import' ? { id: m.id, session: '', at: m.at, old: true } : { id: m.id, session: m.session, at: m.at }));
}
export const clearPending = (ids) => writeJson(PENDING, pending().filter((p) => !ids.includes(p.id)));

// Turns that the app or another program starts are not the human speaking. "<designer>" marks whoever maintains the harness.
const PROGRAM = /^\s*<(?:task-notification|cross-session-message|agent-message|system-reminder|system-note|teammate-message|coordinator-relay|designer|wake|local-command|command-name|bash-|user-prompt-submit-hook)|^\s*\[(?:SYSTEM|MESSAGE FROM NON-USER|Request interrupted)|^\s*(?:Caveat: The messages below were generated|This session is being continued from a previous conversation)/i;
export const isAutomatic = (text) => PROGRAM.test(text);

// Whether these words were recorded for this moment already. The app and the harness note the time a little apart, and the same
// words said again later ("go on") are a message of their own.
export const heard = (text, at, except = new Set()) => messages().find((m) => !except.has(m.id) && m.text.trim() === text.trim() && (!at || Math.abs(Date.parse(m.at) - Date.parse(at)) < 12e4));
export function record(text, { session = '', at: said, source = 'live', attachments = [], whileWorking = false, old = false } = {}) {
  const live = source !== 'import', at = said || now();
  const twin = live ? messages().find((m) => m.text === text && m.session === session && m.at === at) : heard(text, said);
  if (twin) return { message: twin, known: true, measured: measured(twin) };
  const c = live ? readJson(AROUND, {}) : {};
  const context = { gapMinutes: c.answeredAt ? Math.round((Date.parse(at) - Date.parse(c.answeredAt)) / 6e4) : undefined, interrupts: c.interrupts || [], attachments, whileWorking };
  const m = measure(text, context);
  const row = { id: '', at, session, source, text, context, answered: !!c.answeredAt, after: c.answer || '', signals: Object.fromEntries(m.signals.map((s) => [s.id, s.value])) };
  withLock('human', () => { row.id = newId('M', messages().map((x) => x.id)); const waiting = pending(); appendLine(MESSAGES, row); writeJson(PENDING, [...waiting, { id: row.id, session: old ? '' : session, at: now(), ...(old ? { old: true } : {}) }]); });
  if (live) writeJson(AROUND, { ...c, interrupts: [], answeredAt: '', answer: '' });
  return { message: row, measured: m };
}
// Messages from before the harness existed, one JSON object per line: { "at": "...", "text": "..." }.
export function importMessages(file) {
  const rows = readLines(file).filter((r) => r.text);
  if (!rows.length) throw new Problem(`${file} has no lines of the form {"at":"2026-01-31T12:00:00Z","text":"..."}.`);
  const fresh = rows.map((r) => record(r.text, { at: r.at, source: 'import' })).filter((r) => !r.known);
  return `${plural(fresh.length, 'message')} recorded, ${rows.length - fresh.length} known already. Review them in order, oldest first: h review ${pending()[0]?.id || ''}`;
}
