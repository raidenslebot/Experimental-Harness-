// Everything the human says or does passes here first.
import fs from 'node:fs';
import { events, textOf } from '../../core/transcript.mjs';
import { now, read, sha, write } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import { carry } from '../../human/carry.mjs';
import * as record from '../../human/record.mjs';
import { judged as readScores, packet, sheet } from '../../human/review.mjs';
import { lastReview, lock, readingDue, score } from '../../human/score.mjs';
import { line as voice } from '../../human/voice.mjs';
import { meet } from '../../human/takeover.mjs';
import { gapLines } from '../../lead/minds.mjs';
import { fit } from '../host.mjs';
import { ERRORS, forget, mail, once, post, quiet, seen, times } from '../memo.mjs';

export async function start(e) {
  // The whole record of the human's words is for the one they speak to. A mind that leads or works gets its task and what concerns it back
  // (minds.first); with everything else on top, its memory was full again after a few steps and was condensed over and over.
  if (!e.main) return;
  // After a start or a condensing the conversation no longer holds what was said once. One that is only opened again does.
  for (const key of ['form', 'orders', ...(e.source === 'resume' ? [] : ['carry'])]) forget(e.session_id, key);
  if (!fs.existsSync(seen(e.session_id, 'scan'))) { let size = 0; try { size = fs.statSync(e.transcript_path).size; } catch { /* a new conversation */ } write(seen(e.session_id, 'scan'), String(size)); } else await quiet('missed', () => missed(e));
  const waiting = record.pending(), old = waiting.filter((p) => p.old), now_ = waiting.filter((p) => !p.old);
  e.notes.push(meet(e.caller, true), voice('start', e.session_id), once(e.session_id, 'carry') ? await quiet('carry', () => carry(e.session_id)) : '', now_.length ? `Messages from the human that wait for a review: ${now_.map((p) => p.id).join(', ')}` : '', old.length ? `${old.length} older messages wait for their review whenever there is room, oldest first: h review ${old[0].id}` : '');
}
// What stays above a newer message: the weighting the human set in the last message, and what the project declared as standing that
// has nobody on it or is known broken and mendable now. Each line states a status; none of them hands anybody a task. Silent when
// there is nothing to say.
export function kept() {
  const r = lastReview(), order = r && r.share > 0 ? [`The weighting of work the human set in the last message: ${r.share}% of the tokens go to the harness, and the ${r.first} comes first: ${r.next}`] : [];
  let gaps = []; try { gaps = gapLines(); } catch { gaps = []; }
  return [...order, ...gaps].join('\n');
}
export function said(e) {
  const text = e.prompt || '';
  e.notes.push(mail());
  if (!text.trim() || record.isAutomatic(text)) return null;
  // A bare command such as /compact says nothing to review; what follows a command does.
  const typed = /^\/[\w:-]+\s*([\s\S]*)$/.exec(text.trim());
  if (typed && !typed[1].trim()) return null;
  const rec = record.record(text, { session: e.session_id, attachments: (Array.isArray(e.attachments) ? e.attachments : []).map((a) => ({ type: a.type, file_path: a.file_path })) });
  // Until it is reviewed, nobody can know whether it brings new work.
  lock();
  // The last words before the work are the ones that carry furthest.
  // Above the newest message, so that a standing order or a broken part that waits is seen before what was just said.
  e.notes.push(kept(), sheet(rec, { full: once(e.session_id, 'form') }), voice('human', e.session_id));
  return null;
}
const LOOK = /^(?:Read|Grep|Glob|ToolSearch|LSP)$|get_usage$/;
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
  const file = seen(e.session_id, 'scan'), place = { from: Number(read(file) || 0) }, said = [];
  for (const line of events(e.transcript_path || '', place)) { const x = typed(line, e.session_id); if (x) said.push(x); }
  const out = record.hear(said, { session: e.session_id, whileWorking: true });
  if (out.length) lock();
  // Noted only now: if this is cut off in the middle, the next time reads the same part again.
  write(file, String(place.next));
  return out;
}
// What stands in the answer to a step can be the human too: what they chose or wrote when tier 1 asked them something, and
// what they said when they refused a step.
const SAID = /\bthe user said:\s*\n([\s\S]+)$/;
const chosen = (r) => (r && typeof r === 'object' && r.answers && typeof r.answers === 'object' ? Object.entries(r.answers).filter(([, a]) => String(a || '').trim()).map(([q, a]) => `Asked "${q.trim()}" they answered: ${String(a).trim()}`).join('\n') : '');
// What the human typed, if this line of the app's own record holds something they typed.
export function typed(x, session = '') {
  if (x.isSidechain || x.isMeta || x.isCompactSummary) return null;
  let t = '', source;
  const step = x.type === 'user' && Array.isArray(x.message?.content) && x.message.content.filter((b) => b.type === 'tool_result');
  if (step?.length) { t = chosen(x.toolUseResult); if (t) source = 'answer'; else t = step.filter((b) => b.is_error).map((b) => SAID.exec(textOf([b]))?.[1] || '').join('\n'); } else if (x.type === 'user') t = textOf(x.message?.content);
  else if (x.type === 'attachment' && x.attachment?.type === 'queued_command' && x.attachment.commandMode !== 'task-notification') t = textOf(x.attachment.prompt);
  t = (t || '').trim();
  if (!t || record.isAutomatic(t) || /^\/[\w:-]+$/.test(t) || /^<(?:command|local)/.test(t)) return null;
  return { text: t, at: `${(x.timestamp || now()).slice(0, 19)}Z`, line: x.uuid || `${session} ${x.timestamp} ${sha(t)}`, typed: x.type === 'user', ...(source ? { source } : {}) };
}
export async function stop(e) {
  // Their answer to a question of tier 1 is on record, and tier 1 has read it already.
  const late = (await quiet('missed', () => missed(e), [])).filter((r) => r.message.source !== 'answer');
  if (late.length) return { kind: 'missed', block: fit(late.map((r) => sheet(r, { full: once(e.session_id, 'form') })).join('\n\n')) };
  const open = record.pending().filter((p) => p.session === e.session_id);
  if (open.length && times(e.session_id, `open ${open[0].id}`) <= 2) return { kind: 'review-first', block: `The human's message ${open.map((p) => p.id).join(', ')} still waits for its review: h review ${open[0].id}` };
  if (readingDue() && once(e.session_id, `due ${lastReview()?.id}`)) return { kind: 'judge-due', block: 'The judge is due: start it with the brief "Read and score." and go on.' };
  return null;
}
export function answered(e) { record.around(() => ({ answeredAt: now(), answer: e.last_assistant_message || '' })); return null; }
// Before the memory of this conversation is condensed, everything they typed until now has to be on record.
export async function condense(e) { if (e.main) await quiet('missed', () => missed(e)); return null; }
export function interrupt(e) { if (e.source === 'user') record.around((c) => ({ interrupts: [...(c.interrupts || []), { at: now(), reason: e.reason || 'stopped' }] })); return null; }
