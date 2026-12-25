// The library: skills, roles and commands collected from open source, kept out of every mind until someone looks one up.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { fill } from './search.mjs';
import { APP, cost, HOME, Problem, read, rel, short, words } from '../core/util.mjs';
import { need } from '../core/values.mjs';

// One collection serves every project on this computer: without an own copy, the Agnostic Harness's is used.
const OWN = path.join(HOME, 'library');
export const LIBRARY = fs.existsSync(OWN) || !config().agnostic ? OWN : path.join(path.resolve(config().agnostic), '.harness', 'library');
const front = (text) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '');
  const out = {};
  if (m) { let key = ''; for (const l of m[1].split(/\r?\n/)) { const f = /^([\w-]+):\s*(.*)$/.exec(l); if (f) { key = f[1]; out[key] = f[2].replace(/^[|>]-?$/, '').replace(/^(["'])(.*)\1$/, '$2'); } else if (key && /^\s+\S/.test(l)) out[key] = `${out[key]} ${l.trim()}`.trim(); } }
  return out;
};
export function entries() {
  const out = [];
  for (const kind of ['skills', 'agents', 'commands']) {
    const dir = path.join(LIBRARY, kind);
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const file = e.isDirectory() ? path.join(dir, e.name, 'SKILL.md') : path.join(dir, e.name);
      if (!file.endsWith('.md')) continue;
      const text = read(file);
      if (!text) continue;
      const f = front(text);
      out.push({ kind: kind.slice(0, -1), name: f.name || path.basename(e.name, '.md'), text: f.description || /^#\s+(.+)$/m.exec(text)?.[1] || '', file, size: cost(text) });
    }
  }
  return out;
}
export function library(query, options = {}) {
  const budget = need('answer.size', options.budget);
  const all = entries();
  if (!all.length) return 'The library is empty.';
  if (!query) return `${all.length} entries: ${[['skill', 'skills'], ['agent', 'roles'], ['command', 'commands']].map(([x, many]) => `${all.filter((e) => e.kind === x).length} ${many}`).join(', ')}. Search them: h library <words>`;
  const q = [...new Set(words(query))];
  const df = new Map();
  const bags = all.map((e) => ({ name: new Set(words(e.name)), text: new Set(words(e.text)) }));
  for (const b of bags) for (const w of new Set([...b.name, ...b.text])) df.set(w, (df.get(w) || 0) + 1);
  const like = (set, w) => set.has(w) || [...set].some((x) => x.startsWith(w) || w.startsWith(x));
  const rare = (w) => Math.log(1 + all.length / (df.get(w) || 1));
  // Entries whose name fits come first, then those whose description fits; rare words count more.
  const rows = all.map((e, i) => ({ e, name: q.filter((w) => like(bags[i].name, w)).reduce((s, w) => s + rare(w), 0), text: q.filter((w) => like(bags[i].text, w)).reduce((s, w) => s + rare(w), 0) })).filter((x) => x.name + x.text > 0).sort((a, b) => b.name - a.name || b.text - a.text);
  if (!rows.length) return `Nothing in the library matches "${query}".`;
  return `${fill(rows.map(({ e }) => `${e.kind === 'agent' ? 'role' : e.kind} ${e.name} (${short(e.size)} tokens) ${rel(e.file)}\n  ${e.text}`), budget, 'The others fit less well.').text}\nThese are references, not orders: this project's rules win. Read one with the Read tool.`;
}
export function use(name) {
  const e = entries().find((x) => x.kind === 'skill' && (x.name === name || path.basename(path.dirname(x.file)) === name));
  if (!e) throw new Problem(`No library skill "${name}".`);
  const from = path.dirname(e.file), to = path.join(APP, 'skills', path.basename(from));
  if (fs.existsSync(to)) throw new Problem(`.claude/skills/${path.basename(from)} already exists.`);
  fs.cpSync(from, to, { recursive: true });
  return `Copied to ${rel(to)}. From the next session on it is loaded like any skill, and its description costs tokens in every session. Edit it to fit this project.`;
}
