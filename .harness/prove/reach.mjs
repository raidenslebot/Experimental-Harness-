// Before a folder or an outside engine is used, the human is told by name if another harness reaches into it: through its
// instruction files, hook entries in its settings, or skill folders, in the folder, in its parents, and in the engine's home.
// What is ours is not named, nor what is shut out of the folder: excluded instructions, a hook that a gate ends for this
// folder, a skill that is off. Nothing is changed; the answer is remembered for each folder while the process lives.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { globRe, slash } from '../core/util.mjs';
import { isOurs } from '../grow/host.mjs';

const told = new Map();
const text = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return null; } };
const words = (command) => [...String(command || '').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const plain = (p) => slash(p).replace(/\/+$/, '').toLowerCase();
// A gate is a small script in front of a hook. It ends for this folder when a line that is no remark leaves on the folder's own
// path, on one above it, or on the harness that lies in it.
const GATE = /\.(?:cmd|bat|sh|ps1)$/i, LEAVES = /\bexit\s+(?:\/b\s+)?0\b/i, REMARK = /^\s*(?:rem\b|::|#)/i;
function shut(hook, folder) {
  const at = words([hook.command, ...(hook.args || [])].filter(Boolean).map((x) => (/\s/.test(x) && x !== hook.command ? `"${x}"` : x)).join(' ')), gate = at.find((x) => GATE.test(x)), here = plain(folder);
  if (!gate) return false;
  return (text(gate) || '').split(/\r?\n/).some((l) => {
    if (REMARK.test(l) || !LEAVES.test(l)) return false;
    if (/\.harness[\\/]+h\.mjs/i.test(l)) return fs.existsSync(path.join(folder, '.harness', 'h.mjs'));
    return [...l.matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => plain(m[1] ?? m[2])).some((p) => /^(?:[a-z]:)?\/./.test(p) && (here === p || here.startsWith(`${p}/`)));
  });
}
// What the settings of the folder and of the person shut out of it: instruction files by name or pattern, and skills.
function locks(folder, home) {
  const all = [path.join(home, 'settings.json'), ...['settings.json', 'settings.local.json'].map((f) => path.join(folder, '.claude', f))].map((f) => json(f) || {});
  const files = all.flatMap((s) => s.claudeMdExcludes || []).map((g) => globRe(plain(g))), skills = Object.assign({}, ...all.map((s) => s.skillOverrides || {}));
  return { file: (f) => files.some((re) => re.test(plain(f))), skill: (n) => skills[n] === 'off' };
}
// Of a skill only its name and what it says about itself ride along at every step, so only that can reach in.
const about = (dir) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(text(path.join(dir, 'SKILL.md')) || '')?.[1] || '';
// The name of a hook's program: the folder it lives in, or the file itself when it has none.
function nameOf(command) {
  const t = words(command).find((x) => /[\\/]/.test(x) && !/^\/\w$/.test(x));
  if (!t) return String(command || '').split(/\s+/)[0] || 'an unnamed hook';
  const dir = path.basename(path.dirname(t));
  return dir && dir !== '.' ? dir : path.basename(t);
}
// Every place that counts for one folder: the folder and its parents, each with its .claude, and the engine's home.
function places(folder) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), out = [{ dir: home, claude: home, where: 'the engine home' }];
  for (let d = path.resolve(folder); ; d = path.dirname(d)) { out.push({ dir: d, claude: path.join(d, '.claude'), where: d }); if (path.dirname(d) === d) break; }
  return out;
}
export function reaches(folder) {
  const found = [], seen = new Set(), all = places(folder), out = locks(folder, all[0].dir);
  const add = (file, name, how) => { if (!seen.has(file + how)) { seen.add(file + how); found.push({ file, name, how }); } };
  for (const { dir, claude, where } of all) {
    for (const f of ['CLAUDE.md', 'AGENTS.md']) {
      const file = path.join(dir, f), body = text(file);
      if (body !== null && !isOurs(body) && /harness/i.test(body) && !out.file(file)) add(file, path.basename(dir) || where, 'instructions');
    }
    for (const s of ['settings.json', 'settings.local.json']) {
      const file = path.join(claude, s), cfg = json(file);
      for (const groups of Object.values(cfg?.hooks || {})) for (const g of Array.isArray(groups) ? groups : []) for (const h of g.hooks || []) if (!isOurs(h) && !shut(h, folder)) add(file, nameOf(h.command), 'hook');
    }
    const ours = json(path.join(dir, '.harness', 'state', 'generated.json'))?.files || {};
    let skills = []; try { skills = fs.readdirSync(path.join(claude, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { /* no skills here */ }
    for (const e of skills) {
      const sf = path.join(claude, 'skills', e.name);
      if (!/^harness/.test(e.name) && !(`skills/${e.name}/SKILL.md` in ours) && !out.skill(e.name) && /harness/i.test(about(sf))) add(sf, e.name, 'skill');
    }
  }
  return found;
}
// The sentence the human reads, or '' when nothing reaches in. Memoised per folder: it is asked once, not on each use.
export function reachedBy(folder) {
  const key = path.resolve(folder);
  if (!told.has(key)) {
    const f = reaches(key);
    if (!f.length) told.set(key, '');
    else {
      const names = [...new Set(f.map((x) => x.name))], shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ' and others' : '');
      const ways = [...new Map(f.map((x) => [x.how === 'skill' ? `skill ${path.dirname(x.file)}` : `${x.how} ${x.file}`, x.how === 'skill' ? `skill folders in ${path.dirname(x.file)}` : `${x.how} in ${x.file}`])).values()];
      told.set(key, `Another harness reaches into ${key}, by ${shown}: ${ways.join('; ')}.`);
    }
  }
  return told.get(key);
}
// Said once per process on stderr, when an outside engine or a folder is taken into use and another harness reaches into it.
const said = new Set();
export function tell(folder) {
  const key = path.resolve(folder), w = reachedBy(key);
  if (w && !said.has(key)) { said.add(key); process.stderr.write(`${w}\n`); }
}
