// When the human stops everything, everything stays stopped until they write again, and then nothing is missing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project } from './helper.mjs';

const news = (id, status = 'completed') => `<task-notification>\n<task-id>${id}</task-id>\n<output-file>/tmp/${id}.output</output-file>\n<status>${status}</status>\n<summary>Background command "tests ${id}" ${status}</summary>\n</task-notification>`;
const stop = (p) => p.hook('Interrupt', { source: 'user', reason: 'user' }), hear = (p, prompt) => p.hook('UserPromptSubmit', { prompt });

test('what ends in the background after a stop wakes nobody, and comes along with the next message', (t) => {
  const p = project(t); assert.notEqual(hear(p, news('a'))?.decision, 'block', 'without a stop it is heard at once');
  assert.notEqual(stop(p)?.decision, 'block', 'the stop itself always goes through');
  for (const id of ['b', 'c']) { const r = hear(p, news(id)); assert.equal(r.decision, 'block'); assert.match(r.reason, new RegExp(`waits until you write: Background command "tests ${id}" completed`)); }
  assert.notEqual(hear(p, '<cross-session-message from-session="x">hello</cross-session-message>')?.decision, 'block', 'somebody\'s message is no such news');
  assert.equal(hear(p, news('d')).decision, 'block', 'and does not end the stop');
  const told = context(hear(p, 'go on')); assert.match(told, /3 things ended in the background/); for (const id of ['b', 'c', 'd']) assert.match(told, new RegExp(`/tmp/${id}\\.output`)); assert.doesNotMatch(told, /tmp\/a\.output/);
  assert.notEqual(hear(p, news('e'))?.decision, 'block', 'the stop is over'); assert.doesNotMatch(context(hear(p, 'thanks')), /in the background/, 'told once'); assert.equal(p.errors(), '');
});
test('a stop pressed while tier 1 only waits is seen by the minds it ended, those below them included', (t) => {
  const p = project(t), mark = (id, more = {}) => p.meta(id, { agentType: 'manager', toolUseId: `toolu_${id}`, description: 'x', stoppedByUser: true, ...more });
  p.birth('m1', 'manager', 'x'); p.birth('w1', 'worker', 'y', { by: { agent_id: 'm1', agent_type: 'manager' } }); p.birth('m2', 'manager', 'z');
  mark('m1'); assert.notEqual(hear(p, news('a'))?.decision, 'block', 'one that was ended by itself stops nobody else');
  const q = project(t); q.birth('m1', 'manager', 'x'); q.birth('w1', 'worker', 'y', { by: { agent_id: 'm1', agent_type: 'manager' } }); q.meta('m1', { agentType: 'manager', toolUseId: 'toolu_m1', description: 'x', stoppedByUser: true });
  assert.equal(hear(q, news('a')).decision, 'block'); const told = context(hear(q, 'go on')); assert.match(told, /stop also ended these[\s\S]*manager m1 \("x"\): start a manager for what is left; .*agent-m1\.jsonl\nworker w1 \("y"\)/); assert.match(told, /tmp\/a\.output/);
  assert.match(`${q.ask('minds')}`, /Tier 2: 0 of 7 slots.*Tier 3: 0 of 28/, 'and nobody keeps a place'); assert.equal(q.errors(), '');
});
test('somebody with a name who was stopped goes on as a new start with everything they knew', (t) => {
  const p = project(t), WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';
  assert.equal(p.ask('summon Athena --tier manager --field plans', WHO).code, 0); p.birth('n1', 'manager', 'Athena: plan', { prompt: 'The key lies left.\nChanges: nothing' });
  p.meta('n1', { agentType: 'manager', toolUseId: 'toolu_n1', description: 'Athena: plan', stoppedByUser: true }); stop(p);
  assert.match(context(hear(p, 'go on')), /Athena: start a manager with the description "Athena: <task>"/); const b = p.birth('n2', 'manager', 'Athena: plan on', { by: { agent_id: 'x', agent_type: 'manager' } }); assert.equal(b.refused, ''); assert.match(b.told, /the one who weighs/);
  assert.match(`${p.ask('recall Athena key')}`, /key lies left/); assert.equal(p.errors(), '');
});
