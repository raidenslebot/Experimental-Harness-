// Two starts of one role at the same moment, their events crossed: each number goes to the name of the step it came of, never to the other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';
const call = (p, name) => { const r = p.ask(`summon ${name} --tier manager --field plans`, WHO.replace('weighs', `weighs as ${name}`)); assert.equal(r.code, 0, `${r}`); };
const log = '.harness/ledger/minds/minds.jsonl';
const born = (p) => p.read(log).trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.what === 'born').map((e) => `${e.name}=${e.id}`);
const start = (use, description) => ({ tool_name: 'Agent', tool_use_id: use, tool_input: { subagent_type: 'manager', description, prompt: 'Do it.\nChanges: nothing' } });

test('two starts at once, crossed: Hermes\'s number is not booked under Athena', (t) => {
  const p = project(t); call(p, 'Athena'); call(p, 'Hermes');
  assert.equal(refusal(p.hook('PreToolUse', start('toolu_a', 'Athena: plan'))), '');
  assert.equal(refusal(p.hook('PreToolUse', start('toolu_b', 'Hermes: review'))), '');
  // The app's starts arrive in the other order, and their notes come later.
  p.hook('SubagentStart', { agent_id: 'x2', agent_type: 'manager' }); p.hook('SubagentStart', { agent_id: 'x1', agent_type: 'manager' });
  p.meta('x1', { agentType: 'manager', toolUseId: 'toolu_a', description: 'Athena: plan' }); p.meta('x2', { agentType: 'manager', toolUseId: 'toolu_b', description: 'Hermes: review' });
  p.hook('PostToolUse', { ...start('toolu_a', 'Athena: plan'), tool_response: { status: 'async_launched', agentId: 'x1' } });
  p.hook('PostToolUse', { ...start('toolu_b', 'Hermes: review'), tool_response: { status: 'async_launched', agentId: 'x2' } });
  const got = born(p);
  assert.ok(!got.includes('Athena=x2'), `wrong name: ${got}`); assert.ok(!got.includes('Hermes=x1'), `wrong name: ${got}`);
  assert.ok(got.includes('Athena=x1') && got.includes('Hermes=x2'), `not booked: ${got}`);
});

test("a start that arrives before its own step is not booked under the step that is open", (t) => {
  const p = project(t); call(p, "Athena"); call(p, "Hermes");
  assert.equal(refusal(p.hook("PreToolUse", start("toolu_a", "Athena: plan"))), "");
  // Hermes's agent is born before Hermes's step has been seen; the only open step is Athena's.
  p.hook("SubagentStart", { agent_id: "x2", agent_type: "manager" });
  assert.equal(refusal(p.hook("PreToolUse", start("toolu_b", "Hermes: review"))), "");
  p.hook("SubagentStart", { agent_id: "x1", agent_type: "manager" });
  p.meta("x1", { agentType: "manager", toolUseId: "toolu_a", description: "Athena: plan" }); p.meta("x2", { agentType: "manager", toolUseId: "toolu_b", description: "Hermes: review" });
  p.hook("PostToolUse", { ...start("toolu_a", "Athena: plan"), tool_response: { status: "async_launched", agentId: "x1" } });
  p.hook("PostToolUse", { ...start("toolu_b", "Hermes: review"), tool_response: { status: "async_launched", agentId: "x2" } });
  const got = born(p);
  assert.ok(!got.includes("Athena=x2"), "wrong name: " + got); assert.ok(got.includes("Athena=x1") && got.includes("Hermes=x2"), "not booked: " + got);
});

test('a single start is booked under its name, and nobody else is', (t) => {
  const p = project(t); call(p, 'Solo');
  assert.equal(refusal(p.hook('PreToolUse', start('toolu_c', 'Solo: work'))), '');
  p.hook('SubagentStart', { agent_id: 'x3', agent_type: 'manager' });
  p.meta('x3', { agentType: 'manager', toolUseId: 'toolu_c', description: 'Solo: work' });
  p.hook('PostToolUse', { ...start('toolu_c', 'Solo: work'), tool_response: { status: 'async_launched', agentId: 'x3' } });
  assert.deepEqual(born(p), ['Solo=x3']);
});
