// Words, sizes and patterns.
import crypto from 'node:crypto';
import { slash } from './places.mjs';

export const sha = (v, n = 12) => crypto.createHash('sha256').update(v).digest('hex').slice(0, n);
// About how many tokens a text takes: word parts, groups of up to three digits, single symbols, line ends.
export function cost(text) { const m = String(text).match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d{1,3}|[^\sA-Za-z\d]|\n+/g); return m ? m.length : 0; }
export const plural = (n, one, many = `${one}s`) => (Number.isFinite(n) ? `${n.toLocaleString('en-US')} ${n === 1 ? one : many}` : `unknown ${many}`);
export const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}m` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1)}k` : `${Math.round(n)}`);
export const today = () => new Date().toISOString().slice(0, 10);
// A number nobody has yet: a double would hide one of the two for good.
export function newId(kind, taken = []) {
  const there = taken instanceof Set ? taken : new Set(taken); let id;
  do id = `${kind}-${Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0')}`; while (there.has(id));
  return id;
}
export const now = () => `${new Date().toISOString().slice(0, 19)}Z`;

const globs = new Map();
// Glob to RegExp on forward-slash paths: ** any depth, * within a segment, ? one character, {a,b} alternatives.
export function globRe(glob) {
  if (globs.has(glob)) return globs.get(glob);
  let out = '', open = 0;
  const g = slash(glob);
  for (let i = 0; i < g.length; i += 1) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { i += 1; if (g[i + 1] === '/') { i += 1; out += '(?:.*/)?'; } else out += '.*'; } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{' && g.includes('}', i)) { out += '(?:'; open += 1; } else if (c === '}' && open) { out += ')'; open -= 1; } else if (c === ',' && open) out += '|';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const re = new RegExp(`^${out}$`, process.platform === 'win32' ? 'i' : '');
  globs.set(glob, re);
  return re;
}
export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Splits CamelCase, snake_case, kebab-case and digits into lower-case words.
export const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w.toLowerCase());

// Similarity 0..1 on letter pairs; good enough to find a mistyped file or symbol name.
export function similarity(a, b) {
  const pairs = (s) => { const m = new Map(), t = s.toLowerCase(); for (let i = 0; i < t.length - 1; i += 1) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  if (a.toLowerCase() === b.toLowerCase()) return 1;
  const x = pairs(a), y = pairs(b);
  let hit = 0, total = 0;
  for (const [p, n] of x) { hit += Math.min(n, y.get(p) || 0); total += n; }
  for (const n of y.values()) total += n;
  return total ? (2 * hit) / total : 0;
}

// Arguments: words, --flag, --key value, --key=value. Repeated keys become a list.
export function parseArgs(argv, flags = []) {
  const out = { _: [] };
  const put = (k, v) => { out[k] = k in out ? [].concat(out[k], v) : v; };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--') || a === '--') { out._.push(a); continue; }
    const eq = a.indexOf('='), key = a.slice(2, eq < 0 ? undefined : eq);
    if (eq >= 0) put(key, a.slice(eq + 1));
    else if (flags.includes(key) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) put(key, true);
    else put(key, argv[i += 1]);
  }
  return out;
}
export const list = (v) => (v === undefined || v === true ? [] : [].concat(v));
// Cuts one line into arguments the way a shell does: spaces separate, quotes hold together, a backslash before a quote keeps
// it, unless that quote is the last one and ends the word: "C:\Some Folder\" is a folder on Windows.
export function splitLine(line) {
  const out = [];
  let cur = '', q = '', open = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) { if (c === '\\' && line[i + 1] === q && !(/^(?:\s|$)/.test(line.slice(i + 2)) && !line.includes(q, i + 2))) { cur += q; i += 1; } else if (c === q) q = ''; else cur += c; continue; }
    if ((c === '"' || c === "'") && !(c === "'" && /[\p{L}\p{N}]/u.test(cur.at(-1) || ''))) { q = c; open = true; continue; }
    if (/\s/.test(c)) { if (cur || open) out.push(cur); cur = ''; open = false; continue; }
    cur += c;
  }
  if (cur || open) out.push(cur);
  return out;
}

// A mistake of whoever called, explained in one or two sentences. Anything else that is thrown is a mistake of the harness.
export class Problem extends Error {}
