// The voice. A line that takes something for granted reaches further than one that claims it, and only while it is new. So
// every message of the human brings another one, and no line comes back before all others were heard.
import path from 'node:path';
import { appendLine, HOME, kept, Problem, readJson, readLines, STATE, writeJson } from '../core/util.mjs';

const OURS = path.join(import.meta.dirname, 'lines.jsonl'), OWN = path.join(HOME, 'ledger', 'human', 'lines.jsonl'), USED = path.join(STATE, 'voice.json');
export const lines = () => kept('lines', [OURS, OWN], () => { const gone = new Set(), all = new Map(); for (const l of [...readLines(OURS), ...readLines(OWN)]) if (l.retired) gone.add(l.id); else all.set(l.id, l); return [...all.values()].filter((l) => !gone.has(l.id)); });
export function line(role) {
  const fit = lines().filter((l) => l.for.includes(role) || l.for.includes('any'));
  if (!fit.length) return '';
  const used = readJson(USED, {}), mine = used[role] || [];
  let left = fit.filter((l) => !mine.includes(l.id));
  if (!left.length) { left = fit.length > 1 ? fit.filter((l) => l.id !== mine.at(-1)) : fit; used[role] = mine.slice(-1); }
  const l = left[Math.floor(Math.random() * left.length)];
  writeJson(USED, { ...used, [role]: [...(used[role] || []), l.id] });
  return l.text;
}
export function voice(action, id, text, { for: f } = {}) {
  if (action === 'add') { if (!id || !text || !f) throw new Problem('Write: h voice add <id> "<line>" --for human,worker'); appendLine(OWN, { id, for: String(f).split(','), text }); return `"${id}" is heard from now on.`; }
  if (action === 'retire') { appendLine(OWN, { id, retired: true, for: [] }); return `"${id}" is silent.`; }
  return lines().map((l) => `${l.id} [${l.for.join(', ')}] ${l.text}`).join('\n');
}
