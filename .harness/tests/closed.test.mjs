// A guard that fails refuses. Looking around, the harness's own commands and everything else go on.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { project } from './helper.mjs';

const ask = (p, tool_name, tool_input, event = 'PreToolUse') => { const r = spawnSync('node', [p.at('.harness/h.mjs'), 'hook'], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HARNESS_LIVE: 'work', HARNESS_QUIET: '1' }, input: JSON.stringify({ hook_event_name: event, session_id: 's', cwd: p.dir, tool_name, tool_input }) }); return r.status === 2 || /"permissionDecision":"deny"/.test(r.stdout) ? `no: ${r.stderr}${r.stdout}` : r.status === 0 ? 'yes' : `lets it pass by accident: ${r.status} ${r.stderr}`; };
const edit = { file_path: 'a.txt', old_string: 'a', new_string: 'b' };
function check(p, why, only = /./) {
  for (const [t, i] of [['Bash', { command: 'echo x > a.txt' }], ['PowerShell', { command: 'Set-Content a.txt x' }], ['Edit', edit], ['Write', { file_path: 'a.txt', content: 'x' }], ['mcp__other__write', {}]].filter(([t]) => only.test(t))) assert.match(ask(p, t, i), /^no: [\s\S]*harness off/, `${why}: ${t}`);
  for (const [t, i] of [['Read', { file_path: 'a.txt' }], ['Grep', { pattern: 'x' }], ['Bash', { command: 'node .harness/h.mjs doctor' }]]) assert.equal(ask(p, t, i), 'yes', `${why}: ${t}`);
  assert.equal(ask(p, 'Bash', { command: 'ls' }, 'PostToolUse'), 'yes', `${why}: afterwards`);
}
test('a step of the guard that fails, an adapter that does not load, a broken core, a missing adapter', (t) => {
  const p = project(t, { 'a.txt': 'a\n' }); assert.equal(ask(p, 'Bash', { command: 'echo x > a.txt' }), 'yes');
  const broken = (f, change, only) => { const was = p.read(f); fs.writeFileSync(p.at(f), change(was)); check(p, f, only); fs.writeFileSync(p.at(f), was); };
  broken('.harness/prove/shell.mjs', (s) => s.replace('export function calls(', "export function calls() { throw new Error('out of order'); }\nexport function calls_("), /Bash|PowerShell/);
  broken('.harness/run/events.mjs', (s) => `${s}\nthis is no code`); broken('.harness/core/util.mjs', () => 'export const nothing = 1;'); broken('.harness/run/systems/work.mjs', (s) => s.replace('export async function before(', 'export const before = null; async function before_(').replace('export function before(', 'export const before = null; function before_('));
  broken('.harness/project.json', (s) => JSON.stringify({ ...JSON.parse(s), adapters: ['nowhere'] }));
  assert.equal(ask(p, 'Bash', { command: 'echo x > a.txt' }), 'yes');
});
test('in a reopened chat the tools that change files are looked at by a process of their own', (t) => {
  const p = project(t); p.h(['repair']); const g = JSON.parse(p.read('.claude/settings.json')).hooks.PreToolUse.filter((x) => /harness|"h"/.test(JSON.stringify(x)));
  const who = (tool) => g.filter((x) => !x.matcher || new RegExp(/^[\w|]+$/.test(x.matcher) ? `^(?:${x.matcher})$` : x.matcher).test(tool)).flatMap((x) => x.hooks.map((h) => h.type));
  for (const tool of ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit']) assert.deepEqual(who(tool), ['command'], tool);
  assert.equal(g.find((x) => x.matcher.startsWith('Bash')).hooks[0].onFailure, 'block');
  for (const tool of ['Read', 'Agent', 'mcp__h__h', 'BashOutput', 'mcp__x__Edit']) assert.deepEqual(who(tool), ['mcp_tool'], tool);
});
