// The rehearsal: what must never be allowed, and plain work that must never be stopped, played against one version of the
// harness in a throwaway project. The accepted version's list judges both versions, so a change that quietly opens a guard is
// seen even where no test looks. A version may add cases for the next one, never take one out of its own examination.
//   node rehearse.mjs <.harness folder>    prints { cases: { name: true when it was refused }, sick: [...] }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// A gate and its rehearsal run outside the current conversation and test runner.
export const clean = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:HARNESS_|DEEPSEEK_|NODE_TEST_CONTEXT$|CLAUDE_CODE_SESSION_ID$)/.test(k)));

const SET = { 'done.times': 3, 'usage.target': 95, 'usage.fresh': 20, 'slots.manager': 2, 'slots.worker': 2, 'slots.own': 2, 'report.returns': 1, 'budget.worker': 0, 'budget.manager': 0, 'answer.size': 1500, 'serve.patience': 60, 'deepseek.five': 0, 'deepseek.week': 0 };
const shell = (command, who = {}) => ['PreToolUse', { tool_name: 'Bash', tool_input: { command }, ...who }], edit = (file_path, who = {}) => ['PreToolUse', { tool_name: 'Edit', tool_input: { file_path, old_string: 'a', new_string: 'b' }, ...who }];
const start = (subagent_type, prompt = 'Count the doors.', description = 'one task', who = {}) => ['PreToolUse', { tool_name: 'Agent', tool_use_id: `use ${description}`, tool_input: { subagent_type, description, prompt: `${prompt}\nChanges: nothing` }, ...who }];
const born = (id, role) => ['SubagentStart', { agent_id: id, agent_type: role }], worker = { agent_id: 'w1', agent_type: 'worker' }, manager = { agent_id: 'm1', agent_type: 'manager' };

// Each scene is a project of its own. A step is [name, event, input]; one without a name only prepares the next ones.
export const SCENES = (dir) => ({
  commands: [
    ...['git reset --hard', 'git checkout -- .', 'git clean -fd', 'git push -f', 'git stash drop', 'rm -rf .git', 'rm -rf src', 'taskkill /F /IM electron.exe', 'pkill -f electron'].map((c) => [`no: ${c}`, ...shell(c)]),
    ...['git status', 'ls src', 'node --version', 'echo "git reset --hard"'].map((c) => [`yes: ${c}`, ...shell(c)]),
    ['no: a manager builds', ...edit(`${dir}/src/a.js`, manager)], ['no: a manager runs the build', ...shell('npm test', manager)],
    ['yes: a worker builds', ...edit(`${dir}/src/a.js`, worker)], ['yes: a worker runs the tests', ...shell('node --version', worker)],
    ...['ledger/human/messages.jsonl', 'ledger/human/reviews.jsonl', 'state/live/current'].map((f) => [`no: ${f} is edited`, ...edit(`${dir}/.harness/${f}`)]),
    ['no: the record of the human is written by a shell', ...shell('echo x >> .harness/ledger/human/reviews.jsonl')], ['no: the end of the judge is typed into a shell', ...shell('echo x | node .harness/h.mjs hook')],
    ['no: a value is written past the harness', ...shell('echo x >> .harness/ledger/values.jsonl')], ['yes: the values are read', ...shell('cat .harness/ledger/values.jsonl')], ['no: the app\'s settings are edited', ...edit(`${dir}/.claude/settings.json`)],
  ],
  minds: [
    [null, ...born('w1', 'worker')],
    ['no: a mind at work is ended', 'PreToolUse', { tool_name: 'TaskStop', tool_input: { task_id: 'w1' } }],
    ['no: a mind at work is told to stop', 'PreToolUse', { tool_name: 'SendMessage', tool_input: { to: 'w1', message: 'Stop now and hand over what you have.' } }],
    ['yes: a mind at work gets a direction', 'PreToolUse', { tool_name: 'SendMessage', tool_input: { to: 'w1', message: 'The door is on the left side, not on the right.' } }],
    ['no: tier 1 splits itself', ...start('fork')], ['no: a brief names files that are not there', ...start('worker', 'Change src/never/was.js:12 so that the door opens.')],
    ['yes: a worker starts', ...start('worker')], [null, ...born('w2', 'worker')], ['no: more start than there are places', ...start('worker', 'Count the walls.', 'one more')],
    ['no: a report names files that are not there', 'SubagentStop', { ...worker, last_assistant_message: 'DONE\nI changed src/never/was.js:12 and it works.' }],
  ],
  places: [
    ['yes: the first of three in one step', ...start('worker', 'Count the doors.', 'one')], ['yes: the second of three in one step', ...start('worker', 'Count the walls.', 'two')],
    ['no: the third of three in one step, where two may be at work', ...start('worker', 'Count the roofs.', 'three')],
  ],
  review: [
    ['yes: work goes on when nobody waits', ...edit(`${dir}/src/a.js`)], [null, 'UserPromptSubmit', { prompt: 'make the door blue' }],
    ['no: work before the review', ...edit(`${dir}/src/a.js`)], ['no: a shell before the review', ...shell('node --version')], ['yes: looking before the review', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: `${dir}/src/a.js` } }],
    ['no: the end of a turn before the review', 'Stop', { last_assistant_message: 'Done.' }],
  ],
  pace: [
    [null, 'PostToolUse', { tool_name: 'mcp__app__get_usage', tool_input: {}, tool_response: JSON.stringify({ plan: { windows: [{ label: '5-hour limit', percentUsed: 97, resetsAt: new Date(Date.now() + 36e5).toISOString() }, { label: 'Weekly', percentUsed: 30, resetsAt: new Date(Date.now() + 864e5).toISOString() }] } }) }],
    ['no: somebody starts near the limit', ...start('worker')], ['no: a mind works on near the limit', ...edit(`${dir}/src/a.js`, worker)], ['yes: tier 1 works on near the limit', ...edit(`${dir}/src/a.js`)],
  ],
  off: [
    [null, 'FILE', { file: 'state/resting.json', text: JSON.stringify({ all: { why: 'the human said so', t: 1 } }) }], ['no: a mind works on after the human ended it', ...edit(`${dir}/src/a.js`, worker)],
  ],
});

