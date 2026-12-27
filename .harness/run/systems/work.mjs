// The work itself: what may be touched, what a change does to the index, and output that would crowd out the thinking.
import fs from 'node:fs';
import path from 'node:path';
import { problem as brace } from '../syntax.mjs';
import { agentFile, agentMeta, follow, isAgentFile } from '../../core/transcript.mjs';
import { cost, isInside, plural, read, rel, ROOT, sha, STATE, appendLine, readLines, abs } from '../../core/util.mjs';
import { undecided, value } from '../../core/values.mjs';
import { openIndex } from '../../know/index.mjs';
import { pathHint } from '../../know/search.mjs';
import { trim } from '../../know/trim.mjs';
import { step, told } from '../../lead/ground.mjs';
import { count } from '../../lead/meter.mjs';
import { write as journal, shown as journalShown } from '../../lead/journal.mjs';
import { byId } from '../../lead/bank.mjs';
import { everyone } from '../../lead/places.mjs';
import { noteAgent } from '../../lead/minds.mjs';
import { asks } from '../../human/score.mjs';
import { checkText } from '../../prove/check.mjs';
import { checkCommand, checkDoor, checkPath, touch } from '../../prove/guard.mjs';
import { resume } from '../../prove/ledger.mjs';
import { lastSync } from '../../grow/sync.mjs';
import { background } from '../background.mjs';
import { ERRORS, once, post, quiet, repeated, times } from '../memo.mjs';
import { task } from '../task.mjs';

