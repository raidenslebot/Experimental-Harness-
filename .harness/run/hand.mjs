// Shell-free adapters for the detached hand runner.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { events, parseLines } from '../core/transcript.mjs';
import { read, readJson, STATE, write } from '../core/util.mjs';
import { parseReset } from '../lead/usage.mjs';

const WINDOWS = process.platform === 'win32';
const HERE = fileURLToPath(import.meta.url);
const SYSTEM = /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|SYSTEMDRIVE|TEMP|TMP|TMPDIR|LANG|LC_ALL)$/i;
const GROK_OFF = Object.fromEntries(['CLAUDE', 'CURSOR'].flatMap((app) => ['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS'].map((feature) => [`GROK_${app}_${feature}_ENABLED`, 'false'])));
export function cleanEnv(engine, home) {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => SYSTEM.test(key))),
    ...(home ? { HOME: home, USERPROFILE: home } : {}),
    ...(engine === 'codex' ? { CODEX_HOME: home } : GROK_OFF),
  };
}

export async function detach(id) {
  const p = spawn(process.execPath, [HERE, id], { detached: true, stdio: 'ignore', windowsHide: true });
  await new Promise((resolve, reject) => { p.once('spawn', resolve); p.once('error', reject); });
  p.unref();
}

const forward = (p) => p.replaceAll('\\', '/');
const key = (p) => WINDOWS ? path.resolve(p).toLowerCase() : path.resolve(p);
// Entries created on the way to the room after the job started stay readable.
export function fence(room, roots = WINDOWS
  ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `${c}:\\`).filter((p) => fs.existsSync(p))
  : ['/']) {
  const allowed = key(room), deny = [];
  const onWay = (p) => allowed.startsWith(key(p).replace(/[\\/]$/, '') + path.sep);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (key(full) === allowed) continue;
      deny.push(forward(full));
      if (onWay(full) && entry.isDirectory() && !entry.isSymbolicLink()) walk(full);
      else if (entry.isDirectory() || entry.isSymbolicLink()) deny.push(`${forward(full)}/**`);
    }
  };
  if (!roots.some(onWay)) throw new Error('Grok room is outside the local fence roots');
  for (const root of roots) {
    if (onWay(root)) walk(root);
    else deny.push(forward(root), `${forward(root).replace(/\/$/, '')}/**`);
  }
  // The CLI parses commas and parentheses as rule syntax. Match those characters conservatively.
  return deny.flatMap((p) => ['--deny', `Read(${p.replace(/[,()]/g, '?')})`, '--deny', `Grep(${p.replace(/[,()]/g, '?')})`]);
}

export function grokConfig(room, plugins) {
  write(path.join(room, '.grok', 'config.toml'), `[plugins]\ndisabled = ${JSON.stringify(plugins)}\n`);
}

function newestRollout(dir) {
  let best = '', modified = -Infinity;
  const walk = (folder) => {
    let entries;
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) {
        const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
        if (at > modified || (at === modified && file > best)) { modified = at; best = file; }
      }
    }
  };
  walk(dir);
  return best;
}

const reading = (used, reset, at) => used != null && Number.isFinite(+used) && +used >= 0 && +used <= 100
  ? { used: +used, resets: parseReset(reset, at), at } : null;
const known = (entries) => Object.fromEntries(entries.filter(([, value]) => value));
export function codexBalance(home) {
  const file = newestRollout(path.join(home, 'sessions'));
  if (!file) return {};
  let limits;
  for (const event of events(file)) limits = event.rate_limits || event.payload?.rate_limits || limits;
  const at = Date.now();
  return known([['5-hour', reading(limits?.primary?.used_percent, limits?.primary?.resets_at, at)],
    ['weekly', reading(limits?.secondary?.used_percent, limits?.secondary?.resets_at, at)]]);
}
export function claudeBalance() {
  const { at, limits } = readJson(path.join(STATE, 'limits.json'), {});
  return known((limits || []).filter((l) => ['five_hour', 'seven_day'].includes(l.kind))
    .map((l) => [l.kind === 'five_hour' ? '5-hour' : 'weekly', reading(l.percentUsed, l.resetsAt, at)]));
}
function grokBalance(engine, cwd) {
  return new Promise((resolve) => {
    const p = spawn(engine.file, [...engine.args, 'usage', '--json'], {
      cwd, env: cleanEnv('grok', engine.home), timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    });
    let text = '';
    p.stdout.setEncoding('utf8').on('data', (chunk) => {
      text += chunk;
      if (text.length > 2 ** 20) p.kill();
    });
    p.once('error', () => resolve({}));
    p.once('close', (code) => {
      try {
        const data = JSON.parse(text), at = Date.now();
        const rows = Array.isArray(data) ? data : [data];
        resolve(code === 0 ? known(rows.filter((x) => /^[\w -]+$/.test(x.period || ''))
          .map((x) => [x.period, reading(x.usedPercent, x.resetsAt, at)])) : {});
      } catch { resolve({}); }
    });
  });
}

