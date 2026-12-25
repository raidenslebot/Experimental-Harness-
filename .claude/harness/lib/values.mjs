// Every number that shapes how the harness behaves. The code holds none of them: it only knows what each one means.
// Tier 1 decides them from evidence, writes down why, and decides again when the evidence changes.
import path from 'node:path';
import { appendLine, HARNESS, LEDGER, now, Problem, readJson, readLines, withLock } from './util.mjs';

const FILE = path.join(LEDGER, 'values.jsonl');
export const definitions = () => readJson(path.join(HARNESS, 'values.def.json'), {});
let memo = null;
export function current() {
  if (!memo) { memo = new Map(); for (const e of readLines(FILE)) { const old = memo.get(e.name); memo.set(e.name, { ...e, before: old ? [...(old.before || []), { value: old.value, at: old.at, why: old.why }] : [] }); } }
  return memo;
}
export const forget = () => { memo = null; };

// null while Tier 1 has not decided. Hooks stay quiet about anything that is undecided.
export const value = (name) => current().get(name)?.value ?? null;
// The caller's own choice wins, then Tier 1's decision. Nothing is assumed.
export function need(name, given) {
  if (given !== undefined && given !== null && given !== true && given !== '') { const n = Number(given); if (!Number.isFinite(n) || n < 0) throw new Problem(`"${given}" is not a number.`); return n; }
  const v = value(name);
  if (v === null) throw new Problem(`${name} is undecided: ${definitions()[name]?.what || ''} Tier 1 decides it: node .claude/h.mjs values`);
  return v;
}
export const undecided = () => Object.keys(definitions()).filter((n) => value(n) === null);

export function decide(name, raw, why, by = 'tier 1', extra = {}) {
  const def = definitions()[name];
  if (!def) throw new Problem(`There is no value "${name}". Known: ${Object.keys(definitions()).join(', ')}`);
  const v = Number(raw);
  if (raw === '' || raw === true || !Number.isFinite(v) || v < 0) throw new Problem(`${name} needs a number of 0 or more, not "${raw}".`);
  if (!why) throw new Problem(`Say why ${name} should be ${raw}: what you measured or know, and what would change your mind.`);
  withLock('values', () => appendLine(FILE, { at: now(), name, value: v, why, by, ...extra }));
  forget();
  return `${name} = ${v}`;
}
// Lines of "name = number | why".
export function decideMany(text, by) {
  const out = [], bad = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([\w.]+)\s*=\s*([\d_.,]+)\s*\|\s*(.+)$/.exec(line);
    if (!m) { bad.push(`Not understood: ${line.trim()} (write: name = number | why)`); continue; }
    try { out.push(decide(m[1], m[2].replace(/[_,]/g, ''), m[3].trim(), by)); } catch (e) { bad.push(e.message); }
  }
  return { out, bad };
}
export function listing(evidence = {}) {
  const rows = [];
  for (const [name, d] of Object.entries(definitions())) {
    const c = current().get(name);
    rows.push(c ? `${name} = ${c.value}  (${c.at.slice(0, 10)}, ${c.by}: ${c.why}${c.before.length ? `; before that ${c.before.map((b) => b.value).join(', ')}` : ''})` : `${name} UNDECIDED. ${d.what} ${d.judge}${d.limits ? ` ${d.limits}` : ''}`);
    if (evidence[name]) rows.push(`  evidence: ${evidence[name]}`);
  }
  return rows.join('\n');
}
