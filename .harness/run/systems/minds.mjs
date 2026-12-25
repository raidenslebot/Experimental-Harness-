// Starts, names, slots, reports: how minds come to life, are told who they are, and hand over what they did.
import { config, human } from '../../core/config.mjs';
import { agentFile, agentMeta, events, follow, textOf } from '../../core/transcript.mjs';
import { appendLine, isInside, readLines, short, STATE, plural } from '../../core/util.mjs';
import { AT_WORK, HERE, isSeat, seat } from '../../core/seats.mjs';
import { value } from '../../core/values.mjs';
import * as bank from '../../lead/bank.mjs';
import { goes, ready } from '../../lead/deepseek.mjs';
import * as places from '../../lead/places.mjs';
import * as seats from '../../lead/seats.mjs';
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
    const to = bank.address(e.args.to), s = seat(to.to);
    // Inside the process of a mind that DeepSeek answers, only its own people are within the app's reach.
    if (HERE()) { const out = seats.outside(e, to); if (out) { e.elsewhere = out; return null; } }
    if (to.deny) return { kind: 'address', deny: to.deny };
    if (places.everyone().get(to.to)?.role === 'judge') return { kind: 'judge-alone', deny: 'Nobody talks to the judge: it reads the messages of the human and nothing else. If a reading is due, start a new one with the brief "Read and score."' };
    const holder = places.everyone().get(to.to)?.role, seen = holder ? elsewhere(e, holder, e.args.message) : null; if (seen) return { kind: 'seen-elsewhere', deny: seen };
    // New work for somebody who is there already takes ground too, once it says which.
    const land = claimed(e.args.message) ? await quiet('ground', () => ground(e, e.args.message, to.to, `to ${to.to}`), {}) : null; if (land?.deny) return { kind: 'ground', deny: land.deny };
    if (to.mind && !bank.working().has(to.to)) { bank.clearRest(to.to); }
    // Whoever has no name gave the place back with the report. A message wakes them, so they need one again.
    if (s && !AT_WORK.includes(s.state) && !to.mind) { const no = await place(e, s.role, { id: s.id, parent: s.parent }); if (no) return no; } else if (!to.mind && to.rests) { const no = await place(e, to.rests.role, { id: to.to, parent: to.rests.parent || '' }); if (no) return { ...no, deny: `${to.to} rests, and this message would wake them. ${no.deny}` }; }
    if (land) appendLine(EXPECTED, { t: Date.now(), id: to.to, name: to.mind?.name || '', parent: e.agent_id || '', task: e.args.message, use: e.tool_use_id, session: e.session_id, ground: land.mine });
    if (s) { e.elsewhere = () => seats.tell(e, s.id, typeof e.args.message === 'string' ? e.args.message : JSON.stringify(e.args.message ?? '')); return null; }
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
  const there = await quiet('deepseek', () => goes(role), false), full = await quiet('slots', () => bank.room(role, me, e.session_id));
  if (full && !(await quiet('settle', () => places.settle(e.session_id), 0))) return { kind: 'slots', deny: full };
  if (OURS.includes(role)) {
    // Somebody who knows this field already should not lie there while a stranger learns it from nothing.
    if (!m && e.main) { const known = await quiet('match', () => bank.match(`${a.description || ''} ${a.prompt || ''}`, role).filter((x) => !there || isSeat(x.id)), []); if (known.length && once(e.session_id, `match ${known[0].name} ${a.description}`)) return { kind: 'known', deny: `${known[0].name} knows this field (${known[0].field}, ${plural(known[0].reports.length, 'report')}, ${bank.stateOf(known[0])}). ${known[0].state === 'banked' ? `h arm ${known[0].name}, then SendMessage` : `SendMessage to "${known[0].name}"`}. If it has to be somebody new, start again.` }; }
  }
  const own = role === 'judge' ? { ...a, prompt: JUDGE } : a;
  const bad = role === 'judge' ? [] : await quiet('brief', () => checkText(a.prompt || '', { cwd: e.cwd, names: false, hedges: false }), []);
  if (bad.length) return { kind: 'brief-returned', deny: `The brief points to things that don't exist, and the mind would build on them. Fix them (if something is to be created, say so in that line) and start again:\n- ${bad.join('\n- ')}` };
  const seen = role === 'judge' ? null : elsewhere(e, role || 'a seat without a role', a.prompt);
  if (seen) return { kind: 'seen-elsewhere', deny: seen };
  const land = ['manager', 'worker', 'fork'].includes(role) ? await quiet('ground', () => ground(e, a.prompt, '', a.description), {}) : {};
  if (land.deny) return { kind: 'ground', deny: land.deny };
  const no = await place(e, role, { name: m?.name || '' }); if (no) return no;
  if (there) e.elsewhere = async () => { const who = { role, name: m?.name || '', task: a.prompt || '' }, r = await ready(); if (r.ok) return seats.start(e, who); places.back(e.tool_use_id, e.session_id); return seats.keep(e, who, r); };
  appendLine(EXPECTED, { t: Date.now(), session: e.session_id, role, name: m?.name || '', parent: me, task: own.prompt || '', use: e.tool_use_id, ground: land.mine, near: land.near, about: a.description || '' });
  return own.prompt === a.prompt ? null : { input: own };
}
// A result you can see (a picture, a layout, a colour on the screen, a movement) is made by the artist alone. Any other seat is refused
// such a brief once, with the reason. What counts is what the work changes: a brief that names more things a person looks at than code
// it touches is stopped. A brief that changes nothing ("Changes: nothing", with no word that asks for a change) is not stopped; a loose
// "read only" or "nothing else" in the words does not exempt it.
const SEEN_PHRASE = /on[- ]screen|on the screen|(?:colou?r|layout|placement|spacing|alignment|size|position) of the (?:screen|page|panel|button|menu|window|icon|sprite|texture|tooltip|ui|header|tab|label|bar|list|card|minimap|banner)|(?:screen|page|panel|button|menu|window|icon|sprite|texture|tooltip|ui|header|tab|label|bar|card) (?:layout|colou?r|placement|spacing|alignment|look|appearance|size)|(?:is|be|stays?|stay|should be|must be|so (?:they|it) are) visible|line(?:s|d)? up|lined up|neat(?:ly)?\b|looks? (?:right|wrong|better|worse|good|bad|cramped|dull|odd|off|cut|blurry|fine|ugly|flat|busy)|moves? (?:across|smoothly)|sits? (?:at|in|on|near) the (?:bottom|top|left|right|edge|corner|middle|centre|center)|cut off|overlap(?:s|ping)? (?:each other|the)/i;
const SEEN_WORD = /grids?|colou?rs?|pictures?|images?|screenshots?|pixels?|fonts?|icons?|sprites?|textures?|shades?|hues?|tints?|brightness|contrast|opacity|transparen(?:t|cy)|shadows?|glows?|gradients?|headers?|panels?|buttons?|menus?|windows?|tooltips?|labels?|minimaps?|banners?|badges?|portraits?|outlines?|borders?|spacing|layouts?|hud|bars?|glyphs?|legib(?:le|ility)|readab(?:le|ility)|cramped|overlaps?|overlapping|dull|blurry|blurred|flicker(?:s|ing)?|visib(?:le|ly)|invisible|centred|centered|aligned?|align|animat(?:e|es|ed|ion)|bigger|smaller|thicker|thinner|bolder|appearance|screens?|dialogs?|popups?|pop-ups?|checkbox(?:es)?|sliders?|dropdowns?|tabs?|corners?|rounded|zoom(?:s|ed|ing)?|highlight(?:s|ed)?|hover(?:s|ing|ed)?|scrollbars?|notifications?|captions?|headings?/i;
const SEEN_ANY = new RegExp(`${SEEN_PHRASE.source}|\\b(?:${SEEN_WORD.source})\\b`, 'gi');
// Words that say the work is about code, data or files: a file type, a path, a parser or a cache, a verb of reading or counting data.
// Where they outnumber the things a person looks at, the brief is code.
const CODE_ANY = /\.(?:cs|js|mjs|cjs|ts|py|c|h|cpp|json|xml|yaml|csv|dll|xaml)\b|src\/|\bjson\b|\bxml\b|\bparse[sd]?\b|\bparsing\b|parser|loader|\bcach(?:e|es|ed|ing)\b|\bstored?\b|\bstoring\b|\bvalidat\w*|\bcompute[sd]?\b|\bcalculat\w*|\bcount(?:s|ed)? the\b|\bprint(?:s|ed)?\b|\bconsole\b|\bsort(?:s|ed)?\b|\bmigrat\w*|\brefactor\w*|\brename[sd]?\b|\bsplit\b|\bextract\w*|\bretry\b|\bretries\b|\bexpose[sd]?\b|\bclass(?:es)?\b|\bmethods?\b|\bfunctions?\b|\bvariables?\b|\bfields?\b|\bconstants?\b|\bunit tests?\b|\bregex\b|\bapi\b|\bendpoints?\b|\bthreads?\b|\bdatabase\b|\bschema\b|\bmodules?\b|\benums?\b|\bstructs?\b|\bproperty\b|\bproperties\b|\bdictionary\b|\bintegers?\b|\bdefs?\b|\bdefName\b|\bcommits?\b|\bcompil\w*|\bexceptions?\b|\bnull\b|\bnetwork\b|\bdownload\w*|\btimeouts?\b|\bsettings? (?:file|json|class)|\bconfig(?:uration)?\b|\blinter\b|\bmath\b|\bmigration\b|\bdata model\b|\bmap math\b/gi;
const CHANGE = /\b(?:make|makes|change|changes|changed|set|sets|move|moves|fix|fixes|align|adjust|stop|show|widen|render|add|remove|rename|shrink|enlarge|replace|update|put|place|use)\b/i;
const ANSWER = /\b(?:answers?|answering|replies|reply|report back|tell me|one line|best first)\b/i;
// The first thing that counts as seen, or '' when the brief is about code (or changes nothing).
export function seenBrief(text) {
  const body = String(text || '').replace(/^\s*Changes:.*$/gim, '');
  const seen = body.match(SEEN_ANY) || [];
  if (!seen.length) return '';
  if (/^\s*Changes:\s*nothing\b/im.test(String(text || '')) && !CHANGE.test(body)) return '';
  // A brief that asks for an answer back in words and changes nothing (a ranking, a verdict) leaves nothing for a person to look at.
  if (ANSWER.test(body) && !CHANGE.test(body)) return '';
  if ((body.match(CODE_ANY) || []).length >= seen.length) return '';
  return SEEN_PHRASE.exec(body)?.[0] || seen[0];
}
// Sent again unchanged, a brief passes only when it says why it is not a visual one (or why nothing can be seen from its seat).
const NOT_SEEN = /\bnot (?:a |an )?(?:visual|visible|on[- ]screen|seen|picture|image)\b|\bnobody (?:can )?(?:sees?|looks?|see)\b|\bnothing (?:is )?(?:seen|shown|visible)\b|\bcode only\b|\bno (?:picture|screen|image)\b|\bbecause\b/i;
function elsewhere(e, seat, text) {
  const word = seenBrief(text);
  if (!word || seat === 'artist') return null;
  // The key is the first sentence: a reason added after it is the same brief, sent again.
  const first = once(e.session_id, `seen ${seat} ${(text || '').split(/(?<=[.!?])\s+|\n/)[0].slice(0, 80)}`);
  if (!first && NOT_SEEN.test(text || '')) return null;
  return `This brief asks for a result you can see ("${word}") and goes to ${seat}, not to the artist, who alone makes what can be seen: send it to the artist, or cut that part out, and start again. If it has to stay with ${seat}, send it again with one sentence saying why it is not a visual brief (for example "not visual: the count is read from the log, because ...").`;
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
// The same for somebody who begins, or goes on, in a process of their own.
export async function seated(e) {
  if (/^(?:compact|clear)$/.test(e.source || '')) return null;
  const s = seat(e.agent_id); if (!s) return null;
  const again = e.source === 'resume', x = again ? null : readLines(EXPECTED).findLast((l) => l.use === s.use) || { name: s.name, parent: s.parent, task: s.next[0] || '' };
  once(e.agent_id, 'who'); e.notes.push(...await told(e, x, again), voice(e.role, e.agent_id));
  if (!again) e.notes.push(`Nobody can ask the human from where you are. What only they could allow goes into your report, word for word, with the reason.${s.copy ? ` You work in a copy of the project: ${s.copy}. Read and change files there and nowhere else, and go there first in every shell.` : ''}`);
  return null;
}
export function stumbled(e) { noteAgent('trouble', e, { text: `no answer from DeepSeek: ${String(e.last_assistant_message || e.error || '').split('\n')[0].slice(0, 200)}` }); return null; }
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
// comes back once, with the reason. Sent again unchanged, it passes only with one sentence saying why no attempt is possible.
const FAULT = /\b(?:bugs?|broken|breaks?|fails?|failing|failed|failures?|crash(?:es|ed)?|hangs?|hanging|throws?|throwing|threw|exceptions?|errors?|errored|wrong|regressions?|corrupt(?:s|ed)?)\b/i;
const FAULT_PHRASE = /\b(?:does not|doesn'?t|do not|don'?t|not)\s+(?:work|load|start|open|save|run|build|pass|respond|show)\b|\bnot working\b/i;
// A sentence that says a fault is there; "nothing is broken" says there is none.
const MEND = /\b(?:fix(?:ed|es)?|mend(?:ed|s)?|tried|attempt(?:s|ed)?|patch(?:ed)?|repair(?:ed)?|rewr(?:ote|itten)|reverted|retried|worked around|workaround|commit(?:ted)?)\b|\b(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gi;
// Words that make an attempt word in the same clause a negated one ("Not fixed", "have not tried a fix").
const NEG = /\b(?:not|never|no|nor|without|haven'?t|hasn'?t|didn'?t|isn'?t)\b|n't\b/i;
const WHY = /\b(?:because|no way|not possible|impossible|out of (?:scope|reach)|outside (?:this|the|my)|unable to (?:reproduce|test|run|reach|see)|(?:can ?not|can'?t|could not|couldn'?t) reproduce)\b/i;
// A fault word counts unless a negation stands within two words before it ("nothing is broken", "no failures"); "not sure yet" after it is no negation of it.
const NEG_BEFORE = /\b(?:no|nothing|none|never|without|nor|not|isn'?t|aren'?t|wasn'?t|don'?t|doesn'?t|didn'?t|hasn'?t|haven'?t)\s+(?:\S+\s+){0,2}$/i;
const named = (s) => FAULT_PHRASE.test(s) || [...s.matchAll(new RegExp(FAULT.source, 'gi'))].some((m) => !NEG_BEFORE.test(s.slice(0, m.index)));
const attempted = (text) => text.split(/[.!?;,\n]+/).some((c) => [...c.matchAll(MEND)].some((m) => !NEG.test(c.slice(0, m.index))));
// What is wrong with a report that names a fault: '' when nothing is.
export function faultBrief(text) {
  const t = String(text || '');
  if (!t.split(/(?<=[.!?;])\s+|\n+|,?\s+\bbut\b\s+/i).some(named) || attempted(t)) return '';
  if ([...ledger.load().problems.keys()].some((id) => t.includes(id))) return '';
  return 'The report names a fault, but shows no attempt to mend it and no task recorded for it.';
}
function unmended(e, text) {
  const why = faultBrief(text);
  if (!why) return null;
  // The key is the named sentences: a reason added after them is the same report, sent again.
  const key = text.split(/(?<=[.!?;])\s+|\n+/).filter(named).join(' ').slice(0, 200);
  const first = once(e.agent_id, `fault unmended ${key}`);
  if (!first && WHY.test(text)) return null;
  return `${why} Try the fix, or open the task in the ledger, then send the whole report again. If no attempt is possible, send the same report again with one sentence saying why (for example "could not reproduce it, because ...").`;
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
  // A mind the app ended on an error is a fault that is mendable now: its work is unfinished and what it knew is kept for whoever takes it up.
  noteAgent('trouble', e, { text: `ended by the app: ${String(e.last_assistant_message || e.error || '').split('\n')[0].slice(0, 200)}`, mend: Boolean(e.error) });
  stopped(e, 'CUT OFF');
  const m = bank.byId(e.agent_id); if (m) await quiet('keep', () => bank.keep(m.name, e.transcript_path, e.agent_id));
  bank.clearRest(e.agent_id);
  return null;
}
// A mind whose memory is being condensed must not wake up as nobody.
export async function condense(e) { if (!e.main) { const m = bank.byId(e.agent_id); if (m) { await quiet('keep', () => bank.keep(m.name, e.transcript_path, e.agent_id)); e.notes.push(`Keep word for word who you are:\n${bank.nature(m.name)}`); } } return null; }
