// Runs the real Claude Code against the scripted API in a given project folder and returns what happened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startMock } from './mock.mjs';

export const flat = (c) => typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : flat(b.content))).join('\n');
const tok = (v) => Math.round(JSON.stringify(v ?? '').length / 4);

// home: a folder to go on in instead of a new one. before(home): what to put there first.
export async function runScenario({ project, scenario, args = [], claude = process.env.CLAUDE_BIN || 'claude', timeoutMs = 120000, env = {}, home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-home-')), before }) {
  const logFile = path.join(home, 'requests.jsonl');
  // A folder that was never opened by hand is not trusted, and then its own permission rules are ignored.
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, projects: { [project.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
  fs.rmSync(logFile, { force: true });
  await before?.(home);
  const mock = await startMock({ scenario, logFile, project });
  const keep = {};
  for (const k of ['PATH', 'Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'CLAUDE_CODE_GIT_BASH_PATH']) if (process.env[k]) keep[k] = process.env[k];
  const child = spawn(claude, ['-p', `${scenario.roles.main}: ${scenario.prompt || 'run the scenario.'}`, '--model', scenario.model || 'claude-opus-5-6', '--permission-mode', 'acceptEdits', '--output-format', 'json', ...args], {
    cwd: project,
    env: { ...keep, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}`, ANTHROPIC_API_KEY: 'dummy-key', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', IS_SANDBOX: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32' && !/\.exe$/i.test(claude),
  });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const timer = setTimeout(() => child.kill(), timeoutMs);
  const code = await new Promise((r) => child.on('close', r));
  clearTimeout(timer);
  mock.close();
  const requests = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { code, out, err, home, requests };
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
