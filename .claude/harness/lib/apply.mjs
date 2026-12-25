// Writes tier 1's values where Claude Code itself reads them: compaction, output size, agent limits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_DIR, read, readJson, write, writeJson } from './util.mjs';
import { value } from './values.mjs';

export const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const LINE = /^autoCompactWindow:.*\r?\n/m;
// Agent files are shared between projects, but the size at which an agent is compacted is each project's own.
export const neutral = (file, text) => (/^agents\/[^/]+\.md$/.test(file) ? text.replace(LINE, '') : text);

export function applyAgents() {
  const dir = path.join(CLAUDE_DIR, 'agents'), done = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.md')) : []) {
    const size = value(`compact.${path.basename(f, '.md')}`), file = path.join(dir, f), old = read(file);
    if (size === null) continue;
    const text = old.replace(LINE, '').replace(/^---\r?\n/, (x) => `${x}autoCompactWindow: ${size}\n`);
    if (text !== old) write(file, text);
    done.push(`${f} compacts at ${size}`);
  }
  return done;
}
export function apply() {
  const s = readJson(SETTINGS, {}), done = [], main = value('compact.main'), chars = value('bash.chars');
  if (main !== null) {
    s.autoCompactWindow = main;
    // An entry per model in the user's own settings would win over the plain key, so the same models get one here.
    const user = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), {});
    for (const m of Object.keys(user.modelSettings || {})) if (user.modelSettings[m]?.autoCompactWindow) s.modelSettings = { ...s.modelSettings, [m]: { ...s.modelSettings?.[m], autoCompactWindow: main } };
    done.push(`main conversation compacts at ${main}`);
  }
  if (chars !== null) { s.bashOutputMaxChars = chars; done.push(`command output up to ${chars} characters`); }
  if (done.length) writeJson(SETTINGS, s);
  done.push(...applyAgents());
  return done.length ? `Written to settings and agents: ${done.join(', ')}. Agents started from now on use them; the main conversation does from its next start.` : 'None of the values that Claude Code reads is decided yet.';
}
