// The clock of the computer is wrong for a while and is put right in the middle of the work.
import { make, clean, hook, rows, say, MSG, asked, step } from './kit.mjs'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const shift = pathToFileURL(path.join(import.meta.dirname, 'shift.mjs')).href, H = 36e5;
for (const [name, off] of Object.entries({ 'a year ahead': 365 * 24 * H, '8 hours ahead': 8 * H, '8 hours behind': -8 * H, 'ten years behind': -3650 * 24 * H })) {
  const p = make({ 'a.txt': 'a\n' }); p.h(['repair']); const at = (o) => ({ env: { NODE_OPTIONS: `--import ${shift}`, CLOCK_OFF: String(o) } }), stamp = (o) => new Date(Date.now() + o).toISOString();
  const says = (t, o) => p.lines(p.transcript, [{ ...asked(t, stamp(o)), uuid: `u-${t}` }]), limits = (o, used, resets) => p.put('.harness/state/limits.json', JSON.stringify({ at: Date.now() + o, limits: [{ kind: 'five_hour', percentUsed: used, resetsAt: resets }] }));
  // While the clock is off, the harness knows by how much: a server told it.
  p.put('.harness/state/clock.json', JSON.stringify({ at: stamp(off), host: 'x', offMs: -off })); const resets = Date.now() + 3 * H; limits(off, 40, resets);
  await hook(p, 'SessionStart', { source: 'startup' }, at(off)); for (const t of ['one', 'two']) { says(t, off); await hook(p, 'UserPromptSubmit', { prompt: t }, at(off)); await hook(p, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') } }, at(off)); await hook(p, 'Stop', { last_assistant_message: 'Done.' }, at(off)); }
  const env = { ...process.env, ...p.env }, { spawnSync } = await import('node:child_process'), h = (o, ...a) => { const r = spawnSync(process.execPath, ['.harness/h.mjs', ...a], { cwd: p.dir, env: { ...env, ...at(o).env }, encoding: 'utf8' }); return r.stdout + r.stderr; };
  const first = h(off, 'usage').split('\n')[0];
  // Now somebody puts the clock right. The next look at a server comes later. The app writes new limits.
  await new Promise((r) => setTimeout(r, 1600)); limits(0, 55, resets); await hook(p, 'SessionStart', { source: 'resume' }, at(0)); says('three', 0); const told = await hook(p, 'UserPromptSubmit', { prompt: 'three' }, at(0)); console.log('told:', /5-hour limit[^"]*?(?=\\n|")/.exec(told.out)?.[0]); await hook(p, 'Stop', { last_assistant_message: 'Done.' }, at(0)); const stale = h(0, 'usage').split('\n')[0];
  p.put('.harness/state/clock.json', JSON.stringify({ at: stamp(0), host: 'x', offMs: 0 })); limits(1000, 60, resets); const after = h(0, 'usage').split('\n')[0];
  for (const t of ['four']) { says(t, 0); await hook(p, 'UserPromptSubmit', { prompt: t }, at(0)); await hook(p, 'Stop', { last_assistant_message: 'Done.' }, at(0)); }
  const got = rows(p, MSG).map((m) => m.text), work = await hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm a.txt' } }, at(0));
  console.log(`== ${name}`); say('every message once and in order', got.join() === 'one,two,three,four', got.join()); say('work still waits for the review', /not reviewed yet/.test(work.out), work.out.slice(0, 120));
  say('usage while the clock is off', /40% used/.test(first) && /in (?:2 h 59|3 h 0)/.test(first), first); say('usage right after it is put right', /55% used/.test(stale) && /in (?:2 h 59|3 h 0)/.test(stale), stale); say('usage after the next look at a server', /60% used/.test(after) && /in (?:2 h 59|3 h 0)/.test(after), after);
  const { anyOpen } = await import(`${pathToFileURL(p.at('.harness/run/open.mjs')).href}`); say('nobody counts as open from before', !anyOpen(), p.read('.harness/state/open.json').replace(/\s+/g, ' '));
  console.log(p.read('.harness/state/usage.jsonl').trim().split('\n').map((l) => { const x = JSON.parse(l); return `${new Date(x.at).toISOString()} ${x.limits.five_hour.used}%`; }).join(' | ')); console.log(p.errors().slice(0, 300));
}
await clean();
