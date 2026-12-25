// A guard that fails refuses. Looking around, the harness's own commands and everything else go on.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { project } from './helper.mjs';

const ask = (p, tool_name, tool_input, event = 'PreToolUse') => { const r = spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HARNESS_LIVE: 'work', HARNESS_QUIET: '1' }, input: JSON.stringify({ hook_event_name: event, session_id: 's', cwd: p.dir, tool_name, tool_input }) }); return r.status === 2 || /"permissionDecision":"deny"/.test(r.stdout) ? `no: ${r.stderr}${r.stdout}` : r.status === 0 ? 'yes' : `lets it pass by accident: ${r.status} ${r.stderr}`; };
const edit = { file_path: 'a.txt', old_string: 'a', new_string: 'b' };
// own: where the broken file is not on the path of the hook's own steps, the harness's doctor command still goes through, as the line always let it.
// Where the hook itself fails (events.mjs), the doctor command is refused, as the living guard refuses every change on a failed process.
function check(p, why, only = /./, own = false) {
  for (const [t, i] of [['Bash', { command: 'echo x > a.txt' }], ...(own ? [] : [['Bash', { command: 'node .harness/h.mjs doctor' }]]), ['PowerShell', { command: 'Set-Content a.txt x' }], ['Edit', edit], ['Write', { file_path: 'a.txt', content: 'x' }], ['mcp__other__write', {}]].filter(([t]) => only.test(t))) assert.match(ask(p, t, i), /^no: [\s\S]*harness off/, `${why}: ${t}`);
  for (const [t, i] of [['Read', { file_path: 'a.txt' }], ['Grep', { pattern: 'x' }], ...(own ? [['Bash', { command: 'node .harness/h.mjs doctor' }]] : [])]) assert.equal(ask(p, t, i), 'yes', `${why}: ${t}`);
  assert.equal(ask(p, 'Bash', { command: 'ls' }, 'PostToolUse'), 'yes', `${why}: afterwards`);
}
test('a step of the guard that fails, an adapter that does not load, a broken core, a missing adapter', (t) => {
  const p = project(t, { 'a.txt': 'a\n' }); assert.equal(ask(p, 'Bash', { command: 'echo x > a.txt' }), 'yes');
  const broken = (f, change, only, own) => { const was = p.read(f); fs.writeFileSync(p.at(f), change(was)); check(p, f, only, own); fs.writeFileSync(p.at(f), was); };
  broken('.harness/prove/shell.mjs', (s) => s.replace('export function calls(', "export function calls() { throw new Error('out of order'); }\nexport function calls_("), /Bash|PowerShell/, true);
  broken('.harness/run/events.mjs', (s) => `${s}\nthis is no code`); broken('.harness/core/util.mjs', () => 'export const nothing = 1;'); broken('.harness/run/systems/work.mjs', (s) => s.replace('export async function before(', 'export const before = null; async function before_(').replace('export function before(', 'export const before = null; function before_('), /Bash|PowerShell/, true);
  broken('.harness/project.json', (s) => JSON.stringify({ ...JSON.parse(s), adapters: ['nowhere'] }), /./, true);
  assert.equal(ask(p, 'Bash', { command: 'echo x > a.txt' }), 'yes');
});
test('in a reopened chat the tools that change files are looked at by a process of their own', (t) => {
  const p = project(t); p.h(['repair']); const g = JSON.parse(p.read('.claude/settings.json')).hooks.PreToolUse.filter((x) => /harness|"h"/.test(JSON.stringify(x)));
  const who = (tool) => g.filter((x) => !x.matcher || new RegExp(/^[\w|]+$/.test(x.matcher) ? `^(?:${x.matcher})$` : x.matcher).test(tool)).flatMap((x) => x.hooks.map((h) => h.type));
  for (const tool of ['Bash', 'PowerShell', 'Monitor', 'Edit', 'Write', 'NotebookEdit', 'Agent', 'SendMessage', 'TaskStop', 'mcp__x__Edit', 'BashOutput', 'SubagentHandback', 'LSP', 'a tool nobody knows yet']) assert.deepEqual(who(tool), ['command'], tool);
  for (const x of g) assert.equal(x.hooks[0].onFailure, x.hooks[0].type === 'command' ? 'block' : undefined);
  for (const tool of ['Read', 'Grep', 'mcp__h__h']) assert.deepEqual(who(tool), ['mcp_tool'], tool);
});
test('whatever is broken, the human is heard, their stop holds, and reading goes on', (t) => {
  const p = project(t, { 'a.txt': 'a\n' }), send = (event, more = {}, input) => spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HARNESS_LIVE: 'work', HARNESS_QUIET: '1' }, input: input ?? JSON.stringify({ hook_event_name: event, session_id: 's', cwd: p.dir, ...more }) });
  const heard = (why) => {
    for (const e of ['Stop', 'Interrupt', 'SessionStart', 'SubagentStop', 'PostToolUse', 'PreCompact']) { const r = send(e); assert.equal(r.status, 0, `${why}: ${e}`); assert.doesNotMatch(r.stdout, /block/, `${why}: ${e}`); }
    const r = send('UserPromptSubmit', { prompt: 'make it blue' }); assert.equal(r.status, 0, why); assert.doesNotMatch(r.stdout, /"block"/, why);
    assert.equal(ask(p, 'Read', { file_path: 'a.txt' }), 'yes', why); assert.match(ask(p, 'Bash', { command: 'echo x > a.txt' }), /^no: [\s\S]*harness off/, why); assert.match(ask(p, 'TaskStop', { task_id: 'a1' }), /^no: /, why);
    return r.stdout;
  };
  const core = p.read('.harness/core/util.mjs'); p.put('.harness/core/util.mjs', 'export const nothing = 1;'); assert.match(heard('a broken core'), /systemMessage.*harness off/, 'and is told');
  fs.renameSync(p.at('.harness/run/blind.mjs'), p.at('.harness/run/gone')); heard('and nothing left to say so');
  p.put('.harness/core/util.mjs', core); heard('a file is missing');
  assert.equal(send('', {}, '{"hook_event_name":"Stop","x":').status, 0, 'half an event');
});
test('an end without an answer is no yes', (t) => {
  const p = project(t, { 'a.txt': 'a\n' }), f = '.harness/run/systems/work.mjs', was = p.read(f);
  for (const code of ['process.exit(0);', "process.kill(process.pid, 'SIGKILL');", 'await new Promise(() => {});']) {
    p.put(f, was.replace('export async function before(e) {', `export async function before(e) { ${code}`));
    const r = spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HARNESS_LIVE: 'work', HARNESS_QUIET: '1' }, input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', cwd: p.dir, tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }) });
    assert.notEqual(r.status, 0, code);
  }
});
test('a published version that no longer loads is answered for by the one before it', (t) => {
  const p = project(t, { 'a.txt': 'a\n' }), live = p.at('.harness/state/live'), env = { ...process.env, HARNESS_QUIET: '1' }; delete env.HARNESS_LIVE;
  fs.mkdirSync(live, { recursive: true });
  for (const v of ['one', 'two']) { const aside = p.at(`version-${v}`); fs.cpSync(p.at('.harness'), aside, { recursive: true, filter: (f) => !/[\\/]\.harness[\\/](?:state|ledger)/.test(f) }); fs.renameSync(aside, `${live}/${v}`); }
  fs.writeFileSync(`${live}/current`, 'two'); fs.writeFileSync(`${live}/two/prove/shell.mjs`, 'this is no code'); p.put('.harness/core/util.mjs', 'nor is this');
  const step = (command) => spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, encoding: 'utf8', env, input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', cwd: p.dir, tool_name: 'Bash', tool_input: { command } }) }).stdout;
  assert.doesNotMatch(step('echo x > a.txt'), /deny/, 'the work goes on'); assert.match(step('rm -rf /'), /deny.*whole drive/, 'and stays guarded'); assert.match(p.errors(), /two does not load, so one answers/);
});
test('a command counts whoever runs it, and what stands in brackets behind a harness command', (t) => {
  const p = project(t);
  for (const [tool, i] of [['Monitor', { command: 'rm -rf ~/' }], ['mcp__desk__start_process', { command: 'rm -rf /' }], ['mcp__shell__run', { cmd: ['rm', '-rf', '/'] }], ['PowerShell', { command: 'node .harness/h.mjs help (Remove-Item -Recurse C:/)' }]]) assert.match(ask(p, tool, i), /^no: .*whole drive/, tool);
  for (const [tool, i] of [['Monitor', { command: 'node .harness/h.mjs watch' }], ['Bash', { command: "node .harness/h.mjs learn 'open (and close) it'" }], ['mcp__desk__list', { path: '/' }]]) assert.equal(ask(p, tool, i), 'yes', tool);
  const rule = JSON.parse(p.read('.harness/project.json')); p.put('.harness/project.json', JSON.stringify({ ...rule, guard: { paths: [{ match: 'locked/**', deny: 'Not here.' }] } }));
  for (const i of [{ path: p.at('locked/a.txt') }, { source: p.at('a.txt'), destination: p.at('locked/b.txt') }]) assert.match(ask(p, 'mcp__desk__move_file', i), /^no: .*Not here/);
  assert.equal(ask(p, 'mcp__desk__write_file', { path: p.at('open/a.txt') }), 'yes');
});
test('where no process stays, an event still writes down what the panel shows, also after the clock was set back', (t) => {
  const p = project(t), file = p.at('.harness/state/panel.json'), hook = () => spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env }, input: JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 's', transcript_path: p.transcript, tool_name: 'Read', tool_input: { file_path: p.at('a.txt') }, tool_response: {} }), encoding: 'utf8' });
  const at = () => fs.statSync(file).mtimeMs, set = (ms) => fs.utimesSync(file, new Date(Date.now() + ms), new Date(Date.now() + ms));
  assert.equal(hook().status, 0); assert.ok(Math.abs(JSON.parse(fs.readFileSync(file, 'utf8')).at - Date.now()) < 6e4);
  set(-36e5); hook(); assert.ok(Date.now() - at() < 6e4, 'an old one is written anew'); set(36e5); hook(); assert.ok(at() - Date.now() < 6e4, 'one from the future as well');
});
