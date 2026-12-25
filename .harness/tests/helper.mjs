// A throwaway project with its own copy of the harness these tests belong to, used the way the app and a mind use it: through
// the command line, through the events, and through the tool of the process that stays.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { copyHarness, node } from '../grow/gate.mjs';

const SOURCE = path.resolve(import.meta.dirname, '..');
// Whoever runs the tests may sit in a conversation of the app. What is tested must not take that one for its own.
for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PID', 'HARNESS_CALLER', 'HARNESS_SEAT', 'DEEPSEEK_API_KEY']) delete process.env[k];
// Only for the tests. In real use tier 1 decides these.
const DECIDED = {
  'answer.size': 1500, 'answer.batch': 6000, 'answer.line': 200, 'ask.size': 60000, 'ask.atonce': 4, 'read.outline': 300, 'output.keep': 400, 'outputs.megabytes': 20, 'index.file': 2000, 'index.past': 1000,
  'match.path': 0.6, 'match.sure': 0.95, 'match.lesson': 0.4, 'match.same': 0.5, 'lessons.size': 300, 'lessons.trust': 2, 'pack.size': 200,
  'attempt.gain': 5, 'attempt.stepBack': 3, 'errors.repeat': 3, 'steps.single': 20, 'report.returns': 1, 'hands.steps': 100,
  'budget.manager': 0, 'budget.worker': 1000, 'budget.artist': 0, 'budget.dreamer': 0, 'budget.warn': 0.8,
  'seat.manager': 'sonnet', 'seat.worker': 'haiku', 'seat.artist': 'opus', 'seat.judge': 'sonnet', 'seat.dreamer': 'opus',
  'effort.manager': 'high', 'effort.worker': 'xhigh', 'effort.artist': 'high', 'effort.judge': 'high', 'effort.dreamer': 'high',
  'cache.manager': '1h', 'cache.worker': '5m', 'cache.artist': '5m', 'heat.gain': 1000, 'heat.full': 120000,
  'compact.main': 200000, 'compact.manager': 150000, 'compact.worker': 100000, 'compact.artist': 200000, 'shell.chars': 30000,
  'human.sheet': 600, 'human.audit': 1, 'score.drift': 5, 'voice.steps': 100, 'usage.target': 95, 'usage.lead': 15, 'usage.window': 30, 'usage.fresh': 20,
  'watch.seconds': 1, 'watch.silent': 10, 'watch.drift': 10, 'watch.round': 0, 'repeat.times': 3, 'dream.seeds': 3, 'dream.odds': 30,
  'gold.proofs': 2, 'trial.pairs': 3, 'serve.patience': 1000, 'slots.manager': 7, 'slots.worker': 28, 'slots.own': 3,
  'bank.manager': 100, 'bank.worker': 100, 'bank.review': 1000, 'done.times': 3, 'persona.size': 40, 'deepseek.five': 0, 'deepseek.week': 0, 'deepseek.patience': 0,
};
// A value that was defined later still gets one, so that no part of the harness is switched off without anyone noticing.
const defined = JSON.parse(fs.readFileSync(path.join(SOURCE, 'core', 'values.def.json'), 'utf8'));
export const VALUES = Object.fromEntries(Object.entries(defined).map(([k, d]) => [k, DECIDED[k] ?? d.baseline ?? d.begin?.value ?? d.options?.[0] ?? (d.kind === 'list' ? [] : 1)]));

// The harness of one project in a thread of its own, as it runs in real life, but answering at once, so that a test reads
// from top to bottom.
const THREAD = `
const { workerData: { port, flag, events, commands } } = require('node:worker_threads');
const tell = (m) => { port.postMessage(m); Atomics.add(flag, 0, 1); Atomics.notify(flag, 0); };
(async () => {
  const { handle } = await import(events), { lines } = await import(commands);
  port.on('message', async ({ kind, data }) => { try { tell(kind === 'event' ? { out: (await handle(data)) ?? null } : { out: await lines(data.q, data.text, data.who) }); } catch (e) { tell({ error: String(e?.stack || e) }); } });
  tell({ out: 'ready' });
})().catch((e) => tell({ error: String(e?.stack || e) }));`;
function thread(home, env) {
  const { port1, port2 } = new MessageChannel(), flag = new Int32Array(new SharedArrayBuffer(4)); let got = 0;
  const url = (f) => pathToFileURL(path.join(home, 'run', f)).href;
  const w = new Worker(THREAD, { eval: true, env: { ...process.env, ...env }, workerData: { port: port2, flag, events: url('events.mjs'), commands: url('commands.mjs') }, transferList: [port2] });
  w.unref(); port1.unref();
  const next = () => {
    got += 1;
    while (Atomics.load(flag, 0) < got) if (Atomics.wait(flag, 0, got - 1, 60000) === 'timed-out') throw new Error('The harness has not answered for a minute.');
    const { message } = receiveMessageOnPort(port1);
    if (message.error) throw new Error(message.error);
    return message.out;
  };
  next();
  return { ask: (kind, data) => { port1.postMessage({ kind, data }); return next(); }, close: async () => { port1.close(); await w.terminate(); } };
}

