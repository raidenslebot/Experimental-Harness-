// Shared helpers. No dependencies; Node 22.13 or later.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HARNESS = path.resolve(import.meta.dirname, '..');
export const CLAUDE_DIR = path.dirname(HARNESS);
export const ROOT = process.env.HARNESS_ROOT ? path.resolve(process.env.HARNESS_ROOT) : path.dirname(CLAUDE_DIR);
export const LEDGER = process.env.HARNESS_LEDGER || path.join(HARNESS, 'ledger');
export const LESSONS = process.env.HARNESS_LESSONS || path.join(HARNESS, 'lessons');
export const STATE = process.env.HARNESS_STATE ? path.resolve(process.env.HARNESS_STATE) : path.join(HARNESS, 'state');

const WINDOWS = process.platform === 'win32';

export const slash = (p) => String(p).replaceAll('\\', '/');

// Project-relative with forward slashes when inside the project, otherwise absolute with forward slashes.
export function rel(p) {
  const abs = path.resolve(ROOT, p);
  const r = path.relative(ROOT, abs);
  return r === '' ? '.' : r.startsWith('..') || path.isAbsolute(r) ? slash(abs) : slash(r);
}
export const abs = (p) => path.resolve(ROOT, p);
export const samePath = (a, b) => (WINDOWS ? slash(a).toLowerCase() === slash(b).toLowerCase() : slash(a) === slash(b));
export const isInside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

export const sha = (v, n = 12) => crypto.createHash('sha256').update(v).digest('hex').slice(0, n);
// About how many tokens a text is: word parts, groups of up to three digits, and single symbols, which is how tokenizers cut text.
export function tokens(text) { const m = String(text).match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d{1,3}|[^\sA-Za-z\d]|\n+/g); return m ? m.length : 0; }
export const today = () => new Date().toISOString().slice(0, 10);
export const now = () => new Date().toISOString().slice(0, 19) + 'Z';

export function read(file, fallback = null) {
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return fallback; }
}
export function readJson(file, fallback = null) {
  const text = read(file);
  if (text === null) return fallback;
  try { return JSON.parse(text); } catch (e) { throw new Error(`${rel(file)} is not valid JSON: ${e.message}`); }
}

// Write next to the target and rename, so that a reader never sees half a file. Windows can refuse a rename
// for a moment while another process has the file open, so retry briefly.
export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let pause = 1; ; pause *= 2) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (pause > 1024 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      sleep(pause);
    }
  }
}
export const writeJson = (file, value) => write(file, JSON.stringify(value, null, 2) + '\n');

export function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

export function appendLine(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(value) + '\n');
}
// Skips a damaged line instead of failing, because several agents can append at once.
export function readLines(file) {
  const out = [];
  for (const line of (read(file) || '').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* damaged line */ }
  }
  return out;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// Takes a named lock and returns the function that releases it. The lock holds the process id, so a lock left by a
// process that died is taken over. With wait: false a busy lock is a Problem instead of a wait.
export function lock(name, { wait = true, dir = STATE } = {}) {
  const file = path.join(dir, `${name}.lock`);
  fs.mkdirSync(dir, { recursive: true });
  for (let pause = 1; ; pause *= 2) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      const pid = Number(read(file));
      if (pid && pid !== process.pid && !alive(pid)) { fs.rmSync(file, { force: true }); continue; }
      if (!wait) throw new Problem(`Another process holds the "${name}" lock. Try again in a moment.`);
      sleep(pause);
    }
  }
  return () => fs.rmSync(file, { force: true });
}
export function withLock(name, fn, options) {
  const release = lock(name, options);
  try { return fn(); } finally { release(); }
}

// Glob to RegExp on forward-slash paths: ** any depth, * within a segment, ? one character, {a,b} alternatives.
export function globRe(glob) {
  let out = '';
  const g = slash(glob);
  for (let i = 0; i < g.length; i += 1) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { i += 1; if (g[i + 1] === '/') { i += 1; out += '(?:.*/)?'; } else out += '.*'; } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') out += '(?:';
    else if (c === '}') out += ')';
    else if (c === ',') out += '|';
    else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, WINDOWS ? 'i' : '');
}

// Splits CamelCase, snake_case, kebab-case and digits into lower-case words.
export const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w.toLowerCase());

// Similarity 0..1 on letter pairs; good enough to find a mistyped file or symbol name.
export function similarity(a, b) {
  const pairs = (s) => { const m = new Map(); const t = s.toLowerCase(); for (let i = 0; i < t.length - 1; i += 1) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  if (a.toLowerCase() === b.toLowerCase()) return 1;
  const x = pairs(a), y = pairs(b);
  let hit = 0, total = 0;
  for (const [p, n] of x) { hit += Math.min(n, y.get(p) || 0); total += n; }
  for (const n of y.values()) total += n;
  return total ? (2 * hit) / total : 0;
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// Command-line arguments: words, --flag, --key value, --key=value. Repeated keys become a list.
export function parseArgs(argv, flags = []) {
  const out = { _: [] };
  const put = (k, v) => { out[k] = k in out ? [].concat(out[k], v) : v; };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--') || a === '--') { out._.push(a); continue; }
    const eq = a.indexOf('=');
    const key = a.slice(2, eq < 0 ? undefined : eq);
    if (eq >= 0) put(key, a.slice(eq + 1));
    else if (flags.includes(key) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) put(key, true);
    else put(key, argv[i += 1]);
  }
  return out;
}
export const list = (v) => (v === undefined || v === true ? [] : [].concat(v));

export class Problem extends Error {}
