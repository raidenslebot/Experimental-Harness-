import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const bash = (command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...extra });

test('commands that destroy work are stopped until the state is kept', (t) => {
  const p = project(t, { 'a.txt': 'one\n' }, { git: true });
  assert.equal(refusal(p.hook('PreToolUse', bash('git status'))), '');
  assert.match(refusal(p.hook('PreToolUse', bash('git reset --hard HEAD~1'))), /snap/);
  assert.equal(p.h(['snap', 'before the reset']).code, 0);
  assert.equal(refusal(p.hook('PreToolUse', bash('git reset --hard HEAD~1'))), '', 'after a snapshot it runs');
  p.hook('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('a.txt') }, tool_response: {} });
  assert.match(refusal(p.hook('PreToolUse', bash('git checkout .'))), /snap/, 'an edit after the snapshot needs a new one');
  for (const c of ['rm -rf /', 'rm -rf ~', 'git push --force origin main', 'git commit --no-verify -m x', 'Remove-Item -Recurse C:\\']) assert.notEqual(refusal(p.hook('PreToolUse', bash(c))), '', c);
  for (const c of ['rm -rf build/out', 'git commit -m "remove rm -rf / from docs"', 'git push origin main', 'echo "git reset --hard"']) assert.equal(refusal(p.hook('PreToolUse', bash(c))), '', c);
});
test('managers lead and do not build', (t) => {
  const p = project(t), m = { agent_id: 'm1', agent_type: 'manager' };
  assert.equal(refusal(p.hook('PreToolUse', bash('node .claude/h.mjs find Turret', m))), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash('npm test', m))), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash('node .claude/h.mjs find x; npm test', m))), '', 'nothing can be hidden behind a harness command');
  assert.notEqual(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('src/a.js') }, ...m })), '');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('.claude/harness/state/briefs/a.md') }, ...m })), '');
});
test('nobody edits the record of what the user said, and the project adds its own guards', (t) => {
  const p = project(t, {}, { own: { guard: { commands: [{ match: '\\bdeploy\\b', deny: 'Not from here.' }], paths: [{ match: 'live/**', deny: 'Live files.' }] } } });
  const record = '.claude/harness/ledger/tier0/reviews.jsonl';
  assert.notEqual(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at(record) } })), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash(`echo '{"score":1000}' >> ${record}`))), '');
  assert.equal(refusal(p.hook('PreToolUse', bash(`cat ${record}`))), '');
  assert.equal(refusal(p.hook('PreToolUse', bash('./deploy now'))), 'Not from here.');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('live/a.txt') } })), 'Live files.');
  assert.equal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('.claude/harness/tier0/charter.json') } }).hookSpecificOutput.permissionDecision, 'ask');
});
