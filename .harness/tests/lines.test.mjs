import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project } from './helper.mjs';
import { noted } from '../human/said.mjs';

const rows = (p, f) => (p.exists(f) ? p.read(f).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
function says(p, prompt, answer = '') {
  for (let i = 0; answer && i < 5 && p.hook('Stop', { last_assistant_message: answer })?.decision === 'block'; i += 1);
  const told = context(p.hook('UserPromptSubmit', { prompt })); return { id: rows(p, '.harness/ledger/human/messages.jsonl').at(-1).id, told };
}
function form(over = {}, extra = []) {
  const lines = { cover: 'all context', core: 'They want the door to open.', intent: 'They want to walk through.', neutral: 'all | a calm wish', bias: 'Too kind, or too strict.', score: '1 | no word about how they feel', share: '90 | their order', expect: '3 | they will look at the door', next: 'work: go on', ...over };
  return [...Object.entries(lines).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`), ...extra].join('\n');
}

// Fault 4: a statement counts as noted when its letters sit inside a word of a quote, not only when its words do.
test('a statement is noted by a quote only as whole words', (t) => {
  const m = { id: 'M-x' };
  const there = noted(m, [{ t: 'ask', quote: 'the sheds roof' }]);
  assert.equal(there({ text: 'shed' }), false, 'shed is not in the quote as a word');
  assert.equal(noted(m, [{ t: 'ask', quote: 'Know the shed' }])({ text: 'No' }), false, 'no is not in know');
  assert.equal(noted(m, [{ t: 'ask', quote: 'Paint the door red' }])({ text: 'Paint the door red' }), true, 'a quote of the whole statement still counts');
  assert.equal(noted(m, [{ t: 'ask', quote: 'build a lamp and paint the door red' }])({ text: 'paint the door red' }), true, 'a quote of several statements still counts each');
});

// Fault 5: a rule with no name of its own is kept as an ask; the lesson step must not report it as a failed rule.
test('a rule taken without a quote is not reported as a rule that failed', (t) => {
  const p = project(t), a = says(p, 'the door sticks.\nfrom now on oil the hinges, always.\nfrom now on paint the frame, always.', 'The door is in.');
  const r = p.ask(`review ${a.id}`, form({ cover: '1 context, 2-3 rule', neutral: '1 | a calm note' }, ['rule: oil-hinges: oil the hinges | "from now on oil the hinges, always" | every door']));
  assert.equal(r.code, 0, `${r}`);
  assert.doesNotMatch(`${r}`, /Rule undefined|Give --id/, 'the rule was kept as an ask, so no lesson error is shown');
  assert.match(p.read('.harness/ledger/human/asks.jsonl'),/"t":"rule"[^\n]*from now on paint the frame, always/, 'the rule taken without a quote is still recorded');
});
