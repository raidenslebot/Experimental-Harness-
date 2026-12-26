// Project-local glue between DeepSeek Harness and an installed Agnostic Harness.
// This file has no dependency on DSH packages so it can be tested with plain Node.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const BRIDGE_VERSION = '0.1.0';
export const STATE_FOLDER = ['state', 'dsh-bridge'];

export function samePath(a, b) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** Find the nearest directory that carries an installed Agnostic Harness. */
export function findHarnessRoot(startDir, existsSync = fs.existsSync) {
  if (!startDir || typeof startDir !== 'string') return null;
  let dir;
  try { dir = path.resolve(startDir); } catch { return null; }
  for (;;) {
    if (existsSync(path.join(dir, '.harness', 'h.mjs')) && existsSync(path.join(dir, '.harness', 'project.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

export function readProject(root) {
  const project = readJson(path.join(root, '.harness', 'project.json'));
  if (!project || typeof project !== 'object') return null;
  return {
    name: typeof project.name === 'string' ? project.name.slice(0, 160) : path.basename(root),
    harness: typeof project.harness === 'string' ? project.harness.slice(0, 160) : 'Agnostic Harness',
    goal: typeof project.goals === 'string' ? project.goals.slice(0, 1200) : '',
  };
}

const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const count = (value) => Number.isInteger(value) && value >= 0 ? value : 0;

/** A small, non-sensitive projection of the Harness status for DSH's UI and bridge. */
export function readPanel(root) {
  const p = readJson(path.join(root, '.harness', 'state', 'panel.json'));
  if (!p || typeof p !== 'object') return null;
  const usage = p.usage && typeof p.usage === 'object' ? p.usage : {};
  const tiers = p.tiers && typeof p.tiers === 'object' ? p.tiers : {};
  const tier = (name) => {
    const t = tiers[name] && typeof tiers[name] === 'object' ? tiers[name] : {};
    return { slots: number(t.slots), working: count(t.working), primed: count(t.primed) };
  };
  const deepseek = p.deepseek && typeof p.deepseek === 'object' ? p.deepseek : {};
  return {
    at: number(p.at),
    name: typeof p.name === 'string' ? p.name.slice(0, 160) : null,
    harness: typeof p.harness === 'string' ? p.harness.slice(0, 160) : null,
    on: p.on !== false,
    score: number(p.score),
    usage: { percent: number(usage.percent), week: number(usage.week), target: number(usage.target) },
    tiers: { manager: tier('manager'), worker: tier('worker') },
    bank: { count: count(p.bank?.count), places: count(p.bank?.places) },
    deepseek: { on: deepseek.on === true, mode: typeof deepseek.mode === 'string' ? deepseek.mode.slice(0, 24) : 'auto' },
  };
}

/** Stable, compact guidance placed in the system prompt only for attached Agents. */
export function harnessBrief(project) {
  if (!project) return '';
  return [
    `${project.harness || 'Agnostic Harness'} is attached to this workspace as "${project.name}".`,
    'Use the harness_query tool to spend context on purpose:',
    'call "pack" with a specific task before broad discovery; call "find" or "show" for one verified lookup;',
    'call "check" on a draft that cites paths, symbols or quotes; call "learn" only for a proven reusable rule.',
    'Its answers are compact and checked against the project; prefer them over dumping broad files into context.',
  ].join(' ');
}

export function emptyUsage() {
  return {
    calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0,
    cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, errors: 0, lastAt: null,
  };
}

const usageNumber = (value) => Math.max(0, Math.trunc(number(value) ?? 0));

export function addUsage(stats, raw, extra = {}) {
  const u = raw && typeof raw === 'object' ? raw : {};
  const input = usageNumber(u.inputTokens);
  const output = usageNumber(u.outputTokens);
  // DSH's four billing buckets are disjoint: inputTokens is UNCACHED input and
  // cached prompt tokens are reported separately. Reasoning is already inside
  // outputTokens, so it is recorded for information but never added again.
  const cacheRead = usageNumber(u.cacheReadTokens);
  const cacheWrite = usageNumber(u.cacheWriteTokens);
  const total = usageNumber(u.totalTokens) || input + cacheRead + cacheWrite + output;
  stats.calls += 1;
  stats.inputTokens += input;
  stats.outputTokens += output;
  stats.totalTokens += total;
  stats.cacheReadTokens += cacheRead;
  stats.cacheWriteTokens += cacheWrite;
  stats.reasoningTokens += usageNumber(u.reasoningTokens);
  if (extra.error) stats.errors += 1;
  stats.lastAt = extra.at ?? Date.now();
  return stats;
}

export function appendUsage(root, record) {
  try {
    const dir = path.join(root, '.harness', ...STATE_FOLDER);
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'usage.jsonl'), JSON.stringify(record) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

export function attemptsFile(root) {
  return path.join(root, '.harness', 'state', 'economy', 'attempts.jsonl');
}

export function toolCallsFile(root) {
  return path.join(root, '.harness', 'state', 'dsh-bridge', 'tools.jsonl');
}

export function rolesFile(root) {
  return path.join(root, '.harness', 'state', 'dsh-bridge', 'roles.jsonl');
}

/** Last explicit Tier 1 assignment per delegated DSH session; no topology inference. */
export function readRoles(root) {
  const roles = new Map();
  let lines = [];
  try { lines = fs.readFileSync(rolesFile(root), 'utf8').split('\n'); } catch { return roles; }
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row?.version === 1 && typeof row.id === 'string' && row.id && ['manager', 'worker', null].includes(row.tier)) {
        if (row.tier === null) roles.delete(row.id);
        else roles.set(row.id, { tier: row.tier, by: typeof row.by === 'string' ? row.by : null, at: Number.isFinite(row.at) ? row.at : null });
      }
    } catch { /* ignore a torn or malformed row, never invent authority */ }
  }
  return roles;
}

export function appendRole(root, record) {
  try {
    const file = rolesFile(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

/** Append one completed DSH turn's usage. A verdict is recorded later in outcomes.jsonl. */
export function appendAttempt(root, record) {
  try {
    const file = attemptsFile(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

/** Append one harness_query telemetry row: action, size, outcomes and time only. */
export function appendToolCall(root, record) {
  try {
    const file = toolCallsFile(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

export function limitText(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n[truncated by Agnostic Harness bridge at ${max} characters]`;
}

/**
 * Run the project's own h CLI without a shell. The DSH desktop executable is Electron:
 * ELECTRON_RUN_AS_NODE lets that same executable run the script in a child process.
 */
export function runHarness(root, argv, options = {}) {
  const timeoutMs = options.timeoutMs ?? 25000;
  const maxBuffer = options.maxBuffer ?? 1024 * 1024;
  const executable = options.executable ?? process.execPath;
  const script = path.join(root, '.harness', 'h.mjs');
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(executable, [script, ...argv], {
        cwd: root, env: { ...(options.env ?? process.env), ELECTRON_RUN_AS_NODE: '1', HARNESS_BRIDGE: 'dsh' },
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ ok: false, code: null, signal: null, timedOut: false, stdout: '', stderr: '', text: String(error?.message || error) });
      return;
    }
    let stdout = '', stderr = '', settled = false, timedOut = false, overflow = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener('abort', abort);
      resolve(result);
    };
    const stop = () => { try { child.kill(); } catch { /* already gone */ } };
    const abort = () => stop();
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    if (options.signal) {
      if (options.signal.aborted) { abort(); }
      else options.signal.addEventListener('abort', abort, { once: true });
    }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length < maxBuffer) stdout += chunk;
      if (stdout.length > maxBuffer) { overflow = true; stdout = stdout.slice(0, maxBuffer); stop(); }
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < Math.min(maxBuffer, 256 * 1024)) stderr += chunk;
    });
    child.on('error', (error) => finish({ ok: false, code: null, signal: null, timedOut, stdout, stderr: String(error?.message || error), text: String(error?.message || error) }));
    child.on('close', (code, signal) => {
      const body = [stdout.trim(), stderr.trim() && !stdout.trim() ? stderr.trim() : ''].filter(Boolean).join('\n');
      const notes = [];
      if (timedOut) notes.push(`[h timed out after ${timeoutMs} ms]`);
      if (overflow) notes.push(`[h output exceeded ${maxBuffer} bytes]`);
      if (options.signal?.aborted) notes.push('[h cancelled]');
      if (code !== 0 && code !== null) notes.push(`[h exited with code ${code}]`);
      finish({ ok: code === 0 && !timedOut && !overflow && !options.signal?.aborted, code, signal, timedOut, stdout, stderr, text: [...notes, body].filter(Boolean).join('\n') });
    });
    try { child.stdin.end(typeof options.input === 'string' ? options.input : ''); } catch { /* child already closed */ }
  });
}

const textArg = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} must be a non-empty string`);
  const s = value.trim();
  if (s.length > max) throw new Error(`${name} must be at most ${max} characters`);
  return s;
};

/** Validate and translate one harness_query tool action into argv for h. */
export async function invokeHarnessAction(root, args, options = {}, runner = runHarness) {
  if (!args || typeof args !== 'object') throw new Error('harness_query expects an object');
  const action = args.action;
  let argv, input = '';
  if (action === 'now') argv = ['now'];
  else if (action === 'pack') argv = ['pack', textArg(args.task, 'task', 4000)];
  else if (action === 'find') argv = ['find', textArg(args.name, 'name', 200)];
  else if (action === 'show') argv = ['show', textArg(args.target, 'target', 1000)];
  else if (action === 'check') {
    input = textArg(args.text, 'text', 60000);
    argv = ['check', '-'];
  } else if (action === 'learn') {
    const rule = textArg(args.rule, 'rule', 1200);
    const id = textArg(args.id, 'id', 48);
    if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(id)) throw new Error('id must use at most 48 lowercase letters, digits, hyphen or underscore');
    const when = textArg(args.when, 'when', 800);
    const proof = textArg(args.proof, 'proof', 1200);
    const scope = args.scope === 'agnostic' ? 'agnostic' : 'user';
    argv = ['learn', rule, '--id', id, '--when', when, '--proof', proof, '--scope', scope];
  } else throw new Error('action must be one of: now, pack, find, show, check, learn');
  const result = await runner(root, argv, { ...options, input });
  return { ok: result.ok, text: result.text, exitCode: result.code };
}
