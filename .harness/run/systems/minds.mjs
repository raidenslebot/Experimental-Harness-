// Starts, names, slots, reports: how minds come to life, are told who they are, and hand over what they did.
import { config, human } from '../../core/config.mjs';
import { agentFile, agentMeta, follow } from '../../core/transcript.mjs';
import { appendLine, readLines, short, STATE, plural } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import * as bank from '../../lead/bank.mjs';
import { budgetFor, count } from '../../lead/meter.mjs';
import { cutOff, sheet } from '../../lead/handover.mjs';
import { noteAgent, stopped } from '../../lead/minds.mjs';
import { relevant } from '../../prove/lessons.mjs';
import { checkText } from '../../prove/check.mjs';
import { pack } from '../../know/search.mjs';
import { packet } from '../../human/review.mjs';
import { about } from '../../human/said.mjs';
import { line as voice } from '../../human/voice.mjs';
import { forget, once, post, quiet, times } from '../memo.mjs';
import path from 'node:path';

const OURS = ['manager', 'worker', 'artist', 'dreamer'];
const EXPECTED = path.join(STATE, 'births.jsonl');
const who = (e) => ({ id: e.agent_id, session: e.session_id, transcript: e.transcript_path });
const nameIn = (d) => { const n = /^([^:]{2,40}):/.exec(d || '')?.[1]; return n ? [...bank.named().values()].find((m) => m.name.toLowerCase() === n.trim().toLowerCase() && !['deleted', 'merged'].includes(m.state)) : null; };

export async function start(e) {
  // The app itself has just begun, so nobody from before is still at work.
  if (/^(?:startup|resume)$/.test(e.source)) e.notes.push(await quiet('cut off', () => cutOff(who(e))));
  e.notes.push(await quiet('rearm', () => bank.rearm(who(e))));
  return null;
}
export async function said(e) { e.notes.unshift(await quiet('stopped', () => bank.stoppedByHand(who(e)))); return null; }

