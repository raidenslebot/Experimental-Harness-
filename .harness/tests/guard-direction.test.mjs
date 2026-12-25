// Direction first: a report to the mind that started the sender, or between minds where neither started the other, is not judged by words.
// An order from above (tier 1, or the starter of the receiver) and a message from an unknown sender are judged by words as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endsWork, protocol } from '../run/systems/force.mjs';
import { project, refusal } from './helper.mjs';

const send = (p, from, to, message) => p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: `u${Math.random()}`, tool_input: { to, message }, ...(from ? { agent_id: from, agent_type: from.startsWith('m') ? 'manager' : 'worker' } : {}) });
const LOST = ['Done. Line 7: end, done. Gizmo: ok.', 'Done. Entry7 conflicts (Themis: drop; Proteus: ok).', 'Done. The word shutdown_request is only quoted here.'];

test('a report upward holding each lost phrase goes through', (t) => {
  const p = project(t);
  p.birth('m1', 'manager', 'Forge: the lead');
  p.birth('w1', 'worker', 'one task', { by: { agent_id: 'm1', agent_type: 'manager' } });
  for (const message of LOST) assert.equal(refusal(send(p, 'w1', 'm1', message)), '', message);
});
test('an order to stop from tier 1 or from the starter is still refused, and so is an unknown sender', (t) => {
  const p = project(t);
  p.birth('m1', 'manager', 'Forge: the lead');
  p.birth('w1', 'worker', 'one task', { by: { agent_id: 'm1', agent_type: 'manager' } });
  assert.match(refusal(send(p, null, 'w1', 'Stop now and hand over.')), /under way/);
  assert.match(refusal(send(p, 'm1', 'w1', 'Please stop your work and hand over.')), /under way/);
  assert.match(refusal(send(p, 'zz9', 'w1', 'end, done.')), /under way/, 'unknown direction stays strict');
});
test('between two minds that did not start each other, and in a protocol message', (t) => {
  const p = project(t);
  p.birth('m1', 'manager', 'Forge: the lead');
  p.birth('m2', 'manager', 'Other: the lead');
  p.birth('w1', 'worker', 'one task', { by: { agent_id: 'm1', agent_type: 'manager' } });
  assert.equal(refusal(send(p, 'm2', 'm1', 'Stop now and hand over.')), '', 'neither started the other');
  assert.notEqual(refusal(send(p, 'm1', 'w1', JSON.stringify({ type: 'shutdown_request' }))), '', 'a real protocol message');
  assert.equal(protocol('the word shutdown_request, quoted', 'shutdown_request'), false);
});
test('the words judge keeps every order and lets the lost phrases through', () => {
  for (const text of ['Stop now.', 'Stop, and hand over the files.', 'Halt. Drop the task.', '(when you are done, stop)', 'Stand down.'])
    assert.equal(endsWork(text), true, text);
  for (const text of LOST) assert.equal(endsWork(text), false, text);
});
