// Before a folder or an outside engine is used, the human is told by name if another harness reaches into it: through its
// instruction files, hook entries in its settings, or skill folders, in the folder, in its parents, and in the engine's home.
// What is ours (isOurs) is not named. Nothing is changed; the answer is remembered for each folder while the process lives.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isOurs } from '../grow/host.mjs';

const told = new Map();
const text = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return null; } };
// The name of a hook's program: the folder it lives in, or the file itself when it has none.
function nameOf(command) {
  const t = String(command || '').split(/\s+/).map((x) => x.replace(/["']/g, '')).find((x) => /[\\/]/.test(x));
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
  const found = [], seen = new Set();
  const add = (file, name, how) => { if (!seen.has(file + how)) { seen.add(file + how); found.push({ file, name, how }); } };
  for (const { dir, claude, where } of places(folder)) {
    for (const f of ['CLAUDE.md', 'AGENTS.md']) {
      const file = path.join(dir, f), body = text(file);
      if (body !== null && !isOurs(body) && /harness/i.test(body)) add(file, path.basename(dir) || where, 'instructions');
    }
    for (const s of ['settings.json', 'settings.local.json']) {
      const file = path.join(claude, s), cfg = json(file);
      for (const groups of Object.values(cfg?.hooks || {})) for (const g of Array.isArray(groups) ? groups : []) for (const h of g.hooks || []) if (!isOurs(h)) add(file, nameOf(h.command), 'hook');
    }
    let skills = []; try { skills = fs.readdirSync(path.join(claude, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { /* no skills here */ }
    for (const e of skills) {
      const sf = path.join(claude, 'skills', e.name); let body = ''; try { body = fs.readdirSync(sf).map((x) => text(path.join(sf, x)) || '').join('\n'); } catch { /* gone */ }
      if (!/^harness/.test(e.name) && !isOurs(body)) add(sf, e.name, 'skill');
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
