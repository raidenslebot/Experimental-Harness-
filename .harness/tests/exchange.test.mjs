// What one project learns reaches every other one, and nothing private goes with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agnostic, append, guest, learn } from './family.mjs';

test('lessons travel by what they are about', (t) => {
  const home = agnostic(t), one = guest(t, home, 'Zorgon', { own: { human: 'Marlene' } }), two = guest(t, home, 'Quux');
  assert.equal(learn(one, 'copy-before-move', 'Copy large folders before moving them', 'agnostic').code, 0);
  assert.equal(learn(one, 'short-answers', 'Marlene reads the first line and decides', 'user').code, 0);
  assert.equal(learn(one, 'level-names', 'Levels are numbered from zero', 'project').code, 0);
  assert.match(`${learn(one, 'zorgon-boots', 'Zorgon boots slowly', 'agnostic')}`, /names Zorgon/);
  assert.match(`${one.h(['sync'])}`, /Sent 2 lessons: copy-before-move, short-answers/);
  assert.match(`${two.h(['sync'])}`, /Fetched 2 lessons: copy-before-move, short-answers/);
  assert.equal(two.exists('.harness/lessons/level-names.md'), false, 'what is about one project stays there');
  two.h(['lessons', 'helped', 'copy-before-move']); two.h(['sync']); one.h(['sync']);
  assert.match(one.read('.harness/lessons/copy-before-move.md'), /^helped: 1$/m, 'and what became of it comes back');
  assert.equal(home.run('git', ['status', '--porcelain']).trim(), '', 'nothing about the human gets near the history');
  assert.match(`${two.h(['sync'])}`, /level/);
});
test('a proven law and a decided value reach the others, a private one and an own choice do not', (t) => {
  const home = agnostic(t), one = guest(t, home, 'Zorgon'), two = guest(t, home, 'Quux');
  const law = (id, x, grade) => one.h(['gold', 'add', id], `end: ${x}\nwhy: y\ncontrol: z\nworks: w\nproof: 9 of 10\ngrade: ${grade}`);
  law('early-word', 'The first word sets the tone.', 'gold'); law('only-a-thought', 'Perhaps.', 'ore'); law('own-law', 'Zorgon likes blue.', 'gold');
  assert.match(`${one.h(['sync'])}`, /Adopted by the Agnostic Harness: prove\/gold\.json/);
  assert.match(home.read('.harness/prove/gold.json'), /early-word/); assert.doesNotMatch(home.read('.harness/prove/gold.json'), /only-a-thought|own-law/);
  assert.doesNotMatch(home.run('git', ['log', '-1', '--format=%B', 'refs/harness/accepted']), /Zorgon/, 'the history does not say where it came from');
  assert.doesNotMatch(home.run('git', ['ls-tree', '-r', '--name-only', 'refs/harness/accepted']), /^\.harness\/(?:ledger|lessons|project\.json)/m);
  two.h(['values', 'set', 'answer.line = 90 | narrow screen']);
  home.h(['values', 'set', 'answer.line = 180 | measured']); home.h(['values', 'set', 'answer.size = 1700 | measured']);
  const r = `${two.h(['sync'])}`;
  assert.match(r, /Fetched from the Agnostic Harness: prove\/gold\.json/); assert.match(r, /Followed the Agnostic Harness in answer\.size/);
  assert.match(`${two.h(['gold', 'tone'])}`, /early-word \[gold\]/);
  assert.match(`${two.h(['values', 'answer.line'])}`, /answer\.line = 90 /); assert.match(`${two.h(['values', 'answer.size'])}`, /answer\.size = 1700 /);
  assert.match(`${one.h(['sync'])}`, /Followed|level/); assert.match(`${one.h(['sync'])}`, /level/, 'then both are level');
});
test('a project whose name is an ordinary word can still improve the harness', (t) => {
  const home = agnostic(t), p = guest(t, home, 'Clock');
  append(p, '.harness/lead/usage.mjs', '// The clock again.\n');
  assert.match(`${p.h(['sync'])}`, /Adopted by the Agnostic Harness: lead\/usage\.mjs/);
  append(p, '.harness/know/notes.mjs', '// The Clock wants it.\n');
  assert.match(`${p.h(['sync'])}`, /Adopted by the Agnostic Harness: know\/notes\.mjs/);
});
test('the Agnostic Harness improves its own book of laws, and its general lessons go into the history with the next accepted change', (t) => {
  const p = agnostic(t);
  assert.match(`${p.h(['gold', 'add', 'new-law'], 'end: a\nwhy: b\ncontrol: c\nworks: d\nproof: e\ngrade: silver')}`, /goes out with the next accepted change/);
  learn(p, 'copy-before-move', 'Copy large folders before moving them', 'agnostic'); learn(p, 'their-taste', 'They like it short', 'user'); p.h(['lessons', 'trust', 'copy-before-move']);
  p.put('.harness/tests/law.test.mjs', "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { laws } from '../prove/gold.mjs';\ntest('x', () => assert.ok(laws().some((l) => l.id === 'new-law')));\n");
  const id = /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'a law is missing', '--case', 'tests/law.test.mjs', '--expect', 'one law more'])}`)[0], r = p.h(['improve', 'check', id]);
  assert.equal(r.code, 0, `${r}`);
  const tree = p.run('git', ['ls-tree', '-r', '--name-only', 'refs/harness/accepted']);
  assert.match(tree, /lessons\/copy-before-move\.md/); assert.doesNotMatch(tree, /their-taste|^\.harness\/(?:ledger|project\.json)/m);
});
