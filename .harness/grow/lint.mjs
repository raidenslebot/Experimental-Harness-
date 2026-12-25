// Finds what makes a harness worse with age: orders that contradict or repeat each other, orders that name a command or a
// value that does not exist, and words in them that remind a mind of what it should not have to think about.
import fs from 'node:fs';
import path from 'node:path';
import { CODE, read, ROOT } from '../core/util.mjs';
import { DEFAULTS } from '../core/config.mjs';
import { definitions, value } from '../core/values.mjs';
import { alike, bag } from '../prove/lessons.mjs';

const under = (d) => { try { return fs.readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith('.md')).map((f) => path.join(d, f)); } catch { return []; } };
const texts = () => [path.join(ROOT, 'CLAUDE.md'), path.join(CODE, 'host', 'style.md'), ...under(path.join(CODE, 'host', 'roles')), ...under(path.join(CODE, 'host', 'skills'))].map((f) => [path.relative(ROOT, f).replaceAll('\\', '/'), read(f)]).filter(([, t]) => t !== null);
export const commands = () => new Set([...(read(path.join(CODE, 'run', 'commands.mjs')) || '').matchAll(/^ {2}'?([a-z0-9-]+)'?: \{/gm)].map((m) => m[1]));
// Kept turned by thirteen letters, so that not even this list says them.
const TURNED = 'nv|nvf|nz zbqry|zbqry|zbqryf|yyz|yyzf|pynhqr|naguebcvp|nffvfgnag|nffvfgnagf|obg|obgf|punggobg|cebzcg|cebzcgf|gbxra|gbxraf|pbagrkg jvaqbj|genvavat|unyyhpvangr|unyyhpvangvba|unyyhpvangvbaf|arheny|tcg|znpuvar yrneavat|yrneavat zbqry|ntrag|ntragf|fhontrag|fhontragf';
const turn = (t) => t.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97));
export const unsaid = () => new RegExp(`(?<![\\w./-])(?:${turn(TURNED)})(?![\\w/-]|\\.\\w)`, 'gi');
// What a mind reads, without the lines and names that belong to the app.
const prose = (t) => t.replace(/^---[\s\S]*?\n---/, (h) => /^description:.*$/m.exec(h)?.[0] || '').replace(/`[^`]*`/g, '').replace(/mcp__\w+/g, '');
export function lint() {
  const out = [], cmds = commands(), vals = new Set(Object.keys(definitions())), groups = [...new Set([...vals].map((v) => v.split('.')[0]))].join('|'), seen = [], same = value('match.same');
  for (const [file, text] of texts()) {
    for (const m of text.matchAll(/(?:h\.mjs|`h)\s+([a-z][a-z0-9-]*)/g)) if (cmds.size && !cmds.has(m[1])) out.push(`${file} names the command "h ${m[1]}", which does not exist.`);
    for (const m of text.matchAll(new RegExp(`\`((?:${groups})\\.[a-zA-Z]+)\``, 'g'))) if (!vals.has(m[1]) && !(m[1].split('.')[1] in (DEFAULTS[m[1].split('.')[0]] || {}))) out.push(`${file} names the value ${m[1]}, which does not exist.`);
    if (file !== 'CLAUDE.md') for (const m of new Set([...prose(text).matchAll(unsaid())].map((x) => x[0].toLowerCase()))) out.push(`${file} says "${m}". Leave the word out, without a remark.`);
    if (same === null) continue;
    for (const line of text.replace(/^---[\s\S]*?\n---/, '').split('\n')) {
      const b = bag(line);
      if (b.size < 6) continue;
      const twin = seen.find((x) => x.file !== file && alike(x.b, b) >= same);
      if (twin) out.push(`${file} repeats ${twin.file}: "${line.trim()}"`);
      seen.push({ file, b });
    }
  }
  for (const l of (read(path.join(CODE, 'human', 'lines.jsonl')) || '').split('\n')) for (const m of l.matchAll(unsaid())) out.push(`human/lines.jsonl says "${m[0]}".`);
  return out;
}
