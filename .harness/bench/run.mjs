// Runs the real Claude Code against the scripted API in a given project folder and returns what happened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startMock } from './mock.mjs';

export const flat = (c) => typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : flat(b.content))).join('\n');
const tok = (v) => Math.round(JSON.stringify(v ?? '').length / 4);

// home: a folder to go on in instead of a new one. before(home): what to put there first. The app is the very one this
// runs under, if it runs under one, so that a proof speaks about the version that is really used.
async function start({ project, scenario, args, claude = process.env.CLAUDE_BIN || process.env.CLAUDE_CODE_EXECPATH || 'claude', env = {}, home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-home-')), before }, talk) {
  const logFile = path.join(home, 'requests.jsonl');
  // A folder that was never opened by hand is not trusted, and then its own permission rules are ignored.
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, projects: { [project.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
  fs.rmSync(logFile, { force: true });
  await before?.(home);
  const mock = await startMock({ scenario, logFile, project });
  const keep = {};
  for (const k of ['PATH', 'Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'CLAUDE_CODE_GIT_BASH_PATH']) if (process.env[k]) keep[k] = process.env[k];
  const child = spawn(claude, ['-p', '--model', scenario.model || 'claude-opus-5-6', '--permission-mode', 'acceptEdits', ...args], {
    cwd: project,
    env: { ...keep, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}`, ANTHROPIC_API_KEY: 'dummy-key', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', IS_SANDBOX: '1', ...env },
    stdio: [talk ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32' && !/\.exe$/i.test(claude),
  });
  const said = { out: '', err: '' };
  child.stdout.on('data', (d) => { said.out += d; });
  child.stderr.on('data', (d) => { said.err += d; });
  const ended = new Promise((r) => { child.on('close', (code) => { mock.close(); r(code); }); });
  const requests = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { child, said, ended, home, requests };
}
export async function runScenario({ timeoutMs = 120000, args = [], ...o }) {
  const s = await start({ ...o, args: [`${o.scenario.roles.main}: ${o.scenario.prompt || 'run the scenario.'}`, '--output-format', 'json', ...args] });
  const timer = setTimeout(() => s.child.kill(), timeoutMs), code = await s.ended;
  clearTimeout(timer);
  return { code, ...s.said, home: s.home, requests: s.requests() };
}
// The same as a conversation that stays open, the way the desktop app keeps one: say(text) returns what came until the
// answer was finished, and in between anything may happen to the folder.
export async function openSession({ args = [], ...o }) {
  const s = await start({ ...o, args: ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...args] }, true), all = [];
  let rest = '', waiting = null, from = 0;
  s.child.stdout.on('data', (d) => { rest += d; const lines = rest.split('\n'); rest = lines.pop(); for (const l of lines) if (l.trim()) { const m = JSON.parse(l); all.push(m); if (m.type === 'result') { waiting?.(all.slice(from)); waiting = null; } } });
  s.ended.then(() => waiting?.(all.slice(from)));
  const write = (m) => s.child.stdin.write(`${JSON.stringify(m)}\n`);
  const say = (text, timeoutMs = 60000) => new Promise((done, no) => { const t = setTimeout(() => no(new Error(`No answer to: ${text}\n${s.said.err}`)), timeoutMs); from = all.length; waiting = (r) => { clearTimeout(t); done(r); }; write({ type: 'user', message: { role: 'user', content: text } }); });
  const interrupt = () => write({ type: 'control_request', request_id: `stop-${all.length}`, request: { subtype: 'interrupt' } });
  return { ...s, all, say, interrupt, close: async () => { s.child.stdin.end(); const t = setTimeout(() => s.child.kill(), 10000), code = await s.ended; clearTimeout(t); return code; } };
}

// One line per request: role, model, effort and approximate tokens (bytes / 4) by part.
export function summarise(requests) {
  return requests.map((r) => ({
    n: r.n, role: r.role, model: r.model, effort: r.body.output_config?.effort,
    total: Math.round(r.bytes / 4), system: tok(r.body.system), tools: tok(r.body.tools), toolCount: (r.body.tools || []).length, messages: tok(r.body.messages),
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const [project, file, ...args] = process.argv.slice(2);
  const scenario = JSON.parse(fs.readFileSync(file, 'utf8'));
  const r = await runScenario({ project: path.resolve(project), scenario, args });
  console.log(`exit ${r.code}  requests ${r.requests.length}  home ${r.home}`);
  for (const s of summarise(r.requests)) console.log(`${s.n} ${s.role} ${s.model} ${s.effort || ''} ~${s.total} tokens (system ${s.system}, ${s.toolCount} tools ${s.tools}, messages ${s.messages})`);
  if (r.err) console.log(r.err.slice(0, 800));
}
