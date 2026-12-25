// A result a person looks at goes to the artist, and a fault named in a report needs an attempt or a recorded task. Both are refused once
// with the reason; sent again unchanged they stay refused, and only a sentence saying why gets them through.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const WHY = ' Not visual: the count is read from the log, because the tests check it.';

test('a brief whose result is seen is refused to any seat but the artist, and an unchanged repeat is refused again', (t) => {
  const p = project(t);
  for (const brief of ['Make the save button larger and green.', 'The tooltip runs off the right edge; move it inside the panel.', 'Set the pop-up panel so the close cross is visible.', 'Make the inventory slots line up in a neat grid.', 'Change the text colour in the log to grey.', 'Make the fonts in the research menu slightly smaller.']) {
    const prompt = `${brief}\nChanges: src/ui/** `;
    assert.match(p.birth(`v${prompt.length}a`, 'worker', 'Paint: a', { prompt }).refused, /result you can see .* goes to worker, not to the artist/, brief);
    assert.match(p.birth(`v${prompt.length}b`, 'worker', 'Paint: a', { prompt }).refused, /not visual/, `${brief} sent again unchanged is refused again`);
    assert.equal(p.birth(`v${prompt.length}c`, 'artist', 'Paint: a', { prompt }).refused, '', 'the artist is the seat for it');
  }
});

test('a repeated seen brief goes through only with a sentence saying why it is not visual, and nothing else exempts it', (t) => {
  const p = project(t);
  const prompt = 'Make the menu button green on screen.\nChanges: nothing';
  assert.notEqual(p.birth('w1', 'worker', 'Paint: menu', { prompt }).refused, '', 'the first time it is refused');
  assert.notEqual(p.birth('w2', 'worker', 'Paint: menu', { prompt }).refused, '', 'the same brief again is refused');
  assert.equal(p.birth('w3', 'worker', 'Paint: menu', { prompt: prompt + WHY }).refused, '', 'with the reason it goes through');
  const loose = 'Change the colour of the panel to green, nothing else.\nChanges: src/ui/**';
  assert.notEqual(p.birth('w4', 'worker', 'Paint: panel', { prompt: loose }).refused, '', '"nothing else" does not exempt it');
  assert.notEqual(p.birth('w5', 'worker', 'Paint: panel', { prompt: 'The panel colour is wrong; read only the current value first.\nChanges: src/ui/**' }).refused, '', '"read only" does not exempt it');
});

test('a brief about code, data or files is not a seen result, though it names a size, a position or a colour value', (t) => {
  const briefs = ['Compute pixels per tile in the map math.', 'Color of the page header is parsed from the json.', 'Fonts loader: cache the font table.', 'Animation of the battle: parse the anim table.', 'Load the picture cache from disk.', 'Remove visibly unused variables flagged by the linter.', 'Read the log: its size is 10 lines and the position field is set in the loader.'];
  const files = Object.fromEntries(briefs.map((_, i) => [`src/part${i}.cs`, 'one\n']));
  const p = project(t, files);
  briefs.forEach((brief, i) => {
    const prompt = `${brief}\nChanges: src/part${i}.cs`;
    assert.equal(p.birth(`c${i}`, 'worker', 'Check: code', { prompt }).refused, '', brief);
  });
});

test('a report that names a fault with no attempt and no task comes back once, and an unchanged repeat is held again', (t) => {
  const p = project(t, { 'a.js': 'one\n' }, { git: true });
  const blocked = (r) => (r?.decision === 'block' ? r.reason : '');
  const held = ['The export crashes on large maps. Not fixed, noting it for the next session. BLOCKED.', 'The importer does not load the second file. BLOCKED.', 'The loader throws an exception on empty files. BLOCKED.', 'The menu errors on open; I changed the label and it still errors. BLOCKED.', 'There is a bug where saves get corrupted, not sure yet. BLOCKED.', 'Import still fails for the old save format; I have not tried a fix yet, leaving it. BLOCKED.', 'Save slot 3 is lost after reload, a regression since last week. BLOCKED.'];
  held.forEach((text, i) => {
    p.birth(`h${i}`, 'worker', `Fix: ${i}`);
    assert.match(blocked(p.report(`h${i}`, 'worker', text)), /names a fault, but shows no attempt/, text);
    assert.match(blocked(p.report(`h${i}`, 'worker', text)), /names a fault/, `${text} sent again unchanged is held again`);
  });
});

test('a report with an attempt, a task, or a sentence saying why no attempt is possible passes', (t) => {
  const p = project(t, { 'a.js': 'one\n' }, { git: true });
  const blocked = (r) => (r?.decision === 'block' ? r.reason : '');
  p.birth('g1', 'worker', 'Fix: menu');
  assert.equal(blocked(p.report('g1', 'worker', 'The menu crashed on start; fixed by moving the load. DONE')), '', 'an attempt passes');
  p.birth('g2', 'worker', 'Fix: sorter');
  assert.equal(blocked(p.report('g2', 'worker', 'Nothing is broken in the sorter. DONE')), '', 'a report without a fault passes');
  p.birth('g3', 'worker', 'Fix: tooltip');
  assert.match(blocked(p.report('g3', 'worker', 'The tooltip is broken. BLOCKED.')), /names a fault/, 'the first time it comes back');
  assert.match(blocked(p.report('g3', 'worker', 'The tooltip is broken. BLOCKED.')), /names a fault/, 'the same report again with no reason is held');
  assert.equal(blocked(p.report('g3', 'worker', 'The tooltip is broken. BLOCKED. It cannot be reproduced because the test build has no tooltip.')), '', 'with a reason why no attempt is possible it passes');
});
