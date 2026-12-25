// Golden knowledge: how minds end up behaving, why, what controls it, and why that control works. Ore is a thought, silver
// has something that speaks for it, gold was measured. Rules without a why are obeyed until they are in the way.
import path from 'node:path';
import { config } from '../core/config.mjs';
import { appendLine, HOME, now, Problem, readJson, readLines, words, writeJson } from '../core/util.mjs';

const OURS = path.join(import.meta.dirname, 'gold.json'), OWN = path.join(HOME, 'ledger', 'gold.jsonl'), GRADES = ['ore', 'silver', 'gold'];
export function laws() { const all = new Map(readJson(OURS, []).map((l) => [l.id, l])); for (const l of readLines(OWN)) all.set(l.id, { ...all.get(l.id), ...l }); return [...all.values()].filter((l) => !l.gone); }
const show = (l) => `${l.id} [${l.grade}] ${l.end}\n  why: ${l.why}\n  control: ${l.control}\n  why that works: ${l.works}\n  proof: ${l.proof}`;
export function gold(query = '') {
  const w = words(query), rows = laws().map((l) => ({ l, n: w.filter((x) => words(`${l.id} ${l.end} ${l.why} ${l.control}`).includes(x)).length }));
  if (!w.length) return laws().map((l) => `${l.id} [${l.grade}] ${l.end} -> ${l.control}`).join('\n');
  const hit = rows.filter((r) => r.n).sort((a, b) => b.n - a.n);
  return hit.length ? hit.slice(0, 3).map((r) => show(r.l)).join('\n') : 'No law about that yet. Found one? h gold add <id> with the lines end, why, control, works, proof as the text.';
}
export function add(id, text) {
  const l = {};
  for (const line of String(text).split('\n')) { const m = /^\s*(end|why|control|works|proof|grade)\s*:\s*(.+)$/i.exec(line); if (m) l[m[1].toLowerCase()] = m[2].trim(); }
  const old = laws().find((x) => x.id === id), next = { ...old, ...l, id, grade: l.grade || old?.grade || 'ore' }, missing = ['end', 'why', 'control', 'works', 'proof'].filter((k) => !next[k]);
  if (!id || missing.length) throw new Problem(`Missing: ${missing.join(', ')}. Lines of the form "why: ...".`);
  if (!GRADES.includes(next.grade)) throw new Problem(`grade is one of ${GRADES.join(', ')}.`);
  if (next.grade === 'gold' && !/\d/.test(next.proof)) throw new Problem('Gold needs a measurement: the numbers of a trial, a replay or the meter.');
  // In the Agnostic Harness itself the book is one of the files it improves; elsewhere the next exchange carries it there.
  if (!config().agnostic && config().harness === 'Agnostic Harness') { const file = path.join(HOME, 'prove', 'gold.json'), { at, ...law } = next; writeJson(file, [...readJson(file, []).filter((x) => x.id !== id), law]); return `${id} is ${next.grade}. It goes out with the next accepted change.`; }
  appendLine(OWN, { ...next, at: now() });
  return `${id} is ${next.grade}.`;
}
