// A name that is summoned already keeps its tier and its character: adopt goes on to the birth only with the same tier and no new text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';

test('adopt of a summoned name refuses another tier and new text', (t) => {
  const p = project(t);
  const s = p.ask('summon Hermes --tier manager --field plans', WHO.replace('weighs', 'weighs as Hermes'));
  assert.equal(s.code, 0, `${s}`);
  const other = p.ask('adopt n1 Hermes --tier worker --field doors', '');
  assert.notEqual(other.code, 0, `another tier must be refused: ${other}`);
  const again = p.ask('adopt n1 Hermes --tier manager --field plans', WHO);
  assert.notEqual(again.code, 0, `new character text must be refused: ${again}`);
});
