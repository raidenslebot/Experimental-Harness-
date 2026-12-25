// The one entry for every Claude Code hook. It reads the event, does what the rules ask for and answers in the form
// Claude Code expects. Its own mistakes never stop a session: they are logged, shown once, and the event goes on.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/config.mjs';
import { checkCommand, checkPath, isHarnessCommand, touch } from './lib/guard.mjs';
import { budgetFor, count, spent } from './lib/meter.mjs';
import { agentFile, events, readCalls, tail, textOf } from './lib/transcript.mjs';
import { appendLine, CLAUDE_DIR, HARNESS, isInside, now, plural, read, readJson, readLines, rel, ROOT, sha, STATE, tokens, write } from './lib/util.mjs';
import { undecided, value } from './lib/values.mjs';

const lib = (name) => import(`./lib/${name}.mjs`);
const ERRORS = path.join(STATE, 'errors.log');
const CAP = 10000; // Claude Code cuts what a hook adds to a conversation at 10,000 characters.

const fit = (t) => { if (t.length <= CAP) return t; const f = path.join(STATE, 'long', `${sha(t)}.txt`); write(f, t); const end = `\n(It goes on in ${rel(f)})`; return t.slice(0, CAP - end.length) + end; };
const say = (event, ...parts) => { const t = parts.filter(Boolean).join('\n'); return t ? { hookSpecificOutput: { hookEventName: event, additionalContext: fit(t) } } : null; };
let input = {};
const tally = (kind, data = {}) => count(kind, input.agent_id ? { agent: input.agent_id, ...data } : data);
const deny = (why, kind = 'denied') => { tally(kind); return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: fit(why) } }; };

