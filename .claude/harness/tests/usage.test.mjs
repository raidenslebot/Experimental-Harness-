import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project, refusal, step } from './helper.mjs';

const MIN = 6e4;
// A usage reading as the desktop app's tool gives it.
const answer = (used, resets) => ({ tool_name: 'mcp__app__get_usage', tool_input: {}, tool_response: JSON.stringify({ plan: { windows: [{ label: '5-hour limit', percentUsed: used, resetsAt: new Date(resets).toISOString() }, { label: 'Weekly', percentUsed: 30, resetsAt: new Date(resets + 864e5).toISOString() }] } }) });
const agent = (p, id = 'w1') => p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: id, agent_type: 'worker' });

test('below the goal everyone works, at the goal only tier 1', (t) => {
  const p = project(t), resets = Date.now() + 120 * MIN;
  p.hook('PostToolUse', answer(60, resets));
  assert.equal(refusal(agent(p)), '');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'worker', prompt: 'x' } })), '');
  p.hook('PostToolUse', answer(95, resets));
  assert.match(refusal(agent(p)), /tier 1 now works alone/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'worker', prompt: 'x' } })), /No agents start/);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), null, 'tier 1 goes on');
  assert.equal(p.hook('PreToolUse', { tool_name: 'SendMessage', tool_input: { to: 'main', message: 'x' }, agent_id: 'w1', agent_type: 'worker' }), null, 'an agent can hand over');
  assert.equal(p.errors(), '');
});
test('the goal is reached before the reset, whatever the clock or zone of the computer says', (t) => {
  const p = project(t, {}, { own: { timeZone: 'America/Los_Angeles' } });
  // The clock of this computer runs an hour ahead.
  p.put('.claude/harness/state/clock.json', JSON.stringify({ at: 'x', host: 'x', offMs: -60 * MIN }));
  const real = Date.now() - 60 * MIN, resets = Math.round((real + 90 * MIN) / 1000) * 1000;
  p.hook('PostToolUse', answer(50, resets));
  const text = context(p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'worker', prompt: 'x' } }));
  assert.match(text, /50% used, goal 95% in 1 h 15 min/);
  // Both forms of the same reset must mean the same moment.
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(resets);
  const p2 = project(t);
  p2.put('.claude/harness/state/clock.json', JSON.stringify({ at: 'x', host: 'x', offMs: -60 * MIN }));
  p2.hook('StopFailure', { error: 'rate_limit', last_assistant_message: `You've hit your session limit · resets ${clock} (America/New_York)` });
  const got = JSON.parse(p2.read('.claude/harness/state/usage.jsonl').trim()).limits.five_hour;
  assert.equal(got.used, 100); assert.ok(Math.abs(got.resets - resets) <= MIN, `${new Date(got.resets).toISOString()} is not ${new Date(resets).toISOString()}`);
});
test('between two readings the share is counted from the transcripts', (t) => {
  const p = project(t), now = Date.now(), resets = now + 120 * MIN, at = (m) => new Date(now + m * MIN).toISOString();
  p.lines(p.at('.claude/harness/state/usage.jsonl'), [{ at: now - 60 * MIN, source: 'x', limits: { five_hour: { used: 10, resets } } }, { at: now - 30 * MIN, source: 'x', limits: { five_hour: { used: 20, resets } } }]);
  p.lines(p.transcript, [step('a', { output_tokens: 100000 }, [], at(-50)), step('b', { output_tokens: 300000 }, [], at(-10))]);
  const text = `${p.h(['usage'])}`;
  assert.match(text, /about 50% used \(20% was read 30 min ago/, text);
  assert.match(text, /10k per percent/);
  assert.match(text, /Goal: 95%/);
});
test('a new window lets all tiers work again', (t) => {
  const p = project(t);
  p.lines(p.at('.claude/harness/state/usage.jsonl'), [{ at: Date.now() - 60 * MIN, source: 'x', limits: { five_hour: { used: 97, resets: Date.now() - MIN } } }]);
  assert.equal(refusal(agent(p)), '');
  assert.match(context(p.hook('UserPromptSubmit', { prompt: 'Go on.' })), /was reset at .*All tiers may work again/);
});
