// After a condensing, only the lead conversation gets the lead's page. Anybody else gets their own order, who leads them,
// the files they changed, and the last thing they reported, from the event and the records, never from the newest file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asked, context, project, result, step } from './helper.mjs';

const PAGE = 'LEAD PAGE: finish the village hall before anything else.';
const WALL = 'Patch the north wall of the pump house.\nLeave the roof as it is.\nChanges: wall.js';
const GATE = 'Oil the gate hinge and leave the latch as it is.\nChanges: gate.js';
const ROOF = 'Count the tiles on the south roof and change nothing.\nChanges: nothing';
const condensed = (p, id) => p.lines(p.agentFile(id), [{ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 87000 } }, { ...asked('This session is being continued. Some work was done.'), isCompactSummary: true }]);
const did = (p, id, file, said) => p.lines(p.agentFile(id), [
  step(`${id}-e`, { output_tokens: 2 }, [{ type: 'tool_use', id: `${id}-c`, name: 'Edit', input: { file_path: p.at(file), old_string: 'a', new_string: 'b' } }]),
  result(`${id}-c`, 'The file has been updated.'),
  step(`${id}-s`, { output_tokens: 4 }, [{ type: 'text', text: said }]),
]);
const ready = (t) => { const p = project(t, { 'wall.js': 'a\n', 'roof.js': 'b\n', 'gate.js': 'c\n' }); p.put('.harness/ledger/NOW.md', `${PAGE}\n`); return p; };
const own = (told, order, lead, file, said) => {
  assert.ok(told.includes(order), `the order is missing: ${told}`);
  assert.ok(told.includes(`Your lead is ${lead}.`), `who leads is missing: ${told}`);
  assert.ok(told.includes(`Files changed so far: ${file}.`), `the files changed are missing: ${told}`);
  assert.ok(told.includes(said), `the last report is missing: ${told}`);
  assert.ok(told.indexOf(order) < told.indexOf(`Your lead is ${lead}.`), told);
  assert.ok(told.indexOf(`Your lead is ${lead}.`) < told.indexOf(`Files changed so far: ${file}.`), told);
  assert.ok(told.indexOf(`Files changed so far: ${file}.`) < told.indexOf(said), told);
};

test('a condensed lead conversation still gets the lead page, and a new or resumed chat does too', (t) => {
  const p = ready(t);
  p.hook('UserPromptSubmit', { prompt: 'Never paint the cellar.' });
  for (const source of ['startup', 'resume', 'compact']) {
    const told = context(p.hook('SessionStart', { source }));
    assert.match(told, /LEAD PAGE: finish the village hall before anything else\./, source);
  }
  assert.match(context(p.hook('SessionStart', { source: 'compact' })), /Never paint the cellar\./);
  assert.equal(p.errors(), '');
});

test('a condensed worker gets its own order, who leads it, the files it changed and its last report, and not the lead page', (t) => {
  const p = ready(t), said = 'PARTIAL: the north wall is patched, the roof is untouched.';
  p.birth('w1', 'worker', 'pump', { prompt: WALL }); did(p, 'w1', 'wall.js', said); condensed(p, 'w1');
  const told = context(p.hook('SessionStart', { source: 'compact', agent_id: 'w1', agent_type: 'worker' }));
  assert.doesNotMatch(told, /LEAD PAGE: finish the village hall/, `a condensed worker got the lead page: ${told}`);
  own(told, WALL, 'tier 1', 'wall.js', said);
  assert.doesNotMatch(told, /Some work was done/, 'the summary is not the order');
  assert.equal(p.errors(), '');
});

test('a condensed worker of a manager is led by that manager, not by the lead page', (t) => {
  const p = ready(t), said = 'DONE: the hinge is oiled.';
  p.birth('m1', 'manager', 'yard', { prompt: 'Keep the yard in order.\nChanges: gate.js' });
  p.birth('w1', 'worker', 'hinge', { prompt: GATE, by: { agent_id: 'm1', agent_type: 'manager' } });
  did(p, 'w1', 'gate.js', said); condensed(p, 'w1');
  const told = context(p.hook('SessionStart', { source: 'compact', agent_id: 'w1', agent_type: 'worker' }));
  assert.doesNotMatch(told, /LEAD PAGE: finish the village hall/, `a condensed worker of a manager got the lead page: ${told}`);
  own(told, GATE, 'm1', 'gate.js', said);
  assert.doesNotMatch(told, /Keep the yard in order/, 'the manager\'s order is not this worker\'s');
  assert.equal(p.errors(), '');
});

test('a condensed mind nobody knows is told in one line that its order is missing, and who leads it', (t) => {
  const p = ready(t);
  const told = context(p.hook('SessionStart', { source: 'compact', agent_id: 'ghost1', agent_type: 'worker' }));
  assert.doesNotMatch(told, /LEAD PAGE: finish the village hall/, `an unknown mind got the lead page: ${told}`);
  assert.equal(told, 'This mind\'s order is not on record. Its leader is tier 1.');
  assert.equal(p.errors(), '');
});

test('two workers condensed one after the other each get their own order, not the newest file', (t) => {
  const p = ready(t), said1 = 'PARTIAL: the north wall is patched.', said2 = 'UNKNOWN: the tile count is not in the plan.';
  p.birth('w1', 'worker', 'pump', { prompt: WALL }); did(p, 'w1', 'wall.js', said1);
  p.birth('w2', 'worker', 'roof', { prompt: ROOF }); did(p, 'w2', 'roof.js', said2);
  condensed(p, 'w1'); condensed(p, 'w2');
  const one = context(p.hook('SessionStart', { source: 'compact', agent_id: 'w1', agent_type: 'worker' }));
  const two = context(p.hook('SessionStart', { source: 'compact', agent_id: 'w2', agent_type: 'worker' }));
  assert.doesNotMatch(one, /LEAD PAGE: finish the village hall/, `the first worker got the lead page: ${one}`);
  assert.doesNotMatch(two, /LEAD PAGE: finish the village hall/, `the second worker got the lead page: ${two}`);
  own(one, WALL, 'tier 1', 'wall.js', said1); own(two, ROOF, 'tier 1', 'roof.js', said2);
  assert.doesNotMatch(one, /Count the tiles on the south roof/, 'the first worker got the second worker\'s order');
  assert.doesNotMatch(two, /Patch the north wall of the pump house/, 'the second worker got the first worker\'s order');
  assert.equal(p.errors(), '');
});
