// Runs one mind that DeepSeek answers: the app itself, in a process beside the conversation, with the role, the tools, the
// guards and the record of a mind like any other. The app starts this next to the step that asked for the mind, and ends it
// with the conversation. The harness decided before, in lead/seats.mjs; here is only what has to run.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { AT_WORK, change, HERE, letters as take, marked, owes, seat as known, seats, waiting } from '../core/seats.mjs';
import { alive } from '../core/store.mjs';
import { isInside, read, readJson, ROOT, STATE, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { halted } from '../lead/bank.mjs';
import { address, costs, doubt, key, money, paid, ready, seatFor, spentSince, standing } from '../lead/deepseek.mjs';
import { noteAgent } from '../lead/minds.mjs';
import { cut, hold, over, said, tellLead } from '../lead/seats.mjs';
import { isOff } from '../off.mjs';
import { isHarnessCommand } from '../prove/guard.mjs';
import { calls } from '../prove/shell.mjs';
import { logError } from './memo.mjs';
import { open } from './relay.mjs';

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); }), WINDOWS = process.platform === 'win32', LOOK = 200;
const CLOSED = 'the conversation was closed in the middle of the work';
// Whether the app is still there. On Windows a shell can stand between the two and outlive the app; what is printed then reaches
// nobody any more, so an empty line now and then finds out.
const parent = process.ppid, BEAT = 5000; let beat = Date.now(), deaf = false;
const listen = () => { for (const out of [process.stdout, process.stderr]) out.on('error', () => { deaf = true; }); };
const orphan = () => { if (Date.now() - beat > BEAT) { beat = Date.now(); process.stdout.write('\n'); } return deaf || process.ppid !== parent || !alive(parent); };
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

