// A brief that cites a bare file name is judged only when the name means one file. Several files of that name and no folder
// named: no judgement. A single file of that name with a wrong line is still refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

// A project like any other: the harness's own code is not part of its index.
const ELSEWHERE = { own: { agnostic: '/nowhere' } };
const bad = (p, text) => { const r = `${p.ask('check -', text)}`; return /^Nothing in it/.test(r) ? '' : r; };

test('a bare file name shared by several files is not judged against the wrong one', (t) => {
  const p = project(t, { 'src/a/Icons.xml': '<a>\n<name>first</name>\n</a>\n', 'src/b/Icons.xml': '<b>\n<name>second</name>\n</b>\n' }, ELSEWHERE);
  p.h(['index']);
  assert.equal(bad(p, 'The label is at Icons.xml:2 `<name>first</name>`.'), '', 'the first of the two is not the only one meant');
  assert.equal(bad(p, 'The label is at Icons.xml:2 `<name>second</name>`.'), '', 'nor is the second');
  assert.equal(bad(p, 'The label is at Icons.xml:9 `<name>second</name>`.'), '', 'and a line past the end is not judged either');
  assert.match(bad(p, 'The label is at src/b/Icons.xml:2 `<name>first</name>`.'), /does not contain `<name>first<\/name>`/, 'a folder named still decides');
});
test('a bare file name with one file of that name is still refused for a wrong line or quote', (t) => {
  const p = project(t, { 'src/only/Solo.xml': '<s>\n<name>solo</name>\n</s>\n' }, ELSEWHERE);
  p.h(['index']);
  assert.match(bad(p, 'The label is at Solo.xml:9.'), /Solo\.xml:9 does not exist: the file has \d+ lines/);
  assert.match(bad(p, 'The label is at Solo.xml:2 `<name>other</name>`.'), /Solo\.xml:2 does not contain `<name>other<\/name>`/);
  assert.equal(bad(p, 'The label is at Solo.xml:2 `<name>solo</name>`.'), '');
});
