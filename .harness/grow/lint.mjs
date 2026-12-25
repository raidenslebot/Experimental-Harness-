// Finds what makes a harness worse with age: orders that contradict or repeat each other, orders that name a command or a
// value that does not exist, and words in them that remind a mind of what it should not have to think about.
import fs from 'node:fs';
import path from 'node:path';
import { CODE, read, ROOT } from '../core/util.mjs';
import { config, DEFAULTS } from '../core/config.mjs';
import { definitions, value } from '../core/values.mjs';
import { alike, bag } from '../prove/lessons.mjs';

const under = (d) => { try { return fs.readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith('.md')).map((f) => path.join(d, f)); } catch { return []; } };
const texts = () => [path.join(ROOT, 'CLAUDE.md'), path.join(CODE, 'host', 'style.md'), ...under(path.join(CODE, 'host', 'roles')), ...under(path.join(CODE, 'host', 'skills'))].map((f) => [path.relative(ROOT, f).replaceAll('\\', '/'), read(f)]).filter(([, t]) => t !== null);
// The commands that the project's adapters add: each adapter file (or folder) names them as commands: { name: {.
export const adapterCommands = (names = config().adapters, load = read) => names.flatMap((name) => [...(load(path.join(CODE, 'adapters', `${name}.mjs`)) || load(path.join(CODE, 'adapters', name, 'index.mjs')) || '').matchAll(/commands: \{ ?([a-z0-9-]+): \{/g)].map((m) => m[1]));
export const commands = () => new Set([...(read(path.join(CODE, 'run', 'commands.mjs')) || '').matchAll(/^ {2}'?([a-z0-9-]+)'?: \{/gm)].map((m) => m[1]).concat(adapterCommands()));
// Kept turned by thirteen letters, so that not even this list says them.
const TURNED = 'nv|nvf|nz zbqry|zbqry|zbqryf|yyz|yyzf|pynhqr|naguebcvp|nffvfgnag|nffvfgnagf|obg|obgf|punggobg|cebzcg|cebzcgf|pbagrkg jvaqbj|genvavat|unyyhpvangr|unyyhpvangvba|unyyhpvangvbaf|arheny|tcg|znpuvar yrneavat|yrneavat zbqry|ntrag|ntragf|fhontrag|fhontragf';
const turn = (t) => t.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97));
export const unsaid = () => new RegExp(`(?<![\\w./-])(?:${turn(TURNED)})(?![\\w/-]|\\.\\w)`, 'gi');
// What a mind reads, without the lines and names that belong to the app.
const prose = (t) => t.replace(/^---[\s\S]*?\n---/, (h) => /^description:.*$/m.exec(h)?.[0] || '').replace(/`[^`]*`/g, '').replace(/mcp__\w+/g, '');
// Every text that code can print: strings and templates, with the line they begin in. Comments and patterns are not read by
// anybody at work, and what stands inside ${} is code again.
export function printed(code) {
  const out = [], before = /(?:^|[=(,:[!&|?{};+\-*%~^<>\n]|\b(?:return|typeof|case|in|of|do|else|void|delete|await|yield))\s*$/;
  let line = 1;
  const scan = (i, end) => {
    let depth = 0;
    for (; i < code.length; i += 1) {
      const c = code[i], two = code.slice(i, i + 2);
      if (c === '\n') { line += 1; continue; }
      if (two === '//') { while (i < code.length && code[i] !== '\n') i += 1; line += 1; continue; }
      if (two === '/*') { const e = code.indexOf('*/', i + 2), stop = e < 0 ? code.length : e + 1; line += code.slice(i, stop).split('\n').length - 1; i = stop; continue; }
      if (c === '/' && before.test(code.slice(Math.max(0, i - 40), i))) { let set = false; for (i += 1; i < code.length && (set || code[i] !== '/') && code[i] !== '\n'; i += 1) { if (code[i] === '\\') i += 1; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; } continue; }
      if (c === "'" || c === '"') { const at = line, from = i; let t = ''; for (i += 1; i < code.length && code[i] !== c; i += 1) { if (code[i] === '\\') { i += 1; t += code[i] === 'n' ? '\n' : code[i]; } else t += code[i]; } out.push({ text: t, line: at, by: code.slice(Math.max(0, from - 30), from) }); continue; }
      if (c === '`') {
        const at = line, from = i; let t = '';
        for (i += 1; i < code.length && code[i] !== '`'; i += 1) {
          if (code[i] === '\\') { i += 1; t += code[i] === 'n' ? '\n' : code[i]; } else if (code.slice(i, i + 2) === '${') { t += '\u2026'; i = scan(i + 2, '}'); } else { if (code[i] === '\n') line += 1; t += code[i]; }
        }
        out.push({ text: t, line: at, by: code.slice(Math.max(0, from - 30), from) }); continue;
      }
      if (c === '{') depth += 1; else if (c === '}') { if (end === '}' && !depth) return i; depth -= 1; }
    }
    return i;
  };
  scan(0, '');
  return out;
}
const sources = (d = CODE) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => { const f = path.join(d, e.name); return e.isDirectory() ? (['state', 'ledger', 'lessons', 'library', 'tests', 'bench', 'node_modules', 'force', 'panel'].includes(e.name) ? [] : sources(f)) : /\.(?:mjs|json)$/.test(e.name) ? [f] : []; });
const texted = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texted) : []);
// The app's own names for its tools and roles may be said where they name exactly that.
const NAMES = /\bAgent tool\b|\btool Agent\b|\bAgent\b(?=[,)|]|$)|\bagent_\w+|\bsubagent_type\b|get_usage/g;
export function slips(dir = CODE) {
  const out = [];
  for (const f of sources(dir)) {
    const name = path.relative(dir, f).replaceAll('\\', '/'), text = read(f);
    const said = f.endsWith('.json') ? (/^(?:project|base|shared)\.json$/.test(name) ? [] : texted(JSON.parse(text)).map((t) => ({ text: t, line: Math.max(1, text.slice(0, Math.max(0, text.indexOf(JSON.stringify(t).slice(1, 40)))).split('\n').length), by: '' }))) : printed(text);
    for (const x of said) {
      // Patterns written as text, and pieces of code, are not said to anybody.
      if (!/\S\s+\S/.test(x.text) || /(?:RegExp|raw|W|TURNED = |turn)\(?\s*$/.test(x.by) || /^\s*(?:import|const|SELECT|CREATE|INSERT|DELETE|DROP|PRAGMA)\b/.test(x.text)) continue;
      const words = [...prose(x.text).replace(NAMES, '').matchAll(unsaid())].map((m) => m[0]);
      if (words.length) out.push({ file: name, line: x.line, words: [...new Set(words)], text: x.text });
    }
  }
  return out;
}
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
  for (const x of slips()) out.push(`${x.file}:${x.line} says "${x.words.join('", "')}" to whoever reads it. Leave the word out, without a remark.`);
  return out;
}
