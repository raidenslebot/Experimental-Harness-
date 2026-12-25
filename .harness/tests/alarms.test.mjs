// False alarms of the stop checks. A leader's last report is not demanded again while somebody it started still works, and
// is checked in full once nobody works for it any more. An order to end a mind is refused; an order to end programs is not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { endsWork } from '../run/systems/force.mjs';
import { project, refusal } from './helper.mjs';

const BAD = 'DONE. Changed: ghost/missing.js:3';
const blocked = (r) => r?.decision === 'block';

test('a leader is not asked for its report again while somebody it started still works, and is checked when nobody does', (t) => {
  const p = project(t);
  p.birth('m1', 'manager', 'Forge: the lead');
  p.birth('w1', 'worker', 'one task', { by: { agent_id: 'm1', agent_type: 'manager' } });
  assert.equal(blocked(p.report('m1', 'manager', BAD)), false, 'held off while a worker runs');
  assert.equal(p.errors(), '');
  p.report('w1', 'worker', 'DONE. Nothing changed.');
  const mail = () => (fs.existsSync(p.at('.harness/state/mail.jsonl')) ? p.read('.harness/state/mail.jsonl') : '');
  assert.match(mail(), /ghost\/missing\.js/, 'demanded once all have ended');
});
test('a leader whose worker died long ago is checked at once', (t) => {
  const p = project(t);
  p.birth('m2', 'manager', 'Forge: the lead');
  p.birth('w2', 'worker', 'one task', { by: { agent_id: 'm2', agent_type: 'manager' } });
  const old = new Date(Date.now() - 24 * 3600e3); fs.utimesSync(p.agentFile('w2'), old, old);
  assert.equal(blocked(p.report('m2', 'manager', BAD)), true, 'the records do not show a running worker');
});
test('a leader with nobody started is checked at once', (t) => {
  const p = project(t);
  p.birth('m3', 'manager', 'Forge: the lead');
  assert.equal(blocked(p.report('m3', 'manager', BAD)), true);
});
test('an order to end programs is not an order to end a mind, and an order to end a mind is refused', () => {
  for (const text of ['end these three hung programs', 'Stop the three hung processes.', 'Please kill the hung jobs now, then continue.', 'end the stuck background jobs'])
    assert.equal(endsWork(text), false, text);
  for (const text of ['end these programs and then end yourself', 'Stop the worker Hermes now.', 'end the manager for good', 'Stop the agent.', 'Shut down the worker Hermes.', 'end this mind', 'stop the workers', 'end their work now'])
    assert.equal(endsWork(text), true, text);
});
test('harmless lines with the, my, every or these after a stop word go through', () => {
  for (const text of ['stop the search after the first hit', 'end every line with a newline', 'stop these servers when the run is over', 'finish the report and end the file with a newline', 'end the loop when the list is empty', 'Stop the three hung processes.'])
    assert.equal(endsWork(text), false, text);
});
test('a message to a working worker: the order to end the hung programs goes through, an order to end the worker is refused', (t) => {
  const p = project(t);
  p.birth('w3', 'worker', 'one task');
  const send = (message) => p.hook('PreToolUse', { tool_name: 'SendMessage', tool_input: { to: 'w3', message } });
  for (const message of ['end these three hung programs', 'Hephaestus: end these three hung programs.', 'end these hung programs, then report.'])
    assert.equal(refusal(send(message)), '', message);
  assert.notEqual(refusal(send('Stop the worker Hermes now.')), '', 'the order to end a mind is refused');
});