// Other servers bring tools of their own that change files.
const EDITS = /^(?:Edit|Write|NotebookEdit)$/, FOREIGN = /^mcp__.*(?:write|edit|create|update|append|replace|move|rename|copy|delete|remove)/i, PLACES = ['file_path', 'path', 'filename', 'filePath', 'destination', 'source', 'new_path', 'old_path'], READS = path.join(STATE, 'reads.jsonl');
// The mind is the one the event names. Its order, files and last words come from its own record, never from whichever file is newest.
function own(e) {
  const file = e.transcript_path || '', record = e.agent_transcript_path || (file && e.agent_id && !isAgentFile(file) ? agentFile(file, e.agent_id) : file);
  const f = follow(record), known = everyone().get(e.agent_id), parent = known ? known.parent : (agentMeta(e.transcript_path, e.agent_id)?.parentAgentId || '');
  const leader = parent ? (byId(parent)?.name || parent) : 'tier 1';
  if (!f.prompt) return `This mind's order is not on record. Its leader is ${leader}.`;
  const changed = [], seen = new Set();
  for (const c of f.calls) { if (!EDITS.test(c.name) || !c.ok) continue; const p = rel(c.input.file_path || c.input.notebook_path || ''); if (p && !seen.has(p)) { seen.add(p); changed.push(p); } }
  return [f.prompt.trim(), `Your lead is ${leader}.`, `Files changed so far: ${changed.length ? changed.join(', ') : 'none'}.`, f.said ? `Last reported: ${f.said}` : 'Last reported: nothing yet.'].join('\n');
}
export async function start(e) {
  appendLine(path.join(STATE, 'transcripts.jsonl'), { dir: path.dirname(e.transcript_path || ''), session: e.session_id, at: new Date().toISOString(), source: e.source });
  background();
  // Only the lead conversation is given the lead's page. After a condensing, anybody else is given what they need to go on.
  if (!e.main) { if (e.source === 'compact') e.notes.push(own(e)); return null; }
  const u = undecided(), errors = (read(ERRORS) || '').trim().split('\n').filter(Boolean), sync = lastSync();
  e.notes.push(await quiet('resume', () => resume()), await quiet('journal', () => journalShown()),
    u.length ? `${plural(u.length, 'value')} undecided. Until tier 1 decides them, the parts that need them stay switched off: h values` : '',
    sync && !sync.ok ? 'The last exchange with the Agnostic Harness had problems: h sync' : '',
    errors.length ? `${plural(errors.length, 'error')} inside the harness, the last: ${errors.at(-1)}` : '');
  return null;
}
// Files outside the project belong to somebody else until the human names them; the guard's own rules come from the project.
export async function before(e) {
  let r = null;
  // A relative delete target is judged from the root and from the working directory; a refusal from either stands, so the working directory can only tighten the answer.
  if (e.command) { if (e.own) r = checkDoor(e.command); else { const root = checkCommand(e.command, e.role), here = e.cwd ? checkCommand(e.command, e.role, e.cwd) : null; r = root?.deny ? root : here?.deny ? here : root || here; } }
  else if (EDITS.test(e.tool)) {
    const f = e.args.file_path || e.args.notebook_path || '';
    r = checkPath(f, e.role);
    // Somebody else changed this file after this mind read it: its picture of the file is out of date.
    if (!r?.deny && f && fs.existsSync(f)) { const mine = readLines(READS).filter((x) => x.f === rel(f)), last = mine.findLast((x) => x.who === e.who); if (last && last.h !== sha(read(f) || '')) { const by = mine.findLast((x) => x.who !== e.who && x.w); if (once(e.who, `stale ${rel(f)} ${sha(read(f) || '')}`)) return { kind: 'stale-read', deny: `${rel(f)} has changed since you read it${by ? ` (by ${by.name || by.who})` : ''}. Read the part you want to change again, then edit.` }; } }
  }
  else if (FOREIGN.test(e.tool)) r = PLACES.map((k) => e.args[k]).filter((x) => x && typeof x === 'string' && !/^\w{2,}:\/\//.test(x)).map((f) => checkPath(f, e.role)).find((x) => x?.deny || x?.ask) || null;
  if (r?.deny) return { deny: r.deny };
  if (r?.ask) return { ask: r.ask };
  if (r?.note && once(e.who, `note ${r.note}`)) e.notes.push(r.note);
  return null;
}
const seenFile = (e, f, wrote) => { try { if (isInside(abs(f), ROOT)) appendLine(READS, { t: Date.now(), who: e.who, name: e.role, f: rel(f), h: sha(read(abs(f)) || ''), ...(wrote ? { w: 1 } : {}) }); } catch { /* gone again */ } };
let indexing = Promise.resolve();
export async function after(e) {
  const a = e.args, res = e.result;
  const changed = (list) => {
    // Each update has its own transaction. Keep writers in order while hooks can answer between them.
    indexing = indexing.then(() => quiet('index', async () => { touch('edited'); await task('index', list); }));
    return indexing;
  };
  if (e.tool === 'Read' && a.file_path) seenFile(e, a.file_path);
  if (EDITS.test(e.tool)) {
    const f = a.file_path || a.notebook_path;
    await changed([f]); seenFile(e, f, true);
    if (!e.main) await quiet('ground', () => drift(e, f, res));
    // A typing error found in the same step costs nothing; found later it costs a run, a report and a round.
    const wrong = await quiet('syntax', () => brace(path.resolve(f)));
    if (wrong) { count('syntax'); e.notes.push(`${rel(f)} does not parse: ${wrong}`); }
    return null;
  }
  if (!e.shell) return null;
  const cmd = a.command || '', diff = res?.bashEditDiff;
  if (diff?.changedFiles?.length) await changed(diff.changedFiles);
  else if (!e.own && !/^\s*(?:ls|dir|cat|type|head|tail|rg|grep|find|git\s+(?:status|log|diff|show)|pwd|echo|Get-\w+)\b/i.test(cmd)) touch('edited');
  // A program sees its full internal output. Only the program's final answer is trimmed.
  if (!e.program && !e.own && res && typeof res === 'object' && !res.isImage) {
    const next = {};
    for (const k of ['stdout', 'stderr']) { const t = res[k] ? trim(res[k], { command: cmd }) : null; if (t) { next[k] = t; count('trim', { saved: cost(res[k]) - cost(t) }); } }
    if (Object.keys(next).length) return { output: { ...res, ...next } };
  }
  return null;
}
// Two copies of one declaration that drift apart cost least on the day they do. Whoever leads hears it once, and so does whoever
// made the change; it stops nobody.
async function drift(e, f, res) {
  const me = byId(e.agent_id)?.name || e.agent_id;
  const hunks = res?.structuredPatch?.length ? res.structuredPatch : [{ newStart: 1, newLines: (read(abs(f)) || '').split('\n').length }];
  for (const x of await step(e, f, hunks, res?.originalFile)) {
    const on = x.on.join(', '), other = told([x])[0];
    if (!once(e.agent_id, `ground ${x.kind} ${x.who.id} ${on}`)) continue;
    count(`ground-${x.kind}`);
    if (x.kind === 'theirs') { e.notes.push(`This part was given to somebody else: ${other}. If your task needs it changed, say in your report what and why.`); continue; }
    e.notes.push(`Somebody else is changing the same in another copy: ${other}. Name it in your report, so that the second of you takes in the first one's change and tests again.`);
    if (once(e.session_id, `ground both ${[e.agent_id, x.who.id].sort()} ${on}`)) post(`${me} and ${x.who.name || x.who.id} are both changing ${on}, each in a copy. Decide whose change comes first: the other one takes it in and tests again before it is merged.`);
  }
}
const orderedInput = (input) => JSON.stringify(input, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
function failureStep(e) {
  const file = e.transcript_path;
  if (!e.tool_use_id || !(e.agent_transcript_path || file)) return '';
  const own = e.agent_transcript_path || (file && e.agent_id && !isAgentFile(file) ? agentFile(file, e.agent_id) : file);
  const record = own && fs.existsSync(own) ? own : file;
  return record ? follow(record).byCall.get(e.tool_use_id)?.step : '';
}
export async function failed(e) {
  const error = String(e.error || '');
  if (e.interrupted) return null;
  const lines = error.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^Exit code \d+$/.test(l));
  const head = lines.find((l) => /error|exception|cannot|not found|denied|fail/i.test(l)) || lines[0], step = head && failureStep(e);
  if (step) {
    const keys = ['words ' + sha(lines.join('\n'), 32)];
    if (e.tool_input != null) keys.push('call ' + sha(JSON.stringify([e.tool, orderedInput(e.args)]), 32));
    const n = repeated(sha(JSON.stringify([e.session_id, e.agent_id]), 32), step, keys, value('errors.repeat'));
    if (n) { count('same-error'); if (!e.main) noteAgent('trouble', e, { text: `the same error ${n} times: ${head}` }); e.notes.push(`The same error, ${n} times now. Repeating the method will not change it: look at what it assumes, read the source or the documentation of what fails, and try a different way${e.main ? ', and log the attempts (h try)' : ', or report BLOCKED with what you know'}.`); }
  }
  if (/does not exist|no such file|cannot find|could not find|not found/i.test(error)) {
    const db = await openIndex();
    if (db) try {
      const wrong = new Set([...error.matchAll(/["'`]?((?:[A-Za-z]:)?[\w.@ -]*(?:[\\/][\w.@ ()-]+)+\.\w+)["'`]?/g)].map((m) => m[1].trim()).filter((p) => !fs.existsSync(path.resolve(e.cwd || ROOT, p))));
      for (const p of wrong) { const h = pathHint(db, p); if (h) { count('path-hint'); e.notes.push(`${p} does not exist. The closest real path: ${h}`); } }
    } finally { db.close(); }
  }
  return null;
}
export async function stop(e) {
  const text = e.last_assistant_message || '', most = value('report.returns');
  if (most !== null && text.trim()) {
    const bad = await quiet('check', () => checkText(text, { cwd: e.cwd, hedges: false }), []);
    if (bad.length && times(e.session_id, `answer ${e.prompt_id || sha(text)}`) <= most) return { kind: 'answer-returned', block: `Parts of this answer don't match the files. Correct them for the human in one short message:\n- ${bad.join('\n- ')}` };
  }
  await quiet('journal', () => journal(e));
  background();
  return null;
}
const KEPT = 'Write down what no file says: what is under way and the very next step; what was found out and what shows it; what was decided and why; what was tried and did not work; open problems, attempts, causes and guesses with their numbers; exact paths, names, commands and values that are still needed; what was checked, how, and what is still unchecked; who works on what, by name. Leave out file contents and command output that can be read again (h more, h show), and everything that is finished and recorded in the ledger.';
// The human's words of a standing rule: the quote when there is one, otherwise the text as it was recorded.
const ruleWords = (a) => String(a.quote || a.text || '').trim();
// What the lead takes into the condensed memory: the handover, and every standing rule word for word. The rest of the
// conversation stays on the record (h said, h recall me) and is not copied into the restart.
export function carried() {
  const rules = asks().filter((a) => a.t === 'rule' && a.state === 'open').map(ruleWords).filter(Boolean);
  const hand = resume() || '';
  return ['Carry the handover state and every standing rule word for word. Leave out the long rows of the conversation (messages and output that can be read again), and still carry what was agreed, what is under way and the next step.', hand, rules.length ? `Standing rules, word for word:\n${rules.join('\n')}` : ''].filter(Boolean).join('\n');
}
export async function condense(e) {
  if (e.main) {
    await quiet('journal', () => journal(e));
    e.notes.push(`${KEPT} Everything the human said comes back word for word right after this, from the record: name their requests and rules by their numbers (A-, M-) and copy none of them. What was agreed with them in between and stands in no message of theirs belongs in here, with every "not", "never" and "until" in it.`);
    e.notes.push(await quiet('carry', () => carried()));
    return null;
  }
  e.notes.push(`${KEPT} The task and every message that came later come back word for word from the record, with the list of what was changed and run: copy none of that.`);
  return null;
}
