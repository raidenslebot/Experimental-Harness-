// The one door into the harness: node .harness/h.mjs help
// It opens the version that passed the gate last. Files that are still being worked on run only on request
// (HARNESS_LIVE=work) and wherever no version has passed yet.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const home = process.env.HARNESS_HOME ||= import.meta.dirname, LIVE = path.join(home, 'state', 'live'), starts = (dir) => fs.existsSync(path.join(dir, 'run', 'main.mjs'));
const load = (dir, file) => import(pathToFileURL(path.join(dir, 'run', file)).href);
function live() {
  if (process.env.HARNESS_LIVE === 'work') return home;
  try {
    const id = fs.readFileSync(path.join(LIVE, 'current'), 'utf8').trim(), dir = path.join(LIVE, id);
    return /^[0-9a-z]+$/.test(id) && starts(dir) ? dir : home;
  } catch { return home; }
}
// An event is answered by the newest version that still loads: a damaged one must not leave the work unguarded or stuck.
async function answers() {
  const now = live(), old = []; let error = null;
  if (now !== home) try { old.push(...fs.readdirSync(LIVE).map((d) => path.join(LIVE, d)).filter((d) => d !== now && starts(d)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs), home); } catch { old.push(home); }
  for (const dir of [now, ...old]) try {
    const { main } = await load(dir, 'main.mjs'); await load(dir, 'events.mjs');
    if (error) try { fs.appendFileSync(path.join(home, 'state', 'errors.log'), `${new Date().toISOString().slice(0, 19)}Z door: ${path.basename(now)} does not load, so ${path.basename(dir)} answers: ${String(error?.message || error).split('\n')[0]}\n`); } catch { /* nowhere to log */ }
    return main;
  } catch (e) { error ||= e; }
  throw error;
}
if (process.argv[2] !== 'hook') process.exitCode = await (await load(live(), 'main.mjs')).main(process.argv.slice(2));
else {
  const input = fs.readFileSync(0, 'utf8'); let done = false;
  // Switched off, no event is looked at any more, also where the harness itself is broken and the app still asks.
  if (fs.existsSync(path.join(process.env.HARNESS_STATE || path.join(home, 'state'), 'silent.json'))) process.exit(0);
  // The app takes an end without a word for a yes. Here it is a failure, whoever ended the process.
  process.on('exit', (code) => { if (!done && !code) process.exitCode = 1; });
  try { process.exitCode = await (await answers())(process.argv.slice(2), input); done = true; } catch (e) {
    done = true;
    // Nobody could look at this event (run/blind.mjs). If not even that can be said, only a step that could change something
    // is stopped. Everything else has to go on, above all the human's own words and their stop.
    try { const { blind } = await load(home, 'blind.mjs'); process.stdout.write(JSON.stringify(blind(JSON.parse(input.replace(/^\uFEFF/, '')), e))); } catch {
      if (/"hook_event_name"\s*:\s*"PreToolUse"/.test(input) && !/"tool_name"\s*:\s*"(?:Read|Grep|Glob|ToolSearch|AskUserQuestion|SubagentHandback)"/.test(input)) { process.stderr.write(`The harness failed, so this does not run: ${e?.message || e}. Only the human switches it off, by writing "harness off" in the chat.`); process.exitCode = 2; }
    }
  }
}
