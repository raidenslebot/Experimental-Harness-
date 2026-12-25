// Which files of a project the index covers, and how they are written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { project as whole } from './helper.mjs';

// A project whose index holds its own files only.
const project = (t, files, more = {}) => whole(t, files, { own: { index: { exclude: ['.harness/**'] } }, ...more });

test('every file with text is read, whatever its name', (t) => {
  const p = project(t, { Makefile: 'flood:\n\tpump --all\n', '.pumprc': 'flood = 1\n', 'conf/plant.service': 'ExecStart=flood\n', 'docs/guide.rst': 'How to flood it.\n', 'data/pic.dat': Buffer.from([1, 0, 102, 108, 111, 111, 100, 0]) });
  p.h(['index']);
  const out = `${p.h(['uses', 'flood'])}`;
  assert.match(out, /^4 lines in 4 files/); for (const f of ['Makefile', '.pumprc', 'conf/plant.service', 'docs/guide.rst']) assert.ok(out.includes(`${f}\n`), f);
});
test('files in UTF-16 and in the alphabets of older days are found and shown like any other', (t) => {
  const p = project(t, { 'old.c': Buffer.from('/* Zufluß */\nint zufluß_größe(void) {\n  return 1;\n}\nint drain(void) { return 0; }\n', 'latin1'), 'wide.ini': Buffer.from('\uFEFF[Pumpe]\r\nname=Zufluß\r\n', 'utf16le') });
  p.h(['index']);
  const out = `${p.h(['uses', 'Zufluß'])}`;
  assert.match(out, /^2 lines in 2 files/, 'and no other word that holds it'); assert.match(out, /1: \/\* Zufluß \*\//); assert.match(out, /2: name=Zufluß/);
  assert.match(`${p.h(['find', 'Pumpe'])}`, /section Pumpe {2}wide\.ini:1/); assert.match(`${p.h(['show', 'wide.ini:2'])}`, /name=Zufluß/); assert.match(`${p.h(['find', 'drain'])}`, /old\.c:5/);
});
test('a link counts by its name, and a loop of links ends', (t) => {
  const p = project(t, { 'real/tank.c': 'int tank;\n' });
  try { fs.symlinkSync(p.at('real/tank.c'), p.at('alias.c')); fs.symlinkSync(p.dir, p.at('real/loop'), 'junction'); } catch { return t.skip('links are not allowed here'); }
  p.h(['index']);
  assert.match(`${p.h(['path', 'alias.c'])}`, /^alias\.c$/m); assert.match(`${p.h(['uses', 'tank'])}`, /^1 line in 1 file\n/); assert.doesNotMatch(`${p.h(['path', 'tank.c'])}`, /loop/);
});
