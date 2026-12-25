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

// A result you can see goes to the artist: any other seat is refused such a brief once, with the reason. Code words do not count.
test('a brief whose result is seen goes to the artist, and any other seat is refused it once with the reason', (t) => {
  const p = project(t);
  const seen = 'Make the menu button green on screen.\nChanges: nothing';
  const reason = p.birth('s1', 'worker', 'Paint: menu', { prompt: seen }).refused;
  assert.match(reason, /result you can see \("on screen"\) and goes to worker, not to the artist/, 'a worker gets the reason');
  assert.match(p.birth('s2', 'worker', 'Paint: menu', { prompt: seen }).refused, /not visual/, 'the same brief again is refused');
  assert.equal(p.birth('s2b', 'worker', 'Paint: menu', { prompt: `${seen} Not visual: the count is read from the log, because the tests check it.` }).refused, '', 'with a sentence saying why it is not visual it goes through');
  assert.equal(p.birth('s3', 'artist', 'Draw: menu', { prompt: seen }).refused, '', 'the artist is the seat for it');
  const code = 'Read the log: its size is 10 lines and the position field is set in the loader.\nChanges: nothing';
  assert.equal(p.birth('s4', 'worker', 'Check: loader', { prompt: code }).refused, '', 'a position or a size in code is not a seen result');
});
test('a seen-result message to a mind of another seat is refused once, and an artist gets it', (t) => {
  const p = project(t);
  p.birth('m1', 'worker', 'Paint: menu', { prompt: 'Look at the code.\nChanges: nothing' });
  const send = (message) => p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: `send-${message.length}`, tool_input: { to: 'm1', message } });
  assert.match(refusal(send('Move the colour of the menu on screen.')), /goes to worker, not to the artist/);
  assert.match(refusal(send('Move the colour of the menu on screen.')), /not visual/, 'the same message again is refused');
  assert.equal(refusal(send('Move the colour of the menu on screen. Not visual: the count is read from the log, because the tests check it.')), '', 'with a sentence saying why it is not visual it goes through');
});
// A fault named in a report needs an attempt to mend it or a task recorded in the ledger; otherwise the report comes back once.
test('a report that names a fault with no attempt and no recorded task comes back once', (t) => {
  const p = project(t, { 'a.js': 'one\n' }, { git: true });
  const blocked = (r) => (r?.decision === 'block' ? r.reason : '');
  p.birth('r1', 'worker', 'Fix: start');
  assert.match(blocked(p.report('r1', 'worker', 'The menu crashes on start. BLOCKED by that.')), /names a fault, but shows no attempt/);
  assert.match(blocked(p.report('r1', 'worker', 'The menu crashes on start. BLOCKED by that.')), /names a fault/, 'the same report again is held');
  assert.equal(blocked(p.report('r1', 'worker', 'The menu crashes on start. BLOCKED by that. It cannot be reproduced because the test build has no menu.')), '', 'with a reason why no attempt is possible it passes');
  p.birth('r2', 'worker', 'Fix: menu');
  assert.equal(blocked(p.report('r2', 'worker', 'The menu crashed on start; fixed by moving the load. DONE')), '', 'an attempt to mend it passes');
  assert.equal(blocked(p.report('r2', 'worker', 'Nothing else is broken here. DONE')), '', 'a report without a fault passes');
  const P = /P-[0-9a-z]{4}/.exec(`${p.h(['try', 'start', 'Menu crashes', '--target', 'no crash on start', '--measure', 'node start.js'])}`)[0];
  p.birth('r3', 'worker', 'Fix: start');
  assert.equal(blocked(p.report('r3', 'worker', `The menu crashes on start, task ${P}. BLOCKED`)), '', 'a task recorded in the ledger passes');
});
