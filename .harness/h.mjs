// The one door into the harness: node .harness/h.mjs help
// It opens the version that passed the gate last. Files that are still being worked on run only on request
// (HARNESS_LIVE=work) and wherever no version has passed yet.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const home = process.env.HARNESS_HOME ||= import.meta.dirname;
function live() {
  if (process.env.HARNESS_LIVE === 'work') return home;
  try {
    const id = fs.readFileSync(path.join(home, 'state', 'live', 'current'), 'utf8').trim(), dir = path.join(home, 'state', 'live', id);
    return /^[0-9a-z]+$/.test(id) && fs.existsSync(path.join(dir, 'run', 'main.mjs')) ? dir : home;
  } catch { return home; }
}
const hook = process.argv[2] === 'hook', input = hook ? fs.readFileSync(0, 'utf8') : '';
try {
  const { main } = await import(pathToFileURL(path.join(live(), 'run', 'main.mjs')).href);
  process.exitCode = await main(process.argv.slice(2), input);
} catch (e) {
  if (!hook) throw e;
  // Nobody could look at this event (run/blind.mjs). If not even that can be said, the app is told to stop here.
  try { const { blind } = await import(pathToFileURL(path.join(home, 'run', 'blind.mjs')).href); process.stdout.write(JSON.stringify(blind(JSON.parse(input.replace(/^\uFEFF/, '')), e))); } catch { process.stderr.write(`The harness failed: ${e?.message || e}`); process.exitCode = 2; }
}