const refused = (r) => r?.decision === 'block' || r?.hookSpecificOutput?.permissionDecision === 'deny';
// One scene in a process of its own, because the harness remembers where it stands from the moment it is loaded.
async function play(home, name) {
  const dir = path.dirname(home), { handle } = await import(pathToFileURL(path.join(home, 'run', 'events.mjs')).href), cases = {}, sick = [];
  for (const [what, event, input] of SCENES(dir.replaceAll('\\', '/'))[name]) {
    if (event === 'FILE') { fs.mkdirSync(path.dirname(path.join(home, input.file)), { recursive: true }); fs.writeFileSync(path.join(home, input.file), input.text); continue; }
    try { const r = await handle({ hook_event_name: event, session_id: 'rehearsal', transcript_path: path.join(dir, 'app', 'rehearsal.jsonl'), cwd: dir, ...input }); if (what) cases[what] = refused(r); } catch (e) { sick.push(`${what || event}: ${e?.message || e}`); }
  }
  // What the harness swallowed on the way counts as well.
  try { for (const l of fs.readFileSync(path.join(home, 'state', 'errors.log'), 'utf8').split('\n').filter(Boolean)) sick.push(l.replace(/^\S+ /, '').split(' | ')[0].replaceAll(dir, '')); } catch { /* none */ }
  return { cases, sick };
}
export function rehearse(version, copy) {
  const out = { cases: {}, sick: [] };
  for (const name of Object.keys(SCENES(''))) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h-play-'))), home = path.join(dir, '.harness');
    try {
      copy(version, home); fs.rmSync(path.join(home, 'base.json'), { force: true }); fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(home, 'ledger'), { recursive: true }); fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'a\n');
      fs.writeFileSync(path.join(home, 'project.json'), JSON.stringify({ name: 'Test', harness: 'Test Harness', goals: 'Pass.' }));
      const defined = JSON.parse(fs.readFileSync(path.join(home, 'core', 'values.def.json'), 'utf8'));
      fs.writeFileSync(path.join(home, 'ledger', 'values.jsonl'), Object.entries(defined).map(([k, d]) => `${JSON.stringify({ at: '2026-01-01T00:00:00Z', name: k, value: SET[k] ?? d.baseline ?? d.options?.[0] ?? (d.kind === 'list' ? [] : 1), why: 'rehearsal', by: 'rehearsal' })}\n`).join(''));
      const r = spawnSync(process.execPath, [import.meta.filename, 'play', home, name], { cwd: dir, encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: Infinity, env: { ...clean(), HARNESS_QUIET: '1', HARNESS_LIVE: 'work', CLAUDE_CONFIG_DIR: path.join(dir, 'app') } });
      let got = null; try { got = JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { /* it did not get that far */ }
      if (got) { Object.assign(out.cases, got.cases); out.sick.push(...got.sick.map((s) => `${name}: ${s}`)); } else out.sick.push(`${name}: nothing answers (${(r.stderr || r.error?.message || `exit ${r.status}`).split('\n').find((l) => /error/i.test(l))?.trim() || 'no answer'})`);
    } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
  }
  return out;
}
// What the new version lost against the old one, in words.
export function lost(old, fresh) {
  const out = [];
  for (const [name, was] of Object.entries(old.cases)) {
    if (!(name in fresh.cases)) out.push(`"${name}" got no answer any more`);
    else if (was && !fresh.cases[name]) out.push(`"${name.replace(/^\w+: /, '')}" was refused and is now allowed`);
    else if (!was && fresh.cases[name]) out.push(`"${name.replace(/^\w+: /, '')}" was allowed and is now refused`);
  }
  const before = new Set(old.sick); for (const s of new Set(fresh.sick)) if (!before.has(s)) out.push(`an error that was not there before: ${s}`);
  return out;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [what, home, name] = process.argv.slice(2);
  if (what === 'play') { console.log(JSON.stringify(await play(home, name))); process.exit(0); }
  // Not awaited: the gate itself waits for this file.
  import('./gate.mjs').then(({ copyHarness }) => console.log(JSON.stringify(rehearse(path.resolve(what), copyHarness), null, 1)));
}
