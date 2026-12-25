// Whose ground is whose: what a brief may change is held against everybody at work, by declaration, and copies that drift
// apart are named while it still costs little.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asked, context, project, refusal } from './helper.mjs';

const GUN = 'class Turret {\n  fire(target) {\n    return target;\n  }\n  heat() {\n    return 1;\n  }\n}\n', FILES = { 'src/turret.js': GUN, 'src/store.js': 'export function loadGun(id) {\n  return id;\n}\n', 'src/other.js': 'export function loadGun(id) {\n  return -id;\n}\n', 'list.txt': 'one\n' };
const setup = (t, options) => { const p = project(t, FILES, options); p.h(['index']); return p; };
const brief = (changes) => `Goal: better.\n${changes === undefined ? '' : `Changes: ${changes}\n`}Measure: the tests.`;
const start = (p, id, changes, more = {}) => p.birth(id, 'worker', `${id}: work`, { prompt: brief(changes), ...more });
// An edit as the app reports it, in the project or in a copy.
const edit = (p, id, file, at, text) => p.hook('PostToolUse', { tool_name: 'Edit', agent_id: id, agent_type: 'worker', tool_input: { file_path: file }, tool_response: { structuredPatch: [{ oldStart: at, oldLines: 1, newStart: at, newLines: 1, lines: ['-    old', `+${text}`] }] } });