export async function before(e) {
  if (e.tool === 'SendMessage') {
    const to = bank.address(e.args.to);
    if (to.deny) return { kind: 'address', deny: to.deny };
    if (to.mind && !bank.working().has(to.to)) { bank.clearRest(to.to); }
    return to.to !== e.args.to ? { input: { ...e.args, to: to.to } } : null;
  }
  if (e.tool !== 'Agent') return null;
  const a = e.args, role = a.subagent_type || '', me = e.agent_id || '';
  if (role === 'fork' && !['worker', 'dreamer'].includes(e.role)) return { kind: 'fork', deny: `A split inherits everything the one who splits has taken in, at that seat's price. Let a worker learn the field first and split itself: its halves cost a hundredth of a fresh start.` };
  const m = nameIn(a.description);
  if (m?.state === 'banked') return { kind: 'address', deny: `${m.name} is in the bank with all they know. Wake them: h arm ${m.name}` };
  if (OURS.includes(role)) {
    const full = await quiet('slots', () => bank.room(role, me, e.session_id));
    if (full) return { kind: 'slots', deny: full };
    // Somebody who knows this field already should not lie there while a stranger learns it from nothing.
    if (!m && e.main) { const known = await quiet('match', () => bank.match(`${a.description || ''} ${a.prompt || ''}`, role), []); if (known.length && once(e.session_id, `match ${known[0].name} ${a.description}`)) return { kind: 'known', deny: `${known[0].name} knows this field (${known[0].field}, ${plural(known[0].reports.length, 'report')}, ${bank.stateOf(known[0])}). ${known[0].state === 'banked' ? `h arm ${known[0].name}, then SendMessage` : `SendMessage to "${known[0].name}"`}. If it has to be somebody new, start again.` }; }
  }
  const bad = await quiet('brief', () => checkText(a.prompt || '', { cwd: e.cwd, names: false, hedges: false }), []);
  if (bad.length) return { kind: 'brief-returned', deny: `The brief points to things that don't exist, and the mind would build on them. Fix them (if something is to be created, say so in that line) and start again:\n- ${bad.join('\n- ')}` };
  appendLine(EXPECTED, { t: Date.now(), role, name: m?.name || '', parent: me, title: a.description || '', task: a.prompt || '', use: e.tool_use_id, session: e.session_id });
  return null;
}
// Starts that were asked for and those that came to life. The app says who was born, but not from which call: its own note on
// a mind, which names the call, is written after this event. With one start open there is nothing to mix up; with several the
// mind learns at its first step who it is, and there the app's note also puts right what was taken for granted here.
const HOUR = 36e5;
function starts() {
  const rows = readLines(EXPECTED), of = new Map(rows.filter((x) => x.born).map((x) => [x.id, x.born])), taken = new Set(of.values()), asked = rows.filter((x) => x.use && !x.born);
  return { of, all: asked, open: (role, session) => asked.filter((x) => x.role === role && !taken.has(x.use) && (!x.session || x.session === session) && Date.now() - x.t < HOUR) };
}
const claim = (e, use) => appendLine(EXPECTED, { t: Date.now(), born: use, id: e.agent_id });
async function identity(e, m, parent, x) {
  if (m && m.id !== e.agent_id) await quiet('born', () => bank.born(m.name, who(e)));
  e.notes.push(m ? bank.nature(m.name) : '', `You are reached as ${m ? `"${m.name}"` : e.agent_id}.${parent ? ` Your lead is ${bank.byId(parent)?.name || parent}.` : ''}`);
  // What the index knows about the names in the task saves the first round of looking. The headline leads: it says best what the task is about.
  if (x?.task && value('pack.size') !== null) e.notes.push(await quiet('pack', () => pack(`${x.title || ''}\n${x.task}`, { budget: value('pack.size'), quiet: true })));
}
const named = (x) => (x?.name ? bank.named().get(x.name.toLowerCase()) : null);
export async function born(e) {
  const role = e.role, s = starts(), open = s.open(role, e.session_id), meta = agentMeta(e.transcript_path, e.agent_id);
  const x = meta?.toolUseId ? s.all.find((y) => y.use === meta.toolUseId) : open.length === 1 ? open[0] : null, parent = meta?.parentAgentId || x?.parent || '';
  if (x) claim(e, x.use);
  await quiet('minds', () => noteAgent('start', { ...e, agent_type: role }, { parent, task: meta?.description || '' }));
  if (role === 'judge') { e.notes.push(packet() || 'There is nothing to score.'); return null; }
  if (!OURS.includes(role)) return null;
  const most = budgetFor(role), m = nameIn(meta?.description) || named(x) || bank.byId(e.agent_id);
  if (x || m) await identity(e, m, parent, x); else e.notes.push(`Who you are here and who leads you comes with your first step.`);
  e.notes.push([most ? `Your budget: ${short(most)} tokens.` : '', config().orders[role] || ''].filter(Boolean).join(' '), voice(role, e.agent_id));
  return null;
}
async function settle(e) {
  const meta = agentMeta(e.transcript_path, e.agent_id);
  if (!meta?.toolUseId || !once(e.agent_id, 'who')) return;
  const s = starts(); if (s.of.get(e.agent_id) === meta.toolUseId) return;
  const x = s.all.find((y) => y.use === meta.toolUseId), parent = meta.parentAgentId || x?.parent || '';
  claim(e, meta.toolUseId);
  await quiet('minds', () => noteAgent('start', { ...e, agent_type: e.role }, { parent, task: meta.description || '' }));
  await identity(e, nameIn(meta.description) || named(x) || bank.byId(e.agent_id), parent, x);
}
// At the first step the task is on record: what was proven here before and is close to it comes along.
export async function first(e) {
  if (e.main || !OURS.includes(e.role)) return null;
  await quiet('who', () => settle(e));
  const file = agentFile(e.transcript_path, e.agent_id), f = follow(file);
  // Their memory was condensed since the last step: what the summary may have left out comes back from the record.
  if (f.compactions && once(e.agent_id, `condensed ${f.compactions}`)) { count('handover'); forget(e.agent_id, 'lessons'); e.notes.push(`Your memory was condensed. This is from the record of your own work, and it holds where a summary says something else (h recall me "<words>" finds the rest):\n${await quiet('handover', () => sheet(file))}`); }
  if (!once(e.agent_id, 'lessons')) return null;
  const task = f.prompt, found = task ? await quiet('lessons', () => relevant(task), []) : [], lessons = found.map((l) => l.text).join('\n');
  if (found.length) { count('lessons', { n: found.length }); e.notes.push(`Proven here before and close to this task (after use: h lessons helped <id>, or: h lessons wrong <id> "<why>"):\n${lessons}`); }
  // What the human once said about just this, in case the brief forgot it.
  const words = task ? await quiet('about', () => about(`${task}\n${lessons}`, value('lessons.size'))) : '';
  if (words) e.notes.push(`Said by ${human()} about things like this, word for word:\n${words}`);
  return null;
}
export async function report(e) {
  // Somebody who answered without taking a step is somebody all the same.
  if (OURS.includes(e.role)) await quiet('who', () => settle({ ...e, notes: [] }));
  const text = e.last_assistant_message || '', role = e.role;
  if (OURS.includes(role) && text.trim() && value('report.returns') !== null) {
    const f = follow(e.agent_transcript_path || agentFile(e.transcript_path, e.agent_id));
    const bad = await quiet('check', () => checkText(text, { cwd: e.cwd, calls: f.calls, status: true }), []);
    count('report-checked');
    if (bad.length) {
      if (times(e.agent_id, 'report') <= value('report.returns')) return { kind: 'report-returned', block: `The report does not match reality yet. Correct the work or the report, and send the whole report again:\n- ${bad.join('\n- ')}` };
      count('report-unfixed'); post(`The report of ${bank.byId(e.agent_id)?.name || `${role} ${e.agent_id}`} still has these mistakes: ${bad.join(' | ')}`);
    }
  }
  const status = /\b(DONE|PARTIAL|BLOCKED|UNKNOWN)\b/.exec(text)?.[1];
  await quiet('minds', () => stopped(e, status));
  const m = bank.byId(e.agent_id);
  if (m) await quiet('bank', () => bank.reported(m, who(e), status, text));
  bank.clearRest(e.agent_id);
  return null;
}
// A mind whose memory is being condensed must not wake up as nobody.
export async function condense(e) { if (!e.main) { const m = bank.byId(e.agent_id); if (m) { await quiet('keep', () => bank.keep(m.name, e.transcript_path, e.agent_id)); e.notes.push(`Keep word for word who you are:\n${bank.nature(m.name)}`); } } return null; }
