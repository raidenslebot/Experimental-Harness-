// Everything the human says or does passes here first.
import fs from 'node:fs';
import { parts, textOf } from '../../core/transcript.mjs';
import { cost, now, read, sha, write } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import * as record from '../../human/record.mjs';
import { judged as readScores, packet, sheet } from '../../human/review.mjs';
import { asks, lastReview, readingDue, score } from '../../human/score.mjs';
import { line as voice } from '../../human/voice.mjs';
import { meet } from '../../human/takeover.mjs';
import { fit } from '../host.mjs';
import { ERRORS, forget, mail, once, post, quiet, seen, times } from '../memo.mjs';

// What the human asked for and has not got yet, and the rules that hold: a conversation that starts, or forgot, needs both.
// Each has a room of its own, so that neither can hide the other, and a long one is told by its beginning.
function wishes() {
  const all = asks().filter((a) => a.state === 'open'), room = (value('answer.size') ?? Infinity) / 2, out = [];
  const brief = (t) => { const most = room / 4; return cost(t) <= most ? t : `${t.slice(0, Math.floor(t.length * most / cost(t)))}...`; };
  for (const [t, title, more] of [['rule', 'Rules of the human that hold', 'h human'], ['ask', 'Open requests of the human, newest first', 'h asks']]) {
    let used = 0;
    const rows = all.filter((a) => a.t === t).reverse().map((a) => `${a.id} ${brief(a.text)}`), shown = rows.filter((r) => used + cost(r) <= room && (used += cost(r)));
    if (rows.length) out.push(`${title}: ${shown.join('; ')}${shown.length < rows.length ? `${shown.length ? '; ' : ''}${rows.length - shown.length} more: ${more}` : ''}`);
  }
  return out.join('\n');
}
export function start(e) {
  // After a start or a condensing the conversation no longer holds what was said once.
  for (const key of ['form', 'orders']) forget(e.session_id, key);
  if (!fs.existsSync(seen(e.session_id, 'scan'))) { let size = 0; try { size = fs.statSync(e.transcript_path).size; } catch { /* a new conversation */ } write(seen(e.session_id, 'scan'), String(size)); }
  const waiting = record.pending(), old = waiting.filter((p) => p.old), now_ = waiting.filter((p) => !p.old);
  e.notes.push(meet(e.caller, true), voice('start', e.session_id), wishes(), now_.length ? `Messages from the human that wait for a review: ${now_.map((p) => p.id).join(', ')}` : '', old.length ? `${old.length} older messages wait for their review whenever there is room, oldest first: h review ${old[0].id}` : '');
}
export function said(e) {
  const text = e.prompt || '';
  e.notes.push(mail());
  if (!text.trim() || record.isAutomatic(text)) return null;
  // A bare command such as /compact says nothing to review; what follows a command does.
  const typed = /^\/[\w:-]+\s*([\s\S]*)$/.exec(text.trim());
  if (typed && !typed[1].trim()) return null;
  const rec = record.record(text, { session: e.session_id, attachments: (Array.isArray(e.attachments) ? e.attachments : []).map((a) => ({ type: a.type, file_path: a.file_path })) });
  // The last words before the work are the ones that carry furthest.
  e.notes.push(sheet(rec, { full: once(e.session_id, 'form') }), voice('human', e.session_id));
  return null;
}
const LOOK = /^(?:Read|Grep|Glob|ToolSearch|LSP|SendMessage)$|get_usage$/;
// What tier 1 must settle before it does anything else.
export function first(e) {
  if (!e.main || e.own || LOOK.test(e.tool)) return null;
  const open = record.pending().filter((p) => !p.old && (!p.session || p.session === e.session_id));
  if (!open.length) return null;
  // If the harness itself broke since the message came, the work must not hang on it. A damaged file that was set aside is
  // no such case.
  const broken = (read(ERRORS) || '').trim().split('\n').filter((l) => l && !/^\S+ state: /.test(l)).at(-1);
  if (broken && Date.parse(broken.split(' ')[0]) >= Date.parse(open[0].at)) return null;
  return { kind: 'review-first', deny: `The human's message ${open[0].id} is not reviewed yet, and that comes before all other work: h review ${open[0].id}, with the review as the text (without a text it prints the message and the form)` };
}
export function after(e) {
  if (!e.main) return null;
  e.notes.push(mail());
  const cmd = e.tool === 'mcp__h__h' ? e.args.q : e.args.command;
  if (!e.own || !/(?:^|\s)review\s/m.test(cmd || '')) return null;
  const r = lastReview();
  return r && once(e.session_id, `shown ${r.id}`) ? { system: `Harness score ${score()} of 1000${r.score > score() ? ` (${r.score} proposed, waiting for the judge)` : ''}: ${r.why.score} Next, ${r.first}: ${r.next}` } : null;
}
export function judged(e) {
  if (e.role !== 'judge' || !packet()) return null;
  const r = readScores(e.last_assistant_message || ''), most = value('report.returns') ?? 1;
  if (r.problems && times(e.agent_id, 'judge') <= most) return { kind: 'judge-returned', block: `The scores can't be used yet:\n- ${r.problems.join('\n- ')}\nAnswer with one line per message: id score mood "their words"` };
  if (r.text) { post(r.text); return { system: `Harness score ${score()} of 1000. ${r.text}` }; }
  return null;
}
// What the human wrote while tier 1 was working can reach the conversation without passing the entrance.
function missed(e) {
  const file = seen(e.session_id, 'scan'), said = []; let next = Number(read(file) || 0);
  for (const p of parts(e.transcript_path || '', next)) { said.push(...fromTranscript(p.text, e.session_id)); next = p.next; }
  const out = record.hear(said, { session: e.session_id, whileWorking: true });
  // Noted only now: if this is cut off in the middle, the next time reads the same part again.
  write(file, String(next));
  return out;
}
// Everything the human typed into a conversation, out of the app's own record of it.
export function fromTranscript(text, session = '') {
  const out = [];
  for (const line of text.split('\n')) {
    let x; try { x = JSON.parse(line); } catch { continue; }
    if (x.isSidechain || x.isMeta || x.isCompactSummary) continue;
    let t = '';
    if (x.type === 'user' && !(Array.isArray(x.message?.content) && x.message.content.some((b) => b.type === 'tool_result'))) t = textOf(x.message?.content);
    else if (x.type === 'attachment' && x.attachment?.type === 'queued_command' && x.attachment.commandMode !== 'task-notification') t = textOf(x.attachment.prompt);
    t = (t || '').trim();
    if (!t || record.isAutomatic(t) || /^\/[\w:-]+$/.test(t) || /^<(?:command|local)/.test(t)) continue;
    out.push({ text: t, at: `${(x.timestamp || now()).slice(0, 19)}Z`, line: x.uuid || `${session} ${x.timestamp} ${sha(t)}`, typed: x.type === 'user' });
  }
  return out;
}
export async function stop(e) {
  const late = await quiet('missed', () => missed(e), []);
  if (late.length) return { kind: 'missed', block: fit(late.map((r) => sheet(r, { full: once(e.session_id, 'form') })).join('\n\n')) };
  const open = record.pending().filter((p) => p.session === e.session_id);
  if (open.length && times(e.session_id, `open ${open[0].id}`) <= 2) return { kind: 'review-first', block: `The human's message ${open.map((p) => p.id).join(', ')} still waits for its review: h review ${open[0].id}` };
  if (readingDue() && once(e.session_id, `due ${lastReview()?.id}`)) return { kind: 'judge-due', block: 'The judge is due: start it with the brief "Read and score." and go on.' };
  return null;
}
export function answered(e) { record.around(() => ({ answeredAt: now(), answer: e.last_assistant_message || '' })); return null; }
export function interrupt(e) { if (e.source === 'user') record.around((c) => ({ interrupts: [...(c.interrupts || []), { at: now(), reason: e.reason || 'stopped' }] })); return null; }