// What an agent or session has met before. One small file per fact, so that parallel hooks don't overwrite each other.
const seen = (who, key) => path.join(STATE, 'seen', String(who).replace(/[^\w-]/g, '_'), sha(key));
const once = (who, key) => { const f = seen(who, key); try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, key, { flag: 'wx' }); return true; } catch { return false; } };
const times = (who, key) => { const f = seen(who, `count ${key}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, '.'); return fs.statSync(f).size; };
const forget = (who, key) => fs.rmSync(seen(who, key), { force: true });
const trouble = async (i, text) => (await lib('agents')).noteAgent('trouble', i, { text });
// Notes for tier 1 that arise while an agent works, delivered with the next event of the main conversation.
const MAIL = path.join(STATE, 'mail.jsonl');
const post = (text) => appendLine(MAIL, { at: now(), text });
const mail = () => { const all = readLines(MAIL); if (!all.length) return ''; fs.rmSync(MAIL, { force: true }); return all.map((m) => m.text).join('\n'); };

const logError = (e, event) => { try { fs.mkdirSync(STATE, { recursive: true }); fs.appendFileSync(ERRORS, `${now()} ${event}: ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ')}\n`); } catch { /* nowhere to log */ } };
const quiet = async (event, fn, fallback = '') => { try { return await fn(); } catch (e) { logError(e, event); return fallback; } };
// Work that may take a while runs on its own: clock, index, exchange with the Agnostic Harness.
function background() {
  if (process.env.HARNESS_QUIET) return;
  spawn(process.execPath, [path.join(CLAUDE_DIR, 'h.mjs'), 'background'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
const reminder = (role) => config().reminders[role || 'main'] || '';

async function sessionStart(i) {
  const s = i.session_id;
  appendLine(path.join(STATE, 'transcripts.jsonl'), { dir: path.dirname(i.transcript_path || ''), session: s, at: now(), source: i.source });
  // After a start, a clear or a compaction the conversation no longer holds what was said once.
  for (const key of ['format', 'rules']) forget(s, key);
  if (!fs.existsSync(seen(s, 'scan'))) { let size = 0; try { size = fs.statSync(i.transcript_path).size; } catch { /* a new session */ } write(seen(s, 'scan'), String(size)); }
  background();
  const t0 = await lib('tier0'), waiting = t0.pending(), u = undecided();
  const errors = (read(ERRORS) || '').trim().split('\n').filter(Boolean), sync = (await lib('sync')).lastSync();
  return say('SessionStart', reminder(),
    await quiet('resume', async () => (await lib('ledger')).resume()),
    u.length ? `${plural(u.length, 'value')} undecided. Until tier 1 decides them, the parts that need them stay switched off: node .claude/h.mjs values` : '',
    waiting.length ? `Messages from the user that wait for a review: ${waiting.map((p) => p.id).join(', ')}` : '',
    await quiet('usage', async () => (await lib('usage')).line()),
    sync && !sync.ok ? `The last exchange with the Agnostic Harness had problems: node .claude/h.mjs sync` : '',
    errors.length ? `${plural(errors.length, 'error')} inside the harness's own hooks, the last: ${errors.at(-1)}` : '');
}

async function userPrompt(i) {
  const t0 = await lib('tier0'), text = i.prompt || '';
  const line = await quiet('usage', async () => (await lib('usage')).line());
  if (!text.trim()) return null;
  if (t0.isAutomatic(text)) return say('UserPromptSubmit', mail(), line);
  // A bare command such as /compact says nothing to review; what follows a command does.
  const typed = /^\/[\w:-]+\s*([\s\S]*)$/.exec(text.trim());
  if (typed && !typed[1].trim()) return null;
  const rec = t0.record(text, { session: i.session_id, attachments: (i.attachments || []).map((a) => ({ type: a.type, file_path: a.file_path })) });
  return say('UserPromptSubmit', t0.sheet(rec, { full: once(i.session_id, 'format') }), reminder(), mail(), line);
}

const LOOK = /^(?:Read|Grep|Glob|ToolSearch|LSP)$|get_usage$/;
// What the main conversation must settle before it does anything else.
async function mainFirst(i, own) {
  const t0 = await lib('tier0');
  const open = t0.pending().filter((p) => !p.session || p.session === i.session_id);
  if (!open.length || own || LOOK.test(i.tool_name)) return null;
  // If the harness itself broke since the message came, the work must not hang on it.
  let broken = 0; try { broken = fs.statSync(ERRORS).mtimeMs; } catch { /* no errors */ }
  if (broken > Date.parse(open[0].at)) return null;
  return deny(`The user's message ${open[0].id} is not reviewed yet, and that comes before all other work: node .claude/h.mjs review ${open[0].id} <<'EOF' ... EOF (without text it prints the message and the form)`, 'review-first');
}

// Budget, usage limit and lessons of an agent.
async function agentFirst(i, own, notes) {
  const role = i.agent_type, me = i.agent_id;
  if (i.tool_name === 'SendMessage' || i.tool_name === 'SubagentHandback') return null;
  const alone = await quiet('usage', async () => (await lib('usage')).tier1Only(), null);
  if (alone && !own) return deny(`${alone.l.used}% of the 5-hour limit is used, so tier 1 now works alone until the reset. Stop here and hand over in a report: what is done, what is not, where it is, and what comes next.`, 'usage-stop');
  const most = budgetFor(role);
  if (most) {
    const s = spent(i.transcript_path, me), warn = value('budget.warn');
    if (s.used >= most && !own) return deny(`This agent's budget of ${most.toLocaleString('en-US')} tokens is used up. Report now: DONE, PARTIAL or BLOCKED, what is finished, what is not, where it is, and what the next agent should do first.`, 'budget');
    if (warn !== null && s.used >= most * warn && once(me, 'warn')) notes.push(`${Math.round((s.used / most) * 100)}% of this agent's budget is used. Finish the most important part and report before the rest runs out.`);
  }
  if (once(me, 'lessons')) await quiet('lessons', async () => {
    const task = readCalls(agentFile(i.transcript_path, me)).prompt;
    const found = task ? (await lib('lessons')).relevant(task) : [];
    if (!found.length) return;
    tally('lessons', { n: found.length });
    notes.push(`Proven here before and close to this task (after use: node .claude/h.mjs lessons helped <id>, or: lessons wrong <id> "<why>"):\n${found.map((f) => f.text).join('\n')}`);
  });
  return null;
}

async function beforeRead(i) {
  const f = i.tool_input.file_path, who = i.agent_id || i.session_id;
  if (!f) return null;
  if (!fs.existsSync(f)) {
    const { pathHint } = await lib('search'), { openIndex } = await lib('index'), db = await openIndex();
    let hint = '';
    if (db) try { hint = pathHint(db, f); } finally { db.close(); }
    return deny(`${rel(f)} does not exist. ${hint ? `The closest real path: ${hint}` : 'Nothing with a similar name is indexed.'} Look paths up instead of guessing them: node .claude/h.mjs path "<part of the name>"`, 'path-hint');
  }
  const most = value('read.outline');
  if (most === null || i.tool_input.offset || i.tool_input.limit || i.tool_input.pages || !fs.statSync(f).isFile()) return null;
  const { isText } = await lib('index');
  if (!isText(path.extname(f).toLowerCase())) return null;
  const size = tokens(read(f) || '');
  if (size <= most || !once(who, `outline ${path.resolve(f)}`)) return null;
  const { openIndex } = await lib('index'), { outlineOf } = await lib('search'), db = await openIndex();
  if (!db) return null;
  let text = null;
  try { text = outlineOf(db, rel(f), value('answer.tokens') ?? most); } finally { db.close(); }
  if (!text) return null;
  tally('outline', { saved: size - tokens(text) });
  return deny(`Not an error, an outline instead of ${size.toLocaleString('en-US')} tokens:\n${text}\nRead the lines that matter (offset and limit), or print one declaration: node .claude/h.mjs show "<Owner.Name>". The same call again reads the whole file.`, 'outline-shown');
}

async function beforeAgent(i, notes) {
  const usage = await lib('usage'), alone = await quiet('usage', () => usage.tier1Only(), null);
  if (alone) return deny(`${usage.report()} No agents start until then.`, 'usage-stop');
  if (!i.agent_id && i.tool_input.subagent_type !== 'judge') { const why = await quiet('focus', async () => (await lib('focus')).behind()); if (why) return deny(why, 'share-kept'); }
  const bad = await quiet('brief', async () => (await lib('check')).checkText(i.tool_input.prompt || '', { cwd: i.cwd, names: false, hedges: false }), []);
  if (bad.length) return deny(`The brief points to things that don't exist, and the agent would build on them. Fix them (if something is to be created, say so in that line) and start the agent again:\n- ${bad.join('\n- ')}`, 'brief-returned');
  notes.push(await quiet('usage', () => usage.line()));
  return null;
}

async function preToolUse(i) {
  const tool = i.tool_name, input = i.tool_input || {}, role = i.agent_type || '', notes = [];
  const shell = tool === 'Bash' || tool === 'PowerShell', own = shell && isHarnessCommand(input.command || '', { stdin: !i.agent_id });
  const first = i.agent_id ? await agentFirst(i, own, notes) : await mainFirst(i, own);
  if (first) return first;
  let r = null;
  if (tool === 'Read') r = await beforeRead(i);
  else if (tool === 'Agent') r = await beforeAgent(i, notes);
  else if (shell && !own) r = checkCommand(input.command || '', role);
  else if (/^(?:Edit|Write|NotebookEdit)$/.test(tool)) r = checkPath(input.file_path || input.notebook_path || '', role);
  if (r?.hookSpecificOutput) return r;
  if (r?.deny) return deny(r.deny);
  if (r?.ask) { tally('asked'); return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: r.ask } }; }
  if (r?.note && once(i.agent_id || i.session_id, `note ${r.note}`)) notes.push(r.note);
  return say('PreToolUse', ...notes);
}

async function postToolUse(i) {
  const tool = i.tool_name, input = i.tool_input || {}, res = i.tool_response, out = [], cmd = input.command || '';
  let system = '', updated;
  const changed = (list) => quiet('index', async () => { touch('edited'); await (await lib('index')).updateFiles(list); });
  if (/^(?:Edit|Write|NotebookEdit)$/.test(tool)) {
    const f = input.file_path || input.notebook_path;
    await changed([f]);
    // A typing error in the harness's own code would silently switch it off.
    if (f?.endsWith('.mjs') && isInside(path.resolve(f), HARNESS)) { const { node } = await lib('gate'); const c = node(ROOT, ['--check', f]); if (c.status) out.push(`${rel(f)} does not parse any more, so the harness is off until it is fixed: ${c.stderr.split('\n').filter((l) => /Error|^\S+:\d+$/.test(l)).join(' ')}`); }
  } else if (tool === 'Bash' || tool === 'PowerShell') {
    const own = isHarnessCommand(cmd, { stdin: true }), diff = res?.bashEditDiff;
    if (diff?.changedFiles?.length) await changed(diff.changedFiles);
    else if (!own && !/^\s*(?:ls|dir|cat|type|head|tail|rg|grep|find|git\s+(?:status|log|diff|show)|pwd|echo|Get-\w+)\b/i.test(cmd)) touch('edited');
    if (own && !i.agent_id && /h\.mjs["']?\s+review\s/.test(cmd)) { const t0 = await lib('tier0'), r = t0.lastReview(); if (r && once(i.session_id, `shown ${r.id}`)) system = `Harness score ${t0.score()} of 1000${r.score > t0.score() ? ` (${r.score} proposed, waiting for the independent reading)` : ''}: ${r.why.score} Next, ${r.first}: ${r.next}`; }
    if (!own && res && typeof res === 'object' && !res.isImage) {
      const { trim } = await lib('trim'), next = {};
      for (const k of ['stdout', 'stderr']) { const t = res[k] ? trim(res[k], { command: cmd }) : null; if (t) { next[k] = t; tally('trim', { saved: tokens(res[k]) - tokens(t) }); } }
      if (Object.keys(next).length) updated = { ...res, ...next };
    }
  } else if (tool.startsWith('mcp__') && /usage/i.test(tool)) await quiet('usage', async () => (await lib('usage')).readAnswer(res, 'the app'));
  if (!i.agent_id) { const m = mail(); if (m) out.push(m); }
  const text = fit(out.filter(Boolean).join('\n'));
  if (!text && !system && !updated) return null;
  return { ...(system ? { systemMessage: fit(system) } : {}), ...(text || updated ? { hookSpecificOutput: { hookEventName: 'PostToolUse', ...(text ? { additionalContext: text } : {}), ...(updated ? { updatedToolOutput: updated } : {}) } } : {}) };
}

async function postToolUseFailure(i) {
  const who = i.agent_id || i.session_id, error = String(i.error || ''), out = [];
  if (i.is_interrupt) return null;
  const lines = error.split('\n').filter((l) => l.trim() && !/^Exit code \d+$/.test(l.trim())), head = (lines.find((l) => /error|exception|cannot|not found|denied|fail/i.test(l)) || lines[0] || '').trim();
  const most = value('errors.repeat'), n = head ? times(who, `${i.tool_name} ${head.replace(/\d+/g, '#')}`) : 0;
  if (most !== null && n >= most) { tally('same-error'); if (i.agent_id) await trouble(i, `the same error ${n} times: ${head}`); out.push(`The same error, ${n} times now. Repeating the method will not change it: look at what it assumes, read the source or the documentation of what fails, and try a different way${i.agent_id ? ', or report BLOCKED with what you know' : ', and log the attempts (node .claude/h.mjs try)'}.`); }
  if (/does not exist|no such file|cannot find|could not find|not found/i.test(error)) {
    const { openIndex } = await lib('index'), { pathHint } = await lib('search'), db = await openIndex();
    if (db) try {
      const wrong = new Set([...error.matchAll(/["'`]?((?:[A-Za-z]:)?[\w.@ -]*(?:[\\/][\w.@ ()-]+)+\.\w+)["'`]?/g)].map((m) => m[1].trim()).filter((p) => !fs.existsSync(path.resolve(i.cwd || ROOT, p))));
      for (const p of wrong) { const h = pathHint(db, p); if (h) { tally('path-hint'); out.push(`${p} does not exist. The closest real path: ${h}`); } }
    } finally { db.close(); }
  }
  return say('PostToolUseFailure', ...out);
}

async function subagentStart(i) {
  const role = i.agent_type;
  await quiet('agents', async () => (await lib('agents')).noteAgent('start', i));
  if (role === 'judge') return say('SubagentStart', (await lib('tier0')).packet() || 'There is nothing to score.');
  if (!['manager', 'worker', 'artist'].includes(role)) return null;
  const most = budgetFor(role);
  return say('SubagentStart', `You are ${role} ${i.agent_id}; other agents reach you under that id.${most ? ` Your budget: ${most.toLocaleString('en-US')} tokens of new input and output.` : ''} ${reminder(role)}${config().orders[role] ? ` ${config().orders[role]}` : ''}`);
}

async function subagentStop(i) {
  const answer = await checkReport(i);
  if (answer?.decision !== 'block') await quiet('agents', async () => (await lib('agents')).stopped(i, /\b(DONE|PARTIAL|BLOCKED)\b/.exec(i.last_assistant_message || '')?.[1]));
  return answer;
}
async function checkReport(i) {
  const role = i.agent_type, text = i.last_assistant_message || '', most = value('report.returns');
  if (role === 'judge') {
    const t0 = await lib('tier0');
    if (!t0.packet()) return null;
    const r = t0.judged(text);
    if (r.problems && times(i.agent_id, 'judge') <= (most ?? 1)) return { decision: 'block', reason: `The scores can't be used yet:\n- ${r.problems.join('\n- ')}\nAnswer with one line per message: id score "their words"` };
    if (r.text) { post(r.text); return { systemMessage: `Harness score ${t0.score()} of 1000. ${r.text}` }; }
    return null;
  }
  if (!['manager', 'worker', 'artist'].includes(role) || !text.trim() || most === null) return null;
  const { calls } = readCalls(i.agent_transcript_path || agentFile(i.transcript_path, i.agent_id));
  const bad = await (await lib('check')).checkText(text, { cwd: i.cwd, calls, status: true });
  tally('report-checked');
  if (!bad.length) return null;
  if (times(i.agent_id, 'report') <= most) { tally('report-returned'); return { decision: 'block', reason: `The report does not match reality yet. Correct the work or the report, and send the whole report again:\n- ${bad.join('\n- ')}` }; }
  tally('report-unfixed');
  post(`The report of ${role} ${i.agent_id} still has these mistakes: ${bad.join(' | ')}`);
  return null;
}

// Messages the user sent while tier 1 was working can reach the conversation without passing the prompt hook.
async function missed(i, t0) {
  const file = seen(i.session_id, 'scan'), { text, next } = tail(i.transcript_path || '', Number(read(file) || 0));
  write(file, String(next));
  const known = new Set(t0.messages().map((m) => m.text.trim())), out = [];
  for (const line of text.split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || e.isMeta || e.isCompactSummary) continue;
    let said = '';
    if (e.type === 'user' && !(Array.isArray(e.message?.content) && e.message.content.some((b) => b.type === 'tool_result'))) said = textOf(e.message?.content);
    else if (e.type === 'attachment' && e.attachment?.type === 'queued_command' && e.attachment.commandMode !== 'task-notification') said = textOf(e.attachment.prompt);
    said = (said || '').trim();
    if (!said || known.has(said) || t0.isAutomatic(said) || /^\/[\w:-]+$/.test(said) || /^<(?:command|local)/.test(said)) continue;
    known.add(said);
    out.push(t0.record(said, { session: i.session_id, at: (e.timestamp || now()).slice(0, 19) + 'Z', whileWorking: true }));
  }
  return out;
}

async function stop(i) {
  const t0 = await lib('tier0'), late = await quiet('missed', () => missed(i, t0), []);
  if (late.length) return { decision: 'block', reason: fit(late.map((r) => t0.sheet(r, { full: once(i.session_id, 'format') })).join('\n\n')) };
  const open = t0.pending().filter((p) => p.session === i.session_id);
  if (open.length && times(i.session_id, `open ${open[0].id}`) <= 2) return { decision: 'block', reason: `The user's message ${open.map((p) => p.id).join(', ')} still waits for its review: node .claude/h.mjs review ${open[0].id}` };
  const text = i.last_assistant_message || '', most = value('report.returns');
  if (most !== null && text.trim()) {
    const bad = await quiet('check', async () => (await lib('check')).checkText(text, { cwd: i.cwd, hedges: false }), []);
    if (bad.length && times(i.session_id, `answer ${i.prompt_id || sha(text)}`) <= most) { tally('answer-returned'); return { decision: 'block', reason: `Parts of this answer don't match the files. Correct them for the user in one short message:\n- ${bad.join('\n- ')}` }; }
  }
  t0.noteContext(() => ({ answeredAt: now(), answer: text }));
  background();
  return null;
}

const HANDLERS = {
  SessionStart: sessionStart, UserPromptSubmit: userPrompt, PreToolUse: preToolUse, PostToolUse: postToolUse, PostToolUseFailure: postToolUseFailure,
  SubagentStart: subagentStart, SubagentStop: subagentStop, Stop: stop,
  Interrupt: async (i) => { if (i.source === 'user') (await lib('tier0')).noteContext((c) => ({ interrupts: [...(c.interrupts || []), { at: now(), reason: i.reason }] })); return null; },
  StopFailure: async (i) => { (await lib('usage')).fromLimitMessage(i.last_assistant_message || i.error_details || ''); return null; },
  PreCompact: async () => 'Keep word for word: every request, rule, complaint and decision of the user with its M- and A- number; every exclusion ("not", "never", "until"); open problems, attempts, causes and guesses with their numbers; exact paths, names, commands and values that are still needed; what was checked, how, and what is still unchecked. Say what is under way and the next step. Leave out file contents and command output that can be read again, and everything that is finished and recorded in the ledger.',
};

try {
  input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}');
  // "plain" agents run without the harness, so that both ways can be compared in one session.
  const handler = input.agent_type === 'plain' || process.env.HARNESS_OFF ? null : HANDLERS[input.hook_event_name];
  const answer = handler ? await handler(input) : null;
  if (typeof answer === 'string') process.stdout.write(answer); else if (answer) process.stdout.write(JSON.stringify(answer));
} catch (e) {
  logError(e, input.hook_event_name || 'input');
  if (once(input.session_id || 'none', `error ${String(e?.message || e)}`)) process.stdout.write(JSON.stringify({ systemMessage: `The harness hit an error in its ${input.hook_event_name} hook and let this step pass unchecked: ${e?.message || e}. Details: node .claude/h.mjs doctor` }));
}
