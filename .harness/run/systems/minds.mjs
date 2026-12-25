// Starts, names, slots, reports: how minds come to life, are told who they are, and hand over what they did.
import { config, human } from '../../core/config.mjs';
import { agentFile, agentMeta, events, follow, textOf } from '../../core/transcript.mjs';
import { appendLine, isInside, readLines, short, STATE, plural } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import * as bank from '../../lead/bank.mjs';
import * as places from '../../lead/places.mjs';
import * as ledger from '../../prove/ledger.mjs';
import { budgetFor, count } from '../../lead/meter.mjs';
import { claimed, met, places as grounds, STARTS, told as overlap } from '../../lead/ground.mjs';
import { sheet } from '../../lead/handover.mjs';
import { noteAgent, stopped } from '../../lead/minds.mjs';
import { relevant } from '../../prove/lessons.mjs';
import { checkText } from '../../prove/check.mjs';
import { pack } from '../../know/search.mjs';
import { packet } from '../../human/review.mjs';
import { about } from '../../human/said.mjs';
import { line as voice } from '../../human/voice.mjs';
import { APPS } from '../host.mjs';
import { forget, logError, once, post, quiet, times } from '../memo.mjs';
import { served } from '../open.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A mind whose record was written this lately still works. An older record is taken as ended: a worker that died is not waited for.
const RUNNING = 15 * 60e3;
const running = (parent, transcript) => [...places.everyone().values()].filter((a) => a.on && a.id && a.parent === parent && (() => { try { return Date.now() - fs.statSync(agentFile(a.transcript || transcript, a.id)).mtimeMs < RUNNING; } catch { return false; } })());
const lastSaid = (file) => { let said = ''; try { for (const x of events(file)) if (x.type === 'assistant') { const t = textOf(x.message?.content); if (t.trim()) said = t; } } catch { return ''; } return said; };
const OURS = ['manager', 'worker', 'artist', 'dreamer'];
// All that anybody tells the judge. It gets the messages from the harness, so no word can colour what it thinks of them.
const JUDGE = 'Read and score.';
const EXPECTED = STARTS;
const who = (e) => ({ id: e.agent_id, session: e.session_id, transcript: e.transcript_path });
const nameIn = (d) => { const n = /^([^:]{2,40}):/.exec(d || '')?.[1]; return n ? [...bank.named().values()].find((m) => m.name.toLowerCase() === n.trim().toLowerCase() && !['deleted', 'merged'].includes(m.state)) : null; };

export async function start(e) { e.notes.push(await quiet('rearm', () => bank.rearm(who(e), /^(?:startup|resume)$/.test(e.source || '')))); return null; }
export async function said(e) { e.notes.unshift(await quiet('stopped', () => bank.stoppedByHand(who(e)))); return null; }