export function project(t, files = {}, { values = VALUES, own = {}, git = false, name = 'h-test-' } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))), at = (...p) => path.join(dir, ...p), home = at('.harness');
  // Outside the project, as in real life; otherwise the project's own index and snapshots would see it change.
  const app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h-home-')));
  let inside = null;
  // Windows deletes no folder that a process still stands in, so whatever a test started ends first.
  const ends = [];
  t.after(async () => { for (const end of ends) await end(); await inside?.close(); for (const d of [dir, app]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  copyHarness(SOURCE, home);
  fs.rmSync(path.join(home, 'base.json'), { force: true });
  const put = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
  put('.harness/project.json', JSON.stringify({ name: 'Test', harness: 'Test Harness', goals: 'Pass.', ...own }));
  if (Object.keys(values).length) put('.harness/ledger/values.jsonl', `${Object.entries(values).map(([name_, value]) => JSON.stringify({ at: '2026-01-01T00:00:00Z', name: name_, value, why: 'test', by: 'test' })).join('\n')}\n`);
  for (const [f, text] of Object.entries(files)) put(f, text);
  const env = { HARNESS_QUIET: '1', CLAUDE_CONFIG_DIR: app };
  function run(cmd, args) { const r = node(dir, ['-e', 'const r=require("node:child_process").spawnSync(process.argv[1],process.argv.slice(2),{encoding:"utf8"});process.stdout.write(r.stdout||"");process.stderr.write(r.stderr||"");process.exitCode=r.status', cmd, ...args]); return `${r.stdout}${r.stderr}`; }
  if (git) { run('git', ['init', '-q', '-b', 'main']); fs.appendFileSync(at('.git/info/exclude'), '.harness/ledger/\n.harness/lessons/\n'); run('git', ['add', '-A']); run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'start']); }
  // A command in a process of its own; returns what it printed, code says whether it succeeded.
  const h = (args, input = '') => { const r = node(dir, ['.harness/h.mjs', ...args], { env, input }); return Object.assign(new String(`${r.stdout}${r.stderr}`), { code: r.status }); };
  const live = () => { inside ||= thread(home, env); return inside; };
  const lines = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`); };
  // One conversation of this project: its record, its minds and its events, as the app writes and sends them.
  function chat(session) {
    const transcript = path.join(app, 'projects', 'p', `${session}.jsonl`), about = (event, input) => ({ session_id: session, transcript_path: transcript, cwd: dir, hook_event_name: event, ...input });
    const agentFile = (id) => path.join(transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${id}.jsonl`);
    // An event answered by the running harness, parsed, or null.
    const hook = (event, input = {}) => { const r = live().ask('event', about(event, input)); return r === null || typeof r === 'string' ? r : structuredClone(r); };
    // The same through a process of its own, the way the app starts one for the first event and for a message.
    const pipe = (event, input = {}) => { const r = node(dir, ['.harness/h.mjs', 'hook'], { env, input: JSON.stringify(about(event, input)) }); if (r.stderr) throw new Error(r.stderr); try { return r.stdout ? JSON.parse(r.stdout) : null; } catch { return r.stdout; } };
    // The tool of the running harness: several commands per call, one per line. who is a mind's id, or nobody for tier 1.
    const ask = (q, text = '', who = '', role = '') => { const r = live().ask('ask', { q, text, who: { id: who, role, session, transcript, cwd: dir } }); return Object.assign(new String(r.text), { code: r.ok ? 0 : 1 }); };
    // The app's note beside the record of a mind.
    const meta = (id, note) => { const f = agentFile(id).replace(/\.jsonl$/, '.meta.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(note)); };
    // Somebody comes to life as in the app: the step asks, the start names nobody's step, and only after it come the note, the
    // record with the task, and the answer to the step, which says who came of it. by: { agent_id, agent_type }
    const birth = (id, role, description = '', { prompt = 'Do it.\nChanges: nothing', by = {}, name: called = '' } = {}) => {
      const use = `toolu_${id}`, call = { tool_name: 'Agent', tool_use_id: use, tool_input: { subagent_type: role, description, prompt, ...(called ? { name: called } : {}) }, ...by }, refused = refusal(hook('PreToolUse', call));
      if (refused) return { id, refused, told: '' };
      const told = context(hook('SubagentStart', { agent_id: id, agent_type: role }));
      meta(id, { agentType: role, toolUseId: use, description, spawnDepth: by.agent_id ? 2 : 1, ...(called ? { name: called } : {}), ...(by.agent_id ? { parentAgentId: by.agent_id } : {}) });
      lines(agentFile(id), [asked(prompt)]);
      hook('PostToolUse', { ...call, tool_response: { status: 'async_launched', agentId: id } });
      return { id, refused: '', told };
    };
    let n = 0;
    const report = (id, role, text) => { n += 1; lines(agentFile(id), [step(`end-${id}-${n}`, { output_tokens: 10 }, [{ type: 'text', text }])]); return hook('SubagentStop', { agent_id: id, agent_type: role, last_assistant_message: text, agent_transcript_path: agentFile(id), stop_hook_active: false }); };
    return { session, transcript, agentFile, hook, pipe, ask, meta, birth, report };
  }
  const errors = () => { try { return fs.readFileSync(at('.harness/state/errors.log'), 'utf8'); } catch { return ''; } };
  return { dir, app, env, ends, at, put, run, h, chat, lines, errors, ...chat('s1'), read: (f) => fs.readFileSync(at(f), 'utf8'), exists: (f) => fs.existsSync(at(f)) };
}
export const context = (r) => r?.hookSpecificOutput?.additionalContext || '';
export const refusal = (r) => (r?.hookSpecificOutput?.permissionDecision === 'deny' ? r.hookSpecificOutput.permissionDecisionReason : '');
// An answer with what it took, as the app writes it.
export const step = (id, usage, content = [], at = new Date().toISOString(), model = 'claude-haiku-5-5') => ({ type: 'assistant', timestamp: at, message: { id, role: 'assistant', model, content, usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...usage } } });
export const asked = (text, at = new Date().toISOString()) => ({ type: 'user', timestamp: at, message: { role: 'user', content: text } });
export const result = (id, content, error = false) => ({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] } });
