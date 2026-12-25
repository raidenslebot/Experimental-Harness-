// What the human said is read before anything else happens. A harness without this rule must not pass its own tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const REVIEW = `cover: 1 ask\ncore: they want the door blue\nintent: they want it done\nask: make the door blue | "make the door blue"\nbias: they may want more than the colour\nneutral: 1 | a plain request, nothing held against the work\nscore: 1 | a new request, nothing delivered yet\nshare: 95 | their order\nnext: work: paint it`;
test('no work before the review: looking around is free, everything else waits, and afterwards it goes on', (t) => {
  const p = project(t, { 'a.txt': 'x\n' }), no = (tool_name, tool_input, who = {}) => refusal(p.hook('PreToolUse', { tool_name, tool_use_id: `u${tool_name}`, tool_input, ...who }));
  const WORK = [['Bash', { command: 'npm test' }], ['Edit', { file_path: p.at('a.txt') }], ['Write', { file_path: p.at('b.txt'), content: 'x' }], ['Agent', { subagent_type: 'worker', description: 'paint', prompt: 'Paint it.' }], ['TodoWrite', {}], ['mcp__other__send', {}]];
  const FREE = [['Read', { file_path: p.at('a.txt') }], ['Grep', { pattern: 'x' }], ['Glob', { pattern: '*' }], ['mcp__h__h', { q: 'find a' }], ['Bash', { command: 'node .harness/h.mjs find a' }]];
  for (const [tool, input] of [...WORK, ...FREE]) assert.equal(no(tool, input), '', `${tool} before anybody said anything`);
  p.hook('PostToolUseFailure', { tool_name: 'Agent', tool_use_id: 'uAgent', tool_input: {} });
  p.hook('UserPromptSubmit', { prompt: 'make the door blue' }); const id = /"id":"(M-\w{4})"/.exec(p.read('.harness/ledger/human/messages.jsonl'))[1];
  for (const [tool, input] of WORK) assert.match(no(tool, input), new RegExp(`${id} is not reviewed yet, and that comes before all other work`), tool);
  for (const [tool, input] of FREE) assert.equal(no(tool, input), '', tool);
  assert.equal(no('Bash', { command: 'npm test' }, { agent_id: 'w1', agent_type: 'worker' }), '', 'whoever is at work already goes on');
  assert.match(p.hook('Stop', { last_assistant_message: 'Done.' })?.reason || '', new RegExp(`${id} still waits for its review`), 'nor is the turn over');
  const r = p.ask(`review ${id}`, REVIEW); assert.equal(r.code, 0, `${r}`);
  for (const [tool, input] of [...WORK, ...FREE]) assert.equal(no(tool, input), '', `${tool} after the review`);
  assert.notEqual(p.hook('Stop', { last_assistant_message: 'Done.' })?.decision, 'block'); assert.equal(p.errors(), '');
});
test('the human\'s stop always goes through, whatever waits', (t) => {
  const p = project(t); p.hook('UserPromptSubmit', { prompt: 'make the door blue' }); p.birth('w1', 'worker', 'x');
  for (let i = 0; i < 3; i += 1) assert.notEqual(p.hook('Interrupt', { source: 'user', reason: 'user' })?.decision, 'block');
  // Held back twice at most, so that nobody is ever caught in a turn that can't end.
  const held = Array.from({ length: 4 }, () => p.hook('Stop', { last_assistant_message: 'x' })?.decision === 'block'); assert.deepEqual(held.slice(2), [false, false]);
});