// Gives out a place for this step, and takes it back if something else refuses the step after all. Where nobody can count,
// nobody new begins: who is at work already goes on.
async function place(e, role, more = {}) {
  let full; const session = e.session_id;
  try { full = bank.take(role, { use: e.tool_use_id, parent: e.agent_id || '', session, transcript: e.transcript_path || '', ...more }); } catch (error) { logError(error, 'slots'); full = `Nobody can say right now how many are at work (${error?.message || error}), so nobody new begins. What is wrong: h doctor`; }
  if (full) return { kind: 'slots', deny: full };
  e.undo.push(() => places.back(e.tool_use_id, session));
  return null;
}
export async function before(e) {
  if (e.tool === 'SendMessage') {
    const to = bank.address(e.args.to);
    if (to.deny) return { kind: 'address', deny: to.deny };
    if (places.everyone().get(to.to)?.role === 'judge') return { kind: 'judge-alone', deny: 'Nobody talks to the judge: it reads the messages of the human and nothing else. If a reading is due, start a new one with the brief "Read and score."' };
    const seat = places.everyone().get(to.to)?.role, seen = seat ? elsewhere(e, seat, e.args.message) : null; if (seen) return { kind: 'seen-elsewhere', deny: seen };
    // New work for somebody who is there already takes ground too, once it says which.
    const land = claimed(e.args.message) ? await quiet('ground', () => ground(e, e.args.message, to.to, `to ${to.to}`), {}) : null; if (land?.deny) return { kind: 'ground', deny: land.deny };
    if (to.mind && !bank.working().has(to.to)) { bank.clearRest(to.to); }
    // Whoever has no name gave the place back with the report. A message wakes them, so they need one again.
    if (!to.mind && to.rests) { const no = await place(e, to.rests.role, { id: to.to, parent: to.rests.parent || '' }); if (no) return { ...no, deny: `${to.to} rests, and this message would wake them. ${no.deny}` }; }
    if (land) appendLine(EXPECTED, { t: Date.now(), id: to.to, name: to.mind?.name || '', parent: e.agent_id || '', task: e.args.message, use: e.tool_use_id, session: e.session_id, ground: land.mine });
    return to.to !== e.args.to ? { input: { ...e.args, to: to.to } } : null;
  }
  if (e.tool !== 'Agent') return null;
  const a = e.args, role = a.subagent_type || '', me = e.agent_id || '';
  if (role === 'fork' && !['worker', 'dreamer'].includes(e.role)) return { kind: 'fork', deny: `A split inherits everything the one who splits has taken in, at that seat's price. Let a worker learn the field first and split itself: its halves cost a hundredth of a fresh start.` };
  // The app's own roles work outside the harness: no measure, no check, no memory. The mod in the app hides them, and where it
  // isn't loaded the same holds here. A conversation that is older than the harness has no others; there they count as workers.
  if (APPS.test(role) && served(e.session_id)) return { kind: 'role', deny: `${role ? `"${role}" is one of the app's own roles` : 'Without a role the app takes one of its own'}: nobody would measure it, check its report or remember what it learned. Start a worker for one task, or a manager for anything larger.` };
  const m = nameIn(a.description);
  if (m?.state === 'banked' && !m.light) return { kind: 'address', deny: `${m.name} is in the bank with all they know. Wake them: h arm ${m.name}` };
  const full = await quiet('slots', () => bank.room(role, me, e.session_id));
  if (full && !(await quiet('settle', () => places.settle(e.session_id), 0))) return { kind: 'slots', deny: full };
  if (OURS.includes(role)) {
    // Somebody who knows this field already should not lie there while a stranger learns it from nothing.
    if (!m && e.main) { const known = await quiet('match', () => bank.match(`${a.description || ''} ${a.prompt || ''}`, role), []); if (known.length && once(e.session_id, `match ${known[0].name} ${a.description}`)) return { kind: 'known', deny: `${known[0].name} knows this field (${known[0].field}, ${plural(known[0].reports.length, 'report')}, ${bank.stateOf(known[0])}). ${known[0].state === 'banked' ? `h arm ${known[0].name}, then SendMessage` : `SendMessage to "${known[0].name}"`}. If it has to be somebody new, start again.` }; }
  }
  const own = role === 'judge' ? { ...a, prompt: JUDGE } : a;
  const bad = role === 'judge' ? [] : await quiet('brief', () => checkText(a.prompt || '', { cwd: e.cwd, names: false, hedges: false }), []);
  if (bad.length) return { kind: 'brief-returned', deny: `The brief points to things that don't exist, and the mind would build on them. Fix them (if something is to be created, say so in that line) and start again:\n- ${bad.join('\n- ')}` };
  const seen = role === 'judge' ? null : elsewhere(e, role || 'a seat without a role', a.prompt);
  if (seen) return { kind: 'seen-elsewhere', deny: seen };
  const land = ['manager', 'worker', 'fork'].includes(role) ? await quiet('ground', () => ground(e, a.prompt, '', a.description), {}) : {};
  if (land.deny) return { kind: 'ground', deny: land.deny };
  const no = await place(e, role, { name: m?.name || '' }); if (no) return no;
  appendLine(EXPECTED, { t: Date.now(), session: e.session_id, role, name: m?.name || '', parent: me, task: own.prompt || '', use: e.tool_use_id, ground: land.mine, near: land.near, about: a.description || '' });
  return own.prompt === a.prompt ? null : { input: own };
}
// A result you can see (a picture, a layout, a colour on the screen, a movement) is made by the artist alone. Any other seat is refused
// such a brief once, with the reason; the second time the same brief goes through. Code words such as a position or a size do not count,
// and a brief that says it only reads ("Read only", "Nothing else") shows nothing to anybody.
const SEEN = /\b(?:pictures?|screenshots?|pixels?|fonts?|on[- ]screen|visibly|animat(?:es?|ed|ion)|centred|centered|moves? (?:across|smoothly)|(?:colou?r|layout|placement|spacing|alignment) of the (?:screen|page|panel|button|menu|window|icon|sprite|texture|tooltip|ui)|(?:screen|page|panel|button|menu|window|icon|sprite|texture|tooltip|ui) (?:layout|colou?r|placement|spacing|alignment|look)|looks? (?:right|wrong|better|worse|good|bad)|(?:is|be|stays?|should be|must be) visible)\b/i;
function elsewhere(e, seat, text) {
  const word = SEEN.exec(text || '')?.[0];
  if (!word || seat === 'artist' || /\bread only\b|\bnothing else\b/i.test(text)) return null;
  if (!once(e.session_id, `seen ${seat} ${(text || '').slice(0, 80)}`)) return null;
  return `This brief asks for a result you can see ("${word}") and goes to ${seat}, not to the artist, who alone makes what can be seen: send it to the artist, or cut that part out, and start again.`;
}
// What a brief may change against what others hold. It speaks once about the same thing: whoever starts again has decided.
async function ground(e, text, self, about) {
  const names = claimed(text), { places: mine, unclear } = names ? await grounds(names) : { places: [], unclear: [] }, { same, near, others } = met(mine, { session: e.session_id, giver: e.agent_id || '', self });
  if (unclear.length && once(e.session_id, `ground unclear ${unclear}`)) return { deny: `What may be changed has to be one place each:\n- ${unclear.join('\n- ')}` };
  if (same.length && once(e.session_id, `ground ${about} ${overlap(same)}`)) return { deny: `Somebody is there already:\n- ${overlap(same).join('\n- ')}\nGive this to them (SendMessage), start it after their report, or cut it so that each has declarations of its own: two in one file, each in its own part, hardly ever collide. If it has to be both at once, start again.` };
  if (!names && others.length && once(e.session_id, 'ground unsaid')) return { deny: `${overlap(others.map((who) => ({ who, on: ['at work'] }))).join('\n')}\nThis brief doesn't say what it may change, so nobody sees whether it gets in their way. Add a line "Changes: " with files, file#Name or patterns such as src/ui/** ("nothing" if it only reads), and start again.` };
  return { mine, near: overlap(near) };
}
// The step that started or woke somebody is over. If nobody came of it, the place is free again. If somebody did, the app names
// them here, and only here it is certain who came from which step.
export async function after(e) {
  if (e.tool !== 'Agent' && e.tool !== 'SendMessage') return null;
  const r = e.result && typeof e.result === 'object' ? e.result : {};
  if (e.tool === 'SendMessage') { if (!r.resumedAgentId) places.back(e.tool_use_id, e.session_id); return null; }
  if (!r.agentId) return null;
  places.is(e.tool_use_id, r.agentId, { parent: e.agent_id || '', task: e.args.description || '', called: e.args.name || '' });
  const m = nameIn(e.args.description); if (m && !m.ids.includes(r.agentId)) await quiet('born', () => bank.born(m.name, { ...who(e), id: r.agentId }));
  return null;
}
export async function failed(e) { if (e.tool === 'Agent' || e.tool === 'SendMessage') places.back(e.tool_use_id, e.session_id); return null; }
// Several who are born at the same moment can't be told apart at once. The answer to their step, which says who is who, is on its
// way; whoever it doesn't reach in this time learns at the first step who they are.
const SOON = 1500, pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
async function origin(e) {
  for (const until = Date.now() + SOON; ;) { const use = places.origin(e.agent_id, e.role, e.session_id); if (use !== '' || Date.now() > until) return readLines(EXPECTED).findLast((x) => x.use === use) || null; await pause(10); }
}
// Who they are, whom they belong to, and what the index knows about the names in their task, which saves the first round of
// looking.
async function told(e, x, again = false) {
  // A number is booked under a name only when its start is paired with this very number; the order of arrivals only tells who they are.
  const own = places.everyone().get(e.agent_id)?.use || '', paired = !!own && x?.use === own;
  const role = e.role, m = (x?.name && nameIn(`${x.name}:`)) || bank.byId(e.agent_id), most = budgetFor(role), lead = x?.parent || places.everyone().get(e.agent_id)?.parent;
  if (m && paired && !m.ids.includes(e.agent_id)) await quiet('born', () => bank.born(m.name, who(e)));
  if (m && again) bank.woken(m.name);
  return [m ? bank.nature(m.name) : '', `You are reached as ${m ? `"${m.name}"` : e.agent_id}.${most ? ` Your budget: ${short(most)} tokens.` : ''}${lead ? ` Your lead is ${bank.byId(lead)?.name || lead}.` : ''}${config().orders[role] ? ` ${config().orders[role]}` : ''}`,
    x?.near?.length ? `In the same files, each in a part of their own: ${x.near.join('; ')}. Leave those parts to them.` : '',
    x?.task && value('pack.size') !== null ? await quiet('pack', () => pack(`${x.about || x.title || ''}\n${x.task}`, { budget: value('pack.size'), quiet: true })) : ''];
}
export async function born(e) {
  const role = e.role, again = places.everyone().has(e.agent_id), meta = agentMeta(e.transcript_path, e.agent_id);
  if (!again && meta?.toolUseId) await quiet('origin', () => places.is(meta.toolUseId, e.agent_id, { parent: meta.parentAgentId || '', task: meta.description || '', called: meta.name || '' }));
  await quiet('minds', () => noteAgent('start', { ...e, agent_type: role }, { task: meta?.description || '' }));
  if (role === 'judge') { e.notes.push(packet() || 'There is nothing to score.'); return null; }
  if (!OURS.includes(role)) return null;
  const x = again ? null : await quiet('origin', () => origin(e), null);
  if (x || again) { once(e.agent_id, 'who'); e.notes.push(...await told(e, x, again)); } else e.notes.push(`You are reached as ${e.agent_id}. Who you are here and who leads you comes with your first step.`);
  e.notes.push(voice(role, e.agent_id));
  return null;
}
// Whoever could not be told at the birth who they are. Somebody who answers without taking a step is somebody all the same.
const late = async (e) => (places.everyone().has(e.agent_id) && once(e.agent_id, 'who') ? told(e, await quiet('origin', () => origin(e), null)) : []);
// At the first step the task is on record: what was proven here before and is close to it comes along.
export async function first(e) {
  if (e.main || !OURS.includes(e.role)) return null;
  e.notes.push(...await late(e));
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
// A reading of the judge moves the score, so a word that somebody answered as the judge is not enough. The app itself must have
// started this one, with the harness's brief, and its own record must hold the answer. Why it can't be so, or nothing.
const RECORDS = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
async function doubt(e) {
  const id = e.agent_id || '', t = e.transcript_path || '', meta = agentMeta(t, id), mine = agentFile(t, id), said = (e.last_assistant_message || '').trim();
  if (!isInside(path.resolve(t), RECORDS())) return 'its conversation is not one of the app';
  if (places.everyone().get(id)?.role !== 'judge') return 'nobody saw it begin';
  if (meta?.agentType !== 'judge' || !meta.toolUseId) return 'the app has no note of it';
  if (follow(meta.parentAgentId ? agentFile(t, meta.parentAgentId) : t).byCall.get(meta.toolUseId)?.name !== 'Agent') return 'no step in the record of the conversation started it';
  if (!readLines(EXPECTED).some((x) => x.use === meta.toolUseId && x.role === 'judge')) return 'it began without the harness';
  if (follow(mine).prompt.trim() !== JUDGE) return `its brief was not "${JUDGE}"`;
  // The last line can reach the record a moment after the event.
  const there = () => [...events(mine)].some((x) => x.type === 'assistant' && textOf((Array.isArray(x.message?.content) ? x.message.content : []).filter((b) => b.type === 'text')).trim() === said);
  for (const until = Date.now() + SOON; !there(); await pause(50)) if (Date.now() > until) return 'its own record holds another answer';
  return '';
}
export async function genuine(e) {
  if (e.role !== 'judge') return null;
  let why; try { why = await doubt(e); } catch (error) { logError(error, 'genuine'); why = `that could not be checked (${error?.message || error})`; }
  if (!why) return null;
  count('judge-doubted', { on: why });
  if (places.everyone().get(e.agent_id)?.on) stopped(e, 'NOT COUNTED');
  const text = `An answer in the name of the judge does not count: ${why}. The score stays as it is. If a reading is due, start the judge with the brief "${JUDGE}"`;
  post(text); return { end: true, system: text };
}
// A fault named in a report needs an attempt to mend it (a fix, a try, a commit) or a task recorded in the ledger. Otherwise the report
// comes back once, with the reason.
const FAULT = /\b(?:bugs?|broken|breaks?|fails?|failing|failed|crash(?:es|ed)?|does not work|doesn'?t work|not working|errors?)\b/i;
const MEND = /\b(?:fix(?:ed|es)?|mend(?:ed|s)?|tried|attempt(?:s|ed)?|patch(?:ed)?|repair(?:ed)?|rewr(?:ote|itten)|reverted|retried|worked around|workaround|changed|commit(?:ted)?)\b|\b(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/i;
// A sentence that says a fault is there; "nothing is broken" says there is none.
const NONE = /\b(?:no|nothing|none|never|without)\b|n't\b|\bnot\b/i;
const named = (text) => text.split(/(?<=[.!?])\s+|\n+/).some((s) => FAULT.test(s) && (!NONE.test(s.replace(/\b(?:does not work|not working)\b/gi, 'faulty')) || /\b(?:does not work|not working)\b/i.test(s)));
function unmended(e, text) {
  if (!named(text) || MEND.test(text)) return null;
  if ([...ledger.load().problems.keys()].some((id) => text.includes(id))) return null;
  if (!once(e.agent_id, 'fault unmended')) return null;
  return 'The report names a fault, but shows no attempt to mend it and no task recorded for it: try the fix or open the task in the ledger, then send the whole report again.';
}
export async function report(e) {
  const text = e.last_assistant_message || '', role = e.role;
  if (OURS.includes(role)) await quiet('who', () => late(e));
  // A leader's report is not demanded again while somebody it started still works: it is checked once nobody does.
  const kids = role === 'manager' ? running(e.agent_id, e.transcript_path) : [];
  if (OURS.includes(role) && text.trim() && value('report.returns') !== null && !kids.length) {
    const f = follow(e.agent_transcript_path || agentFile(e.transcript_path, e.agent_id));
    const bad = await quiet('check', () => checkText(text, { cwd: e.cwd, calls: f.calls, status: true }), []);
    count('report-checked');
    if (bad.length) {
      if (times(e.agent_id, 'report') <= value('report.returns')) return { kind: 'report-returned', block: `The report does not match reality yet. Correct the work or the report, and send the whole report again:\n- ${bad.join('\n- ')}` };
      count('report-unfixed'); post(`The report of ${bank.byId(e.agent_id)?.name || `${role} ${e.agent_id}`} still has these mistakes: ${bad.join(' | ')}`);
    }
  }
  const loose = OURS.includes(role) ? unmended(e, text) : null; if (loose) return { kind: 'fault-unmended', block: loose };
  const status = /\b(DONE|PARTIAL|BLOCKED|UNKNOWN)\b/.exec(text)?.[1];
  await quiet('minds', () => stopped(e, status));
  const m = bank.byId(e.agent_id);
  if (m) await quiet('bank', () => bank.reported(m, who(e), status, text));
  bank.clearRest(e.agent_id);
  // The last one of a leader's people has ended: its own last report is checked now, in full, as it was held off.
  const lead = places.everyone().get(e.agent_id)?.parent, leader = lead && places.everyone().get(lead);
  if (leader && !places.working().has(lead) && !running(lead, e.transcript_path).length) {
    const said = lastSaid(agentFile(e.transcript_path, lead));
    if (said.trim() && value('report.returns') !== null) {
      const bad = await quiet('check', () => checkText(said, { cwd: e.cwd, status: true }), []);
      count('report-checked');
      if (bad.length) { count('report-unfixed'); post(`The report of ${leader.name || `mind ${lead}`} still has these mistakes: ${bad.join(' | ')}`); }
    }
  }
  return null;
}
// Ended by the app in the middle, by a limit or an error. No report comes, but the place is free, and what they knew is kept.
export async function cutOff(e) {
  if (e.main || !e.agent_id) return null;
  noteAgent('trouble', e, { text: `ended by the app: ${String(e.last_assistant_message || e.error || '').split('\n')[0].slice(0, 200)}` });
  stopped(e, 'CUT OFF');
  const m = bank.byId(e.agent_id); if (m) await quiet('keep', () => bank.keep(m.name, e.transcript_path, e.agent_id));
  bank.clearRest(e.agent_id);
  return null;
}
// A mind whose memory is being condensed must not wake up as nobody.
export async function condense(e) { if (!e.main) { const m = bank.byId(e.agent_id); if (m) { await quiet('keep', () => bank.keep(m.name, e.transcript_path, e.agent_id)); e.notes.push(`Keep word for word who you are:\n${bank.nature(m.name)}`); } } return null; }
