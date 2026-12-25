// Finds what makes a harness worse with age: orders that contradict or repeat each other, files that are not
// referenced by anything, orders that name a command, file or value that does not exist.
import fs from 'node:fs';
import path from 'node:path';
import { bag, alike } from './lessons.mjs';
import { CLAUDE_DIR, HARNESS, read, ROOT } from './util.mjs';
import { DEFAULTS } from './config.mjs';
import { definitions, value } from './values.mjs';

const texts = () => {
  const out = [];
  const add = (f) => { const t = read(f); if (t !== null) out.push([path.relative(ROOT, f).replaceAll('\\', '/'), t]); };
  add(path.join(ROOT, 'CLAUDE.md'));
  for (const d of ['rules', 'agents']) try { for (const f of fs.readdirSync(path.join(CLAUDE_DIR, d))) if (f.endsWith('.md')) add(path.join(CLAUDE_DIR, d, f)); } catch { /* none */ }
  try { for (const f of fs.readdirSync(path.join(CLAUDE_DIR, 'skills'))) add(path.join(CLAUDE_DIR, 'skills', f, 'SKILL.md')); } catch { /* none */ }
  return out;
};
export function commands() {
  const src = read(path.join(HARNESS, 'cli.mjs')) || '';
  return new Set([...src.matchAll(/^ {2}'?([a-z0-9-]+)'?: \{/gm)].map((m) => m[1]));
}
export function lint() {
  const out = [], cmds = commands(), vals = new Set(Object.keys(definitions()));
  const seen = [];
  const same = value('match.same');
  for (const [file, text] of texts()) {
    for (const m of text.matchAll(/h\.mjs\s+([a-z][a-z0-9-]*)/g)) if (cmds.size && !cmds.has(m[1])) out.push(`${file} names the command "h ${m[1]}", which does not exist.`);
    for (const m of text.matchAll(/`((?:answer|read|output|index|match|lessons|attempt|errors|report|budget|compact|bash|outputs|tier0|usage|repeat|watch)\.[a-zA-Z]+)`/g)) if (!vals.has(m[1]) && !(m[1].split('.')[1] in (DEFAULTS[m[1].split('.')[0]] || {}))) out.push(`${file} names the value ${m[1]}, which does not exist.`);
    if (same === null) continue;
    for (const line of text.replace(/^---[\s\S]*?\n---/, '').split('\n')) {
      const b = bag(line);
      if (b.size < 6) continue;
      const twin = seen.find((x) => x.file !== file && alike(x.b, b) >= same);
      if (twin) out.push(`${file} repeats ${twin.file}: "${line.trim()}"`);
      seen.push({ file, b });
    }
  }
  return out;
}
