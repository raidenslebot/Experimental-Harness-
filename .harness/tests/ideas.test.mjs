// Inventing on purpose, and the knowledge of why minds do what they do.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

test('dreams are counted as dreams until somebody else fails to kill them', (t) => {
  const p = project(t), start = `${p.ask('dream start "work without waiting"', '', 'd1', 'dreamer')}`;
  assert.equal(start.match(/^\d+\. as if /gm).length, 3, 'as many starting points as decided'); assert.match(start, /name three/);
  assert.match(`${p.ask('dream add "waiting"', 'a thought without a check', 'd1', 'dreamer')}`, /Each line: idea \| odds/);
  const r = `${p.ask('dream add "waiting"', '1. every answer exists before its question | 5 | count the questions that repeat\n- two halves of one mind wait for each other | 40 | time both', 'd1', 'dreamer')}`, ids = r.match(/D-\w{3}/g);
  assert.equal(new Set(ids).size, 2, r); assert.match(r, /None of these is a fact/);
  assert.match(`${p.ask('dream add "waiting"', 'every answer exists before its question is asked | 9 | count', 'd1', 'dreamer')}`, new RegExp(`${ids[0]} already is this one`));
  assert.match(`${p.ask(`dream kill ${ids[0]} "9 of 10 are new"`, '', 'd1', 'dreamer')}`, /Whoever dreamt it is the last to see/);
  assert.match(`${p.ask(`dream kill ${ids[0]}`)}`, /Give the evidence/);
  assert.match(`${p.ask(`dream kill ${ids[0]} "9 of 10 questions are new"`)}`, /is dead/); assert.match(`${p.ask('now')}`, /Not possible, or not that way: every answer exists/, 'what killed it is kept as knowledge');
  assert.match(`${p.ask(`dream survives ${ids[1]} "halved in 5 runs"`)}`, /survived.*h try start/); assert.match(`${p.ask('dream list')}`, new RegExp(`${ids[1]} \\[survived\\]`));
  assert.match(`${p.ask('dream cross')}`, /Two living dreams are needed/);
});
test('a law carries its why, its control and why that works, and gold needs a measurement', (t) => {
  const p = project(t), all = `${p.ask('gold')}`;
  assert.ok(all.split('\n').length >= 20);
  assert.match(`${p.ask('gold judge')}`, /own-judge \[silver\].*\n  why: .*\n  control: .*\n  why that works: .*\n  proof: /);
  const law = 'end: Short names are guessed right.\nwhy: They look like others.\ncontrol: Long names for what matters.\nworks: Nothing similar is near.';
  assert.match(`${p.ask('gold add short-names', law)}`, /Missing: proof/);
  assert.match(`${p.ask('gold add short-names', `${law}\nproof: it felt so\ngrade: gold`)}`, /Gold needs a measurement/);
  assert.match(`${p.ask('gold add short-names', `${law}\nproof: 12 of 15 against 4 of 15\ngrade: gold`)}`, /short-names is gold/);
  assert.match(`${p.ask('gold names')}`, /short-names \[gold\]/);
  assert.match(`${p.ask('improve')}`, /Laws that are still ore/);
});
