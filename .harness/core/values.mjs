// Every number and choice that shapes how the harness behaves. The code holds none of them: it only knows what each one
// means. Tier 1 decides them from evidence, writes down why, and decides again when the evidence changes.
import path from 'node:path';
import { appendLine, CODE, kept, keptJson, LEDGER, now, Problem, readLines, withLock } from './util.mjs';

const FILE = path.join(LEDGER, 'values.jsonl');
export const definitions = () => keptJson(path.join(CODE, 'core', 'values.def.json'), {});
export const current = () => kept('values', FILE, () => {
  const all = new Map();
  for (const e of readLines(FILE)) { const old = all.get(e.name); all.set(e.name, { ...e, before: old ? [...old.before, { value: old.value, at: old.at, why: old.why }] : [] }); }
  return all;
});

// null while tier 1 has not decided. The parts that need it stay quiet until then. A few values start from a baseline that
// the human ordered, or from where recordings of real work say it is best to begin; tier 1 moves away from it as soon as the
// evidence says so.
export const value = (name) => { const c = current().get(name), d = definitions()[name]; return c?.value ?? d?.baseline ?? d?.begin?.value ?? null; };
// What "name" means and how to judge it, said where it is missing.
const lacking = (name) => new Problem(`${name} is undecided: ${definitions()[name]?.what || ''} Tier 1 decides it: h values`);
// The caller's own choice wins, then tier 1's decision. Nothing is assumed.
export function need(name, given) {
  if (given !== undefined && given !== null && given !== true && given !== '') return parse(name, given);
  const v = value(name);
  if (v === null) throw lacking(name);
  return v;
}
export const undecided = () => Object.keys(definitions()).filter((n) => value(n) === null);

function parse(name, raw) {
  const def = definitions()[name] || {}, text = String(raw).trim();
  if (def.kind === 'list') return text === 'none' ? [] : text.split(/\s*,\s*/).filter(Boolean);
  if (def.kind === 'word') {
    if (!text || raw === true) throw new Problem(`${name} needs a word${def.options ? `: ${def.options.join(', ')}` : ''}.`);
    if (def.options && !def.options.includes(text)) throw new Problem(`${name} is one of ${def.options.join(', ')}, not "${text}".`);
    return text;
  }
  const n = Number(text.replace(/[_,](?=\d{3}\b)/g, '').replace(/^(\d+(?:\.\d+)?)k$/i, (_, x) => x * 1000));
  if (!text || raw === true || !Number.isFinite(n) || n < 0) throw new Problem(`${name} needs a number of 0 or more, not "${raw}".`);
  return n;
}
export const shown = (v) => (Array.isArray(v) ? v.join(', ') || 'none' : String(v));
export function decide(name, raw, why, by = 'tier 1', extra = {}) {
  if (!definitions()[name]) throw new Problem(`There is no value "${name}". Known: ${Object.keys(definitions()).join(', ')}`);
  const v = parse(name, raw);
  if (!why) throw new Problem(`Say why ${name} should be ${raw}: what you measured or know, and what would change your mind.`);
  withLock('values', () => appendLine(FILE, { at: now(), name, value: v, why, by, ...extra }));
  return `${name} = ${shown(v)}`;
}
// A new project starts with what the Agnostic Harness decided, so that everything works from the first minute, and follows it
// until its own tier 1 decides otherwise. from: the decisions there. file: the record they go into.
export const HERITAGE = 'the Agnostic Harness';
export function inherit(from, file = FILE) {
  const latest = (rows) => new Map(rows.map((e) => [e.name, e])), mine = latest(readLines(file)), out = [];
  for (const e of latest(from).values()) {
    const m = mine.get(e.name);
    if (!definitions()[e.name] || (m && (m.by !== HERITAGE || JSON.stringify(m.value) === JSON.stringify(e.value)))) continue;
    appendLine(file, { at: now(), name: e.name, value: e.value, why: e.why, by: HERITAGE }); out.push(e.name);
  }
  return out;
}
export const inherited = () => [...current().values()].filter((e) => e.by === HERITAGE).map((e) => e.name);
// Lines of "name = value | why".
export function decideMany(text, by) {
  const out = [], bad = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([\w.]+)\s*=\s*([^|]+?)\s*\|\s*(.+)$/.exec(line);
    if (!m) { bad.push(`Not understood: ${line.trim()} (write: name = value | why)`); continue; }
    try { out.push(decide(m[1], m[2], m[3].trim(), by)); } catch (e) { if (!(e instanceof Problem)) throw e; bad.push(e.message); }
  }
  return { out, bad };
}
export function listing(evidence = {}, only = '') {
  const rows = [];
  for (const [name, d] of Object.entries(definitions())) {
    if (only && !name.startsWith(only)) continue;
    const c = current().get(name), pick = d.options ? ` One of: ${d.options.join(', ')}.` : d.kind === 'list' ? ' A list with commas, or none.' : '';
    const base = d.baseline !== undefined ? `${name} = ${d.baseline}  (baseline, from ${d.from || 'the human\'s order'}). ${d.what} ${d.judge}` : d.begin ? `${name} = ${shown(d.begin.value)}  (where it begins: ${d.begin.why}). ${d.what} ${d.judge}${d.limits ? ` ${d.limits}` : ''}` : '';
    rows.push(c ? `${name} = ${shown(c.value)}  (${c.at.slice(0, 10)}, ${c.by}: ${c.why}${c.before.length ? `; before that ${c.before.map((b) => shown(b.value)).join(' | ')}` : ''})` : base || `${name} UNDECIDED. ${d.what} ${d.judge}${pick}${d.limits ? ` ${d.limits}` : ''}`);
    if (evidence[name]) rows.push(`  evidence: ${evidence[name]}`);
  }
  return rows.join('\n');
}
