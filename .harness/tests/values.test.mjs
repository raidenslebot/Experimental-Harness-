// Every number and choice is decided by tier 1, with a reason, and can be decided again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project, VALUES } from './helper.mjs';

test('undecided values say what they mean, and what needs them stays quiet until then', (t) => {
  const p = project(t, {}, { values: {} }), all = `${p.ask('values')}`;
  assert.match(all, /budget\.worker UNDECIDED\. Tokens one worker may use/); assert.match(all, /seat\.worker UNDECIDED.*One of: haiku, sonnet, opus/);
  assert.match(all, /slots\.manager = 7  \(baseline, from the human's order\)/, 'what the human ordered holds until tier 1 has a better reason');
  assert.match(context(p.hook('SessionStart', { source: 'startup' })), /\d+ values undecided/);
  const r = p.ask('find something'); assert.equal(r.code, 1); assert.match(`${r}`, /answer\.size is undecided: .* Tier 1 decides it/);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: 'w', agent_type: 'worker' }), null, 'nothing is refused because of a number that nobody chose');
  assert.equal(p.errors(), '');
});
test('some values begin where recordings of real work say it is best, and tier 1 moves them', (t) => {
  const p = project(t, {}, { values: {} }), settings = () => JSON.parse(p.read('.claude/settings.json'));
  assert.match(`${p.ask('values compact.main')}`, /compact\.main = 150000  \(where it begins: calculated on 585 recorded conversations.*condensing about 33000 below this number/);
  p.put('.claude/settings.json', JSON.stringify({ autoCompactEnabled: false, autoCompactWindow: 1000000, idleCompaction: false })); assert.equal(p.h(['repair']).code, 0);
  assert.deepEqual([settings().autoCompactEnabled, settings().autoCompactWindow, settings().idleCompaction, settings().env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS], [true, 150000, true, '100000']);
  assert.match(p.read('.claude/agents/worker.md'), /^autoCompactWindow: 120000$/m);
  assert.equal(p.ask('values set', 'compact.main = 200000 | the plan needs more\ncompact.idle = 0 | never here').code, 0);
  assert.deepEqual([settings().autoCompactWindow, settings().idleCompaction, settings().env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS], [200000, false, undefined]);
});
test('a decision needs a reason, a fitting value and a value that exists; each line stands for itself', (t) => {
  const p = project(t, {}, { values: {} });
  const r = p.ask('values set', 'answer.size = 1,500 | most answers here are shorter\nseat.worker = parrot | cheap\nbudget.worker = many | no\nnonsense = 3 | why not\ncompact.main = 200k | steps carry 90k here\nmatch.path = 0.6');
  assert.equal(r.code, 1);
  for (const x of [/Decided: answer\.size = 1500/, /Decided: compact\.main = 200000/, /seat\.worker is one of haiku, sonnet, opus, fable, inherit, not "parrot"/, /budget\.worker needs a number/, /There is no value "nonsense"/, /Not understood: match\.path = 0\.6/]) assert.match(`${r}`, x);
  assert.match(`${p.ask('values answer.size')}`, /answer\.size = 1500  \(\d{4}-\d\d-\d\d, tier 1: most answers here are shorter\)/);
  p.ask('values set', 'answer.size = 2000 | the longest were cut');
  assert.match(`${p.ask('values answer.size')}`, /answer\.size = 2000 .*the longest were cut; before that 1500/, 'what was chosen before stays in sight');
  p.ask('values set', 'slots.manager = 9 | the pace leaves room');
  assert.match(`${p.ask('values slots.manager')}`, /slots\.manager = 9 /);
});
test('only tier 1 decides, and with everything decided it says so', (t) => {
  const p = project(t);
  assert.match(`${p.ask('values set', 'answer.size = 5 | x', 'w1', 'worker')}`, /Only tier 1 does that/);
  assert.match(`${p.ask('values set', 'answer.size = 1600 | x')}`, /Everything is decided/);
  assert.equal(Object.values(VALUES).every((v) => v !== undefined && v !== null), true);
});