test('the same declaration is not given out twice at once, the same file is', (t) => {
  const p = setup(t);
  assert.equal(start(p, 'a1', 'src/turret.js#fire').refused, '', 'nobody is there yet');
  assert.match(start(p, 'a2', 'Turret.fire, src/store.js').refused, /a1.*src\/turret\.js#fire[\s\S]*after their report/, 'another way of naming it is still the same');
  const third = start(p, 'a3', 'src/turret.js#heat'); assert.equal(third.refused, ''); assert.match(third.told, /same files, each in a part of their own: .*src\/turret\.js#fire/);
  assert.match(start(p, 'a4', 'src/**').refused, /a1[\s\S]*a3/, 'a pattern holds everything in it');
  assert.equal(start(p, 'a4', 'src/**').refused, '', 'whoever starts again has decided');
  p.report('a1', 'worker', 'DONE'); p.report('a3', 'worker', 'DONE'); p.report('a4', 'worker', 'DONE');
  assert.equal(start(p, 'a5', 'src/turret.js#fire').refused, '', 'after the report it is free');
  assert.equal(p.errors(), '');
});
test('a brief that doesn\'t say what it changes is asked once, and only when others are at work', (t) => {
  const p = setup(t);
  assert.equal(start(p, 'b1').refused, ''); assert.match(start(p, 'b2').refused, /b1[\s\S]*"Changes: "/);
  assert.equal(start(p, 'b3', 'nothing').refused, ''); assert.equal(start(p, 'b4').refused, '', 'it asks once in a conversation');
  assert.match(start(p, 'b5', 'loadGun').refused, /loadGun is in 2 files: write file#loadGun/); assert.equal(start(p, 'b5', 'src/other.js#loadGun').refused, '');
  assert.equal(p.errors(), '');
});
test('whoever leads somebody holds the same ground on purpose, their other workers don\'t', (t) => {
  const p = setup(t), by = { agent_id: 'm1', agent_type: 'manager' };
  assert.equal(p.birth('m1', 'manager', 'm1: all', { prompt: brief('src/**') }).refused, '');
  assert.equal(start(p, 'c1', 'src/turret.js#fire', { by }).refused, ''); assert.match(start(p, 'c2', 'src/turret.js#fire', { by }).refused, /c1/);
  assert.match(start(p, 'c3', 'src/store.js').refused, /m1/, 'somebody from outside meets the whole of it');
  assert.equal(p.errors(), '');
});
test('two copies of one declaration are named to both and to tier 1, once, and until the first copy is gone', (t) => {
  const p = setup(t, { git: true }), copy = (n) => { p.run('git', ['worktree', 'add', '-q', `.claude/worktrees/${n}`, '-b', n]); return (f) => p.at(`.claude/worktrees/${n}/${f}`); };
  start(p, 'd1', 'src/turret.js#fire'); start(p, 'd2', 'src/turret.js#heat'); const one = copy('one'), two = copy('two');
  assert.equal(context(edit(p, 'd1', one('src/turret.js'), 3, '    return target.x;')), ''); assert.equal(context(edit(p, 'd2', two('src/turret.js'), 6, '    return 2;')), '', 'each in a part of its own');
  assert.match(`${p.ask('ground')}`, /d1.*has changed src\/turret\.js#Turret\.fire\n.*d2.*Turret\.heat/);
  p.report('d1', 'worker', 'DONE');
  assert.match(context(edit(p, 'd2', two('src/turret.js'), 3, '    return null;')), /changing the same in another copy: d1.*Turret\.fire/, 'finished, but not merged yet');
  assert.equal(context(edit(p, 'd2', two('src/turret.js'), 3, '    return 0;')), '', 'said once');
  assert.match(context(p.hook('UserPromptSubmit', { prompt: 'go on' })), /d2 and d1 are both changing src\/turret\.js#Turret\.fire, each in a copy/);
  start(p, 'd3', 'src/store.js'); p.run('git', ['worktree', 'remove', '--force', '.claude/worktrees/one']);
  const last = context(edit(p, 'd3', p.at('src/turret.js'), 3, '    return 3;')); assert.match(last, /another copy: d2/); assert.doesNotMatch(last, /d1/, 'a copy that is gone holds nothing');
  assert.equal(p.errors(), '');
});
test('two new declarations in the same gap meet, in different gaps they don\'t, and one that was taken out counts too', (t) => {
  const p = setup(t, { git: true }), at = (n) => p.at(`.claude/worktrees/${n}/src/turret.js`), copy = (n) => p.run('git', ['worktree', 'add', '-q', `.claude/worktrees/${n}`, '-b', n]);
  const write = (id, n, from, lines, text) => { p.put(`.claude/worktrees/${n}/src/turret.js`, text); return context(p.hook('PostToolUse', { tool_name: 'Edit', agent_id: id, agent_type: 'worker', tool_input: { file_path: at(n) }, tool_response: { originalFile: GUN, structuredPatch: [{ oldStart: from, newStart: from, oldLines: 1, newLines: 1, lines }] } })); };
  for (const [i, n] of ['one', 'two', 'three', 'four'].entries()) { start(p, `g${i}`, 'nothing'); copy(n); }
  const put = (line, add) => { const l = GUN.split('\n'); l.splice(line, 0, ...add); return l.join('\n'); }, cool = ['', '  cool() {', '    return 0;', '  }'], jam = ['', '  jam() {', '    return 9;', '  }'];
  assert.equal(write('g0', 'one', 7, [' ', ...cool.map((x) => `+${x}`)].slice(1), put(7, cool)), '');
  assert.match(write('g1', 'two', 7, jam.map((x) => `+${x}`), put(7, jam)), /another copy: g0/, 'both after heat, at the end');
  assert.equal(write('g2', 'three', 2, ['+  // a word', '+  // more'], put(1, ['  // a word', '  // more'])), '', 'at the top of the class');
  const l = GUN.split('\n'); assert.match(write('g3', 'four', 5, l.slice(4, 7).map((x) => `-${x}`), [...l.slice(0, 4), ...l.slice(7)].join('\n')), /Turret\.heat/, 'heat is gone here, and others work right beside it');
  assert.equal(p.errors(), '');
});
test('a part that was given to somebody else is named to whoever touches it, a file without declarations never stops anybody', (t) => {
  const p = setup(t); start(p, 'e1', 'src/turret.js#fire'); start(p, 'e2', 'src/store.js, list.txt');
  assert.match(context(edit(p, 'e2', p.at('src/turret.js'), 3, '    return 5;')), /given to somebody else: e1.*say in your report/);
  assert.equal(context(edit(p, 'e1', p.at('list.txt'), 1, 'two')), '');
  assert.equal(p.errors(), '');
});
test('the ground can be asked before a brief is written, and new work for somebody who is there already counts too', (t) => {
  const p = setup(t); assert.match(`${p.ask('ground')}`, /Nobody holds any ground/); start(p, 'f1', 'src/turret.js#fire'); start(p, 'f2', 'src/store.js');
  assert.match(`${p.ask('ground src/turret.js')}`, /Not free:\n.*f1/); assert.match(`${p.ask('ground src/turret.js#heat')}`, /Free\.\nIn the same files.*\n.*f1/);
  const more = () => refusal(p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: 'x1', tool_input: { to: 'f2', message: 'One more.\nChanges: src/turret.js#fire' } }));
  assert.match(more(), /f1/); assert.equal(more(), ''); assert.match(`${p.ask('ground')}`, /f2.*may change src\/turret\.js#fire/);
  assert.equal(p.errors(), '');
});
