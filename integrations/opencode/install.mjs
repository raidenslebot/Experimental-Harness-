// Connects OpenCode to the Agnostic Harness: node integrations/opencode/install.mjs [--key-file <file>] [--folder <projects folder>]
// agents/, commands/ and harness/ are linked, so a change here is live after `opencode reload`. What was there before is kept beside it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HERE = import.meta.dirname, args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? '' : args[i + 1] || ''; };
const target = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode');
const keep = (file) => { const old = `${file}.before-harness`; if (!fs.existsSync(old)) fs.renameSync(file, old); else fs.rmSync(file, { recursive: true }); };

function put(file, text) {
  if (fs.existsSync(file)) { if (fs.readFileSync(file, 'utf8') === text) return `same     ${file}`; keep(file); }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text);
  return `written  ${file}`;
}
function link(name, from = path.join(HERE, name)) {
  const to = path.join(target, name), there = fs.lstatSync(to, { throwIfNoEntry: false });
  if (there?.isSymbolicLink()) { if (path.resolve(fs.readlinkSync(to)) === from) return `same     ${to}`; fs.unlinkSync(to); } else if (there) keep(to);
  fs.mkdirSync(target, { recursive: true }); fs.symlinkSync(from, to, 'junction');
  return `linked   ${to}`;
}

const keyFile = option('key-file'), folder = option('folder');
if (keyFile && !fs.existsSync(keyFile)) throw new Error(`No file ${keyFile}`);
const key = keyFile ? `{file:${path.resolve(keyFile).replaceAll('\\', '/')}}` : '{env:DEEPSEEK_API_KEY}';
const config = fs.readFileSync(path.join(HERE, 'opencode.jsonc'), 'utf8').replace('@DEEPSEEK_KEY@', key).replaceAll('@HERE@', HERE.replaceAll('\\', '/'));
const out = [put(path.join(target, 'opencode.jsonc'), config), put(path.join(target, 'AGENTS.md'), fs.readFileSync(path.join(HERE, 'AGENTS.md'), 'utf8')), link('agents'), link('commands'), link('harness', HERE)];
// Below the folder of the projects only the harness's own skills are offered, not the person's whole collection.
// Skills that bring hooks belong to another application.
if (folder) {
  const own = new Set(['opencode', 'browser']);
  for (const p of fs.readdirSync(folder)) {
    const skills = path.join(folder, p, '.claude', 'skills');
    if (!fs.existsSync(path.join(folder, p, '.harness', 'project.json')) || !fs.existsSync(skills)) continue;
    for (const s of fs.readdirSync(skills)) if (!s.startsWith('harness-') && fs.existsSync(path.join(skills, s, 'SKILL.md')) && !fs.existsSync(path.join(skills, s, 'hooks'))) own.add(s);
  }
  const rules = [{ action: 'skill', resource: '*', effect: 'deny' }, ...[...own].map((resource) => ({ action: 'skill', resource, effect: 'allow' }))];
  out.push(put(path.join(path.resolve(folder), '.opencode', 'opencode.jsonc'), `${JSON.stringify({ $schema: 'https://opencode.ai/config.json', permissions: rules }, null, 2)}\n`));
}
console.log(out.join('\n'));