// Node's Windows job can terminate the seat with its parent before it can run any cleanup. A detached process survives the job
// and waits on a pipe owned by this seat, which closes even on forced termination.
function watch(id) {
  const code = 'const { watchOrphan } = await import(process.argv[1]); await watchOrphan(...process.argv.slice(2));';
  const watcher = spawn(process.execPath, ['--input-type=module', '-e', code, import.meta.url, id, String(process.pid), String(parent)], { detached: true, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  watcher.on('error', (e) => logError(e, `watch seat ${id}`));
  watcher.stdin.on('error', () => {});
  watcher.stdin.unref();
  watcher.unref();
}

export async function watchOrphan(id, owner, caller) {
  await new Promise((done) => {
    process.stdin.once('end', done);
    process.stdin.once('error', done);
    process.stdin.resume();
  });
  if (!alive(Number(caller))) cut(id, Number(owner), CLOSED);
}

// The mind that this very step started or woke. The step is still being looked at by others, so it can take a moment.
const DECIDED = 65000;
async function mine(i) {
  if (HERE() || isOff() || !i.tool_use_id) return null;
  const input = typeof i.tool_input === 'string' ? json(i.tool_input) || {} : i.tool_input || {};
  if (i.tool_name === 'Agent' ? !standing().on : !seats().length) return null;
  for (const until = Date.now() + (i.tool_name === 'Agent' || seats().some((s) => [s.id, s.name?.toLowerCase(), s.called?.toLowerCase()].includes(String(input.to || '').toLowerCase())) ? DECIDED : 0); ; await wait(50)) { const id = marked(i.tool_use_id); if (id) return known(id); if (Date.now() >= until || orphan()) return null; }
}
export async function seat(input) {
  listen(); const s = await mine(input); if (!s) return leave(0);
  // One process for each: whoever is first runs them.
  const me = change(s.id, (x) => {
    if (x.state !== 'starts' || (x.pid && alive(x.pid))) return null;
    if (WINDOWS) watch(s.id);
    return { ...x, state: 'works', pid: process.pid };
  });
  if (me.pid !== process.pid) return leave(0);
  try { await run(me); } catch (e) { logError(e, `seat ${s.id}`); end(s.id, 'cut', `the harness itself failed: ${e?.message || e}`, true); }
  return leave(0);
}
// Whatever still hangs open must not keep this process here.
const leave = (code) => new Promise(() => { process.exitCode = code; process.stdout.write('', () => process.exit(code)); });

// Everybody else's settings of the app for this conversation would send the answers elsewhere, or tell the mind that it sits in
// somebody else's. The key goes to nobody.
const KEPT = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDE_CODE_TMPDIR'], NOT_THEIRS = /^(?:CLAUDE|ANTHROPIC|AI_AGENT|DEEPSEEK|HARNESS_CALLER|HARNESS_DEEPSEEK|MCP_)/i;
export function around(env, more) {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => KEPT.includes(k.toUpperCase()) || !NOT_THEIRS.test(k)));
  for (const k of ['NO_PROXY', 'no_proxy']) out[k] = [out[k], '127.0.0.1'].filter(Boolean).join(',');
  return { ...out, ...more };
}
// What the human let the conversation do holds here too. Where the app itself would ask them or weigh a step, nobody here can:
// edits inside the project go through, and so do the project's own checks.
const MODES = { bypassPermissions: 'bypassPermissions', dontAsk: 'dontAsk', plan: 'plan', acceptEdits: 'acceptEdits', auto: 'acceptEdits' };
export function may(tool, input, s) {
  const command = input?.command || ''; if (tool === 'mcp__h__h' || (command && isHarnessCommand(command))) return '';
  if (s.mode === 'auto' && /^(?:Bash|PowerShell)$/.test(tool) && command) { const all = calls(command).filter((c) => c.name), checks = config().verify.map((r) => new RegExp(r, 'i')); if (all.length && all.every((c) => c.name === 'cd' || checks.some((r) => r.test([c.name, ...c.args].join(' ')))) && !/[>`]|\$\(/.test(command)) return ''; }
  if (/^(?:Edit|Write|NotebookEdit)$/.test(tool) && ['auto', 'acceptEdits'].includes(s.mode) && s.copy && isInside(path.resolve(input.file_path || input.notebook_path || '/'), s.copy)) return '';
  return `The human would have to allow this, and nobody can ask them from here. Go on with whatever doesn't need it, and write into your report exactly what has to run and why: your lead runs it.`;
}
// The program of the app that runs the conversation. Its own word for it comes first.
export function program(args, own = process.env.HARNESS_APP || process.env.CLAUDE_CODE_EXECPATH || 'claude', windows = WINDOWS) {
  if (/\.[cm]?js$/i.test(own)) return { file: process.execPath, args: [own, ...args], shell: false };
  if (!windows || /\.exe$/i.test(own)) return { file: own, args, shell: false };
  // A script of Windows runs only in a shell, and that takes every space for an end.
  const whole = (a) => (/^[\w.:\\/=-]+$/.test(a) ? a : `"${a}"`);
  return { file: whole(own), args: args.map(whole), shell: true };
}
const role = (s) => read(path.join(ROOT, '.claude', 'agents', `${s.role}.md`)) || '';

async function run(first) {
  const { id } = first, patience = (value('deepseek.patience') ?? 0) * 6e4, dir = path.join(STATE, 'seats', id), k = key(), most = value('deepseek.dollars'); let last = null;
  const relay = await open({ key: k, address: address(), seats: { own: first.seat, below: seatFor('worker') },
    used: (u) => { const at = Date.now(); paid({ t: at, seat: id, who: u.who || id, by: u.seat, input: u.input + u.write, read: u.read, output: u.output, dollars: costs(u.seat, { input: u.input + u.write, read: u.read, output: u.output }, at) }); last = null; },
    trouble: (t) => { last = t; if (t.fatal) doubt(); },
    allowed: () => (most && spentSince(Date.now() - 864e5) >= most ? `DeepSeek has cost $${most} in the last 24 hours, the most it may (deepseek.dollars)` : '') });
  if (first.copy && !fs.existsSync(first.copy)) { const g = spawnSync('git', ['worktree', 'add', '-q', '-b', `worktree-${id}`, first.copy], { cwd: ROOT, encoding: 'utf8', windowsHide: true }); if (g.status) { relay.close(); end(id, 'cut', `their copy of the project could not be made: ${(g.stderr || g.error?.message || '').trim().split('\n')[0]}`, true); return; } }
  const compact = value(`compact.${first.role}`), effort = value(`effort.${first.role}`), settings = path.join(dir, 'settings.json');
  const env = { ANTHROPIC_BASE_URL: relay.url, ANTHROPIC_AUTH_TOKEN: relay.token, ANTHROPIC_API_KEY: '' };
  writeJson(settings, { outputStyle: 'default', env, ...(compact ? { autoCompactWindow: compact } : {}), ...(/^omitClaudeMd:\s*true/m.test(role(first)) ? { claudeMdExcludes: ['**/CLAUDE.md', '**/CLAUDE.local.md', '**/.claude/rules/**'] } : {}) });
  const there = fs.existsSync(first.record), p = program(['-p', '--agent', first.role, '--model', `${first.seat}[1m]`, ...(effort ? ['--effort', effort] : []), '--permission-mode', MODES[first.mode] || 'default', '--permission-prompt-tool', 'stdio', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--settings', settings, ...(first.copy ? ['--add-dir', first.copy] : []), there ? '--resume' : '--session-id', first.uuid]);
  const child = spawn(p.file, p.args, { cwd: ROOT, windowsHide: true, shell: p.shell, stdio: ['pipe', 'pipe', 'pipe'], env: around(process.env, { ...env, HARNESS_SEAT: id, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_ATTRIBUTION_HEADER: '0', CLAUDE_CODE_MAX_RETRIES: '4', CLAUDE_CODE_FORK_SUBAGENT: '1' }) });
  let gone = false, err = '', rest = '', below = [], done = null, pause = 0; const results = [], write = (m) => { if (!gone) child.stdin.write(`${JSON.stringify(m)}\n`); };
  const ended = new Promise((r) => { child.on('error', (e) => { err += e.message; gone = true; r(); }); child.on('close', () => { gone = true; r(); }); });
  child.stdin.on('error', () => {}); child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    rest += d; const all = rest.split('\n'); rest = all.pop();
    for (const m of all.map(json).filter(Boolean)) {
      if (m.type === 'system' && m.subtype === 'background_tasks_changed') below = m.tasks || [];
      else if (m.type === 'result') results.push(m);
      else if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') { const no = may(m.request.tool_name, m.request.input, first); if (no) noteAgent('trouble', { agent_id: id, agent_type: first.role, session_id: first.session, transcript_path: first.record }, { text: `needs the human for ${m.request.tool_name} ${String(m.request.input?.command || m.request.input?.file_path || '').split('\n')[0].slice(0, 120)}` }); write({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: no ? { behavior: 'deny', message: no } : { behavior: 'allow', updatedInput: m.request.input } } }); }
    }
  });
  const say = (text) => write({ type: 'user', message: { role: 'user', content: text } });
  // Takes what is waiting for them. Whoever reported already and hears more is at work again.
  const hand = () => { let got = []; if (known(id).next.length) change(id, (x) => { got = x.next; return { ...x, next: [], begun: true }; }); got.forEach(say); return got.length; };
  const quit = async () => { relay.shut('they were told to end here'); write({ type: 'control_request', request_id: `end-${id}`, request: { subtype: 'interrupt' } }); child.stdin.end(); if (await Promise.race([ended.then(() => true), wait(4000)])) return; if (WINDOWS) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGKILL'); await Promise.race([ended, wait(2000)]); };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { end(id, 'cut', CLOSED); relay.shut('it is over'); child.stdin.end(); setTimeout(() => { child.kill(); process.exit(0); }, 1000); });
  hand();
  // Pressed while tier 1 only waited, the stop sends no event. The minds of the conversation that it ended show it.
  let looked = Date.now(); const pressed = () => { if (Date.now() - looked < 2000) return false; looked = Date.now(); const { session } = known(id); return halted({ session, transcript: path.join(path.dirname(first.record), `${session}.jsonl`) }); };
  while (!done) {
    await Promise.race([wait(LOOK), ended]);
    if (pressed()) hold(known(id).session, 'held by the human\'s stop');
    const s = known(id);
    if (s.hold || isOff() || orphan()) { await quit(); done = s.hold || isOff() ? ['held', s.hold || 'the human switched the harness off'] : ['cut', CLOSED]; break; }
    if (results.length) {
      const r = results.pop(); results.length = 0;
      if (r.is_error || r.subtype !== 'success') {
        const why = last?.why || String(r.result || r.errors?.join('; ') || r.subtype || 'no answer').split('\n')[0].slice(0, 300);
        // Too busy, or away for a moment: patience first. Everything they know is still there.
        if (!last?.fatal && last && patience && pause < patience) { const now = Math.max(patience / 60, pause); for (const until = Date.now() + now; Date.now() < until && !known(id).hold && !orphan() && !isOff();) await wait(Math.min(LOOK, now)); pause = now * 2; say('The line was gone for a while. Go on exactly where you were.'); continue; }
        await quit(); done = ['waits', why]; break;
      }
      pause = 0;
      // Somebody they started is still at work, and will wake them.
      if (below.length) continue;
      let more = false; change(id, (x) => { more = x.next.length > 0; return more ? null : { ...x, state: 'rests', pid: 0, why: '', owes: process.pid }; });
      if (more) { noteAgent('start', { agent_id: id, agent_type: s.role, session_id: s.session, transcript_path: s.record }, { use: s.use, task: s.about }); hand(); continue; }
      child.stdin.end(); await Promise.race([ended, wait(10000)]); if (!gone) await quit();
      report(s, r); relay.close(); return;
    }
    if (gone) { done = ['cut', `their process ended${err.trim() ? `: ${err.trim().split('\n').at(-1).slice(0, 300)}` : ' without a word'}`]; break; }
    hand();
  }
  relay.close(); end(id, done[0], done[1], done[0] !== 'held' && !orphan());
}
// Not at work any more, and no report: whoever leads them hears why, unless it was the human who ended it.
function end(id, state, why, tell = false) {
  const s = change(id, (x) => (x.pid === process.pid || AT_WORK.includes(x.state) ? { ...x, state, why, pid: 0, hold: '', told: tell, owes: tell ? process.pid : 0 } : null)); over(s, state === 'held' ? 'HELD' : 'CUT OFF');
  if (tell) tellLead(s, `${said(s)}, ${s.role} on DeepSeek, could not go on: ${why}. Nothing is lost: they keep everything they know and did, and the plan was not used instead. Once that is mended, a message to them goes on where they were.`);
}
function report(s, r) {
  let copy = '';
  if (s.copy && fs.existsSync(s.copy)) {
    const git = (...a) => spawnSync('git', a, { cwd: s.copy, encoding: 'utf8', windowsHide: true }).stdout?.trim() || '';
    if (!git('status', '--porcelain') && git('rev-parse', 'HEAD') === spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).stdout?.trim()) { spawnSync('git', ['worktree', 'remove', s.copy], { cwd: ROOT, windowsHide: true }); spawnSync('git', ['branch', '-D', `worktree-${s.id}`], { cwd: ROOT, windowsHide: true }); } else copy = `\nTheir copy: ${s.copy} (branch worktree-${s.id})`;
  }
  over(s, /\b(DONE|PARTIAL|BLOCKED|UNKNOWN)\b/.exec(r.result || '')?.[1]);
  tellLead(s, `The report of ${said(s)}, ${s.role} on DeepSeek${s.about ? `, "${s.about}"` : ''} (${money(spentSince(0, s.id))} so far):\n${String(r.result || '').trim() || '(no words)'}${copy}`);
}

// Runs from the moment tier 1 rests. When somebody on DeepSeek has something to say, it says so and ends, and that wakes tier 1.
// While the human has stopped everything, letters wait.
export async function letters(i) {
  listen();
  if (HERE() || i.agent_id || !i.session_id || isOff()) return leave(0);
  const { session_id: session } = i, file = path.join(STATE, 'seats', `waits-${session.replace(/[^\w-]/g, '_')}`), paused = () => !!readJson(path.join(STATE, 'paused.json'), {})[session];
  const there = () => seats().some((s) => s.session === session && owes(s));
  if (!there() && !waiting('', session)) return leave(0);
  writeJson(file, { pid: process.pid });
  for (;; await wait(LOOK)) {
    if (orphan() || isOff() || readJson(file, null)?.pid !== process.pid) return leave(0);
    // First whether somebody is still there, then whether a letter is: the other way round one could come in between.
    const more = there(); if (!waiting('', session)) { if (more) continue; return leave(0); }
    if (paused()) continue;
    // Several who are done at almost the same time are told at once.
    await wait(LOOK); const all = take('', session); if (!all.length) continue;
    await new Promise((done) => { process.stderr.write(`${all.join('\n\n')}\n`, done); }); return leave(2);
  }
}
