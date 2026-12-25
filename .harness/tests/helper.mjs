// A throwaway project with its own copy of the harness these tests belong to, used the way an agent uses it: through
// the command line and through the hooks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyHarness, node } from '../lib/gate.mjs';
import { CLAUDE_DIR } from '../lib/util.mjs';

// Only for the tests. In real use tier 1 decides these.
export const VALUES = {
  'answer.tokens': 1500, 'answer.line': 200, 'read.outline': 300, 'output.keep': 400, 'index.file': 2000, 'match.path': 0.6, 'match.lesson': 0.4, 'match.same': 0.5,
  'lessons.tokens': 300, 'lessons.trust': 2, 'attempt.gain': 5, 'attempt.stepBack': 3, 'errors.repeat': 3, 'report.returns': 1, 'budget.manager': 0, 'budget.worker': 1000, 'budget.artist': 0,
  'budget.warn': 0.8, 'compact.main': 200000, 'compact.manager': 150000, 'compact.worker': 100000, 'compact.artist': 200000, 'bash.chars': 30000, 'outputs.megabytes': 20, 'tier0.sheet': 600, 'tier0.audit': 1,
  'usage.target': 95, 'usage.lead': 15, 'usage.window': 30, 'usage.fresh': 20, 'repeat.times': 3, 'watch.seconds': 1, 'watch.silent': 10, 'watch.drift': 10,
};

export function project(t, files = {}, { values = VALUES, own = {}, git = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h-test-'))), at = (...p) => path.join(dir, ...p), claude = at('.claude');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  copyHarness(CLAUDE_DIR, claude);
  for (const f of ['ledger', 'lessons', 'base.json']) fs.rmSync(path.join(claude, 'harness', f), { recursive: true, force: true });
  const put = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
  put('.claude/harness/project.json', JSON.stringify({ name: 'Test', harness: 'Test Harness', goals: 'Pass.', ...own }));
  put('.claude/harness/ledger/values.jsonl', Object.entries(values).map(([name, value]) => JSON.stringify({ at: '2026-01-01T00:00:00Z', name, value, why: 'test', by: 'test' })).join('\n') + '\n');
  for (const [f, text] of Object.entries(files)) put(f, text);
  // Outside the project, as in real life; otherwise the project's own index and snapshots would see it change.
  const config = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h-home-'))), transcript = path.join(config, 'projects', 'p', 's1.jsonl');
  t.after(() => fs.rmSync(config, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const env = { HARNESS_QUIET: '1', CLAUDE_CONFIG_DIR: config };
  if (git) for (const a of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'start']]) run('git', a);
  function run(cmd, args) { const r = node(dir, ['-e', 'const r=require("node:child_process").spawnSync(process.argv[1],process.argv.slice(2),{encoding:"utf8"});process.stdout.write(r.stdout||"");process.stderr.write(r.stderr||"");process.exitCode=r.status', cmd, ...args]); return `${r.stdout}${r.stderr}`; }
  // Runs a harness command and returns what it printed; code says whether it succeeded.
  const h = (args, input = '') => { const r = node(dir, ['.claude/h.mjs', ...args], { env, input }); return Object.assign(new String(`${r.stdout}${r.stderr}`), { code: r.status }); };
  // Sends one hook event and returns the parsed answer, or null.
  const hook = (event, input = {}) => { const r = node(dir, ['.claude/harness/hook.mjs'], { env, input: JSON.stringify({ session_id: 's1', transcript_path: transcript, cwd: dir, hook_event_name: event, ...input }) }); if (r.stderr) throw new Error(r.stderr); try { return r.stdout ? JSON.parse(r.stdout) : null; } catch { return r.stdout; } };
  const lines = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); };
  const agentFile = (id) => path.join(transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${id}.jsonl`);
  const errors = () => { try { return fs.readFileSync(at('.claude/harness/state/errors.log'), 'utf8'); } catch { return ''; } };
  return { dir, at, put, run, h, hook, lines, transcript, agentFile, errors, read: (f) => fs.readFileSync(at(f), 'utf8'), exists: (f) => fs.existsSync(at(f)) };
}
export const context = (r) => r?.hookSpecificOutput?.additionalContext || '';
export const refusal = (r) => (r?.hookSpecificOutput?.permissionDecision === 'deny' ? r.hookSpecificOutput.permissionDecisionReason : '');
// An answer of the model with its token use, as Claude Code writes it.
export const step = (id, usage, content = [], at = new Date().toISOString(), model = 'claude-haiku-5-5') => ({ type: 'assistant', timestamp: at, message: { id, role: 'assistant', model, content, usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...usage } } });
export const asked = (text, at = new Date().toISOString()) => ({ type: 'user', timestamp: at, message: { role: 'user', content: text } });
export const result = (id, content, error = false) => ({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] } });
