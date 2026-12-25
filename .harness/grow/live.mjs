// The version that answers right now is always one that passed the gate, kept apart from the files somebody is working on.
import fs from 'node:fs';
import path from 'node:path';
import { accepted, exportHarness } from '../core/git.mjs';
import { now, read, write } from '../core/util.mjs';

// Where the files themselves run instead of a published version, this mark tells the process that stays that they changed.
export const renewed = (home) => write(path.join(home, 'state', 'live', 'renewed'), `${now()} ${Math.random()}\n`);

export function publish(root, commit = accepted(root)) {
  if (!commit) return '';
  const live = path.join(root, '.harness', 'state', 'live'), name = commit.slice(0, 12), dir = path.join(live, name), temp = `${dir}.new`;
  if (!fs.existsSync(path.join(dir, 'run', 'brain.mjs'))) {
    fs.rmSync(temp, { recursive: true, force: true });
    const from = exportHarness(root, commit, temp);
    if (!fs.existsSync(path.join(from, 'run', 'brain.mjs'))) { fs.rmSync(temp, { recursive: true, force: true }); return ''; }
    fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(from, dir); fs.rmSync(temp, { recursive: true, force: true });
  }
  const before = (read(path.join(live, 'current')) || '').trim();
  write(path.join(live, 'current'), `${name}\n`);
  // The one before stays, in case the new one can't start; older ones go.
  for (const d of fs.readdirSync(live)) if (![name, before, 'current', 'renewed'].includes(d)) try { fs.rmSync(path.join(live, d), { recursive: true, force: true }); } catch { /* still in use */ }
  return name;
}
