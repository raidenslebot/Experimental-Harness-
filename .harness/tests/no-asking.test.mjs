// The lead's last answer is checked on Stop, the hook at the end of a turn: no question back, no request to click, no
// "when you are here", no "your word needed", unless the step cannot be undone, costs money or reaches somebody outside.
// What only the human can do may be named once as a state. A hit is a warning with the sentence, never a refusal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hands } from '../human/hands.mjs';
import { project } from './helper.mjs';

const hit = (text) => hands(text).map((h) => h.sentence);

test('a question back, a request to click, when you are here, and your word needed are caught', () => {
  assert.deepEqual(hit('The work is done. Should I change the colour too?'), ['Should I change the colour too?']);
  assert.deepEqual(hit('The panel is ready. Please click Approve.'), ['Please click Approve.']);
  assert.deepEqual(hit('The rest can wait. Finish this when you are here.'), ['Finish this when you are here.']);
  assert.deepEqual(hit('The draft is written. Your word needed before I continue.'), ['Your word needed before I continue.']);
  assert.deepEqual(hit('The draft is written. Your word is needed before I continue.'), ['Your word is needed before I continue.']);
});

test('a step that cannot be undone, costs money or reaches somebody outside may be asked about', () => {
  assert.deepEqual(hit('Shall I take the step that cannot be undone?'), []);
  assert.deepEqual(hit('The extra host is ready. Shall I pay for it?'), []);
  assert.deepEqual(hit('The note is ready. Shall I send it to somebody outside?'), []);
});

test('what only the human can do may be named once as a state, and a repeat is a hit', () => {
  assert.deepEqual(hit('The panel still waits for the human to approve.'), []);
  assert.deepEqual(hit('The panel still waits for the human to approve. The panel still waits for the human to approve.'), ['The panel still waits for the human to approve.']);
  assert.deepEqual(hit('The panel still waits for the human to approve. Please click Approve.'), ['Please click Approve.']);
});

test('Stop warns the lead with the sentence and does not refuse the answer', (t) => {
  const p = project(t, {});
  const asked = p.hook('Stop', { last_assistant_message: 'The draft is written. Your word needed before I continue.', stop_hook_active: false });
  assert.notEqual(asked?.decision, 'block', 'a hit never refuses the end of a turn');
  assert.match(asked?.systemMessage || '', /Your word needed before I continue\./, 'the warning quotes the sentence');
  const click = p.hook('Stop', { last_assistant_message: 'The panel is ready. Please click Approve.', stop_hook_active: false });
  assert.notEqual(click?.decision, 'block');
  assert.match(click?.systemMessage || '', /Please click Approve\./);
  const state = p.hook('Stop', { last_assistant_message: 'The panel still waits for the human to approve.', stop_hook_active: false });
  assert.notEqual(state?.decision, 'block');
  assert.doesNotMatch(state?.systemMessage || '', /hands a step back/, 'one state is no hit');
  const again = p.hook('Stop', { last_assistant_message: 'The panel still waits for the human to approve. The panel still waits for the human to approve.', stop_hook_active: false });
  assert.notEqual(again?.decision, 'block');
  assert.match(again?.systemMessage || '', /The panel still waits for the human to approve\./);
  const clean = p.hook('Stop', { last_assistant_message: 'The fix is in and the tests pass.', stop_hook_active: false });
  assert.doesNotMatch(clean?.systemMessage || '', /hands a step back/);
});

test('only the lead\'s answer is checked, not a mind\'s', (t) => {
  const p = project(t, {});
  const out = p.hook('Stop', { agent_id: 'w1', agent_type: 'worker', last_assistant_message: 'The draft is written. Your word needed before I continue.', stop_hook_active: false });
  assert.doesNotMatch(out?.systemMessage || '', /hands a step back/);
});