function codex({ folder, report, sandbox, session, model, effort }) {
  return ['exec', ...(session ? ['resume', session] : []), '--json', '--skip-git-repo-check', '-o', report,
    ...(session ? ['-c', `sandbox_mode="${sandbox}"`] : ['-s', sandbox, '-C', folder]),
    ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []), '-'];
}
function grok({ room, promptFile, session, model, effort }) {
  return ['-p', ...(session ? ['-r', session] : []), '--output-format', 'json', '--no-memory', '--no-auto-update',
    '--always-approve', '--deny', 'Bash(*)', ...fence(room), '--tools', 'read_file,grep,list_dir',
    ...(model ? ['-m', model] : []), ...(effort ? ['--reasoning-effort', effort] : []),
    `Read the task in ${forward(promptFile)}. Read, search and list only under ${forward(room)}. Use full paths.`];
}

const usage = (u) => ({ input: +u?.input_tokens || 0, cached: +u?.cached_input_tokens || 0, output: +u?.output_tokens || 0 });
function codexResult(stdout, report) {
  const result = { session: '', input: 0, cached: 0, output: 0, calls: [], text: (read(report) || '').trim() };
  for (const event of parseLines(stdout)) {
    if (event.thread_id) result.session = event.thread_id;
    if (event.type === 'turn.completed') for (const [k, n] of Object.entries(usage(event.usage))) result[k] += n;
    const item = event.item;
    if (event.type !== 'item.completed' || !item) continue;
    if (item.type === 'command_execution') result.calls.push({ name: 'Bash', input: { command: item.command || '' }, ok: item.exit_code === 0 });
    if (item.type === 'file_change') for (const change of item.changes || []) result.calls.push({ name: 'Edit', input: { file_path: change.path }, ok: item.status === 'completed' });
  }
  return result;
}
function grokResult(stdout) {
  try {
    const data = JSON.parse(stdout.slice(stdout.indexOf('{')));
    const cached = +data.usage?.cache_read_input_tokens || 0;
    return { ...usage(data.usage), cached, input: usage(data.usage).input + cached, session: data.session_id || data.sessionId,
      text: typeof (data.result ?? data.message) === 'string' ? (data.result ?? data.message).trim() : '',
      error: data.is_error ? 'engine reported an error' : '', calls: [] };
  } catch { return { text: '', calls: [] }; }
}

export const adapters = {
  codex: { args: codex, result: codexResult, balance: (engine) => codexBalance(engine.home) },
  grok: { args: grok, result: grokResult, balance: grokBalance },
  claude: { balance: claudeBalance },
  deepseek: { balance: () => readJson(path.join(STATE, 'deepseek-looked.json'), null) },
};

function reason({ started, timedOut, code, signal, text, error, stdout, stderr }) {
  if (!started) return 'engine could not start';
  const shell = /CreateProcessWithLogonW failed(?::\s*(\d+))?/i.exec(`${stdout}\n${stderr}\n${text}`);
  if (shell) return `shell never started${shell[1] ? ` (Windows error ${shell[1]})` : ''}`;
  if (timedOut) return 'time limit reached';
  if (code !== 0) return signal ? `engine ended on ${signal}` : `engine exited with code ${code}`;
  if (error) return error;
  if (!text) return 'no report';
  const head = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 3).join(' ');
  const status = /\b(blocked|partial(?:ly)?|unknown)\b/i.exec(head);
  return status ? `report says ${status[1].toLowerCase()}` : '';
}

export async function runEngine(engine, turn) {
  const adapter = adapters[engine.engine], cwd = engine.engine === 'grok' ? turn.room : turn.folder;
  const args = [...engine.args, ...adapter.args(turn)];
  const child = spawn(engine.file, args, { cwd, env: cleanEnv(engine.engine, engine.home),
    detached: !WINDOWS, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let started = false, timedOut = false, stdout = '', stderr = '';
  child.on('spawn', () => { started = true; });
  child.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-32768); });
  child.stdin.on('error', () => {});
  child.stdin.end(engine.engine === 'codex' ? turn.prompt : undefined);
  const stop = setTimeout(() => {
    timedOut = true;
    if (!child.pid) return;
    if (WINDOWS) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' });
    else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already ended */ }
    child.kill('SIGKILL');
  }, turn.minutes * 60000);
  const [code, signal] = await new Promise((done) => child.once('close', (...values) => done(values)));
  clearTimeout(stop);
  write(turn.events, stdout);
  const result = adapter.result(stdout, turn.report);
  if (engine.engine === 'grok') write(turn.report, result.text);
  return { ...result, why: reason({ ...result, started, timedOut, code, signal, stdout, stderr }) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  import('../lead/hand.mjs').then(({ work }) => work(process.argv[2])).catch(() => { process.exitCode = 1; });
}
