// The watch notice names what has nobody on it: a standing line of work with no live mind on it, and a fault noted as mendable
// now whose mind has stopped. Silent when nothing is declared, when the line is staffed, and when the fault is not mendable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { staffing } from '../lead/minds.mjs';

const row = (id, task, stopped, trouble = []) => ({ id, task, stopped, trouble });

test('a standing line with no live mind on it is named; a staffed one is silent', () => {
  const rows = [row('a', 'write the usage notes', 0)];
  assert.deepEqual(staffing(rows, ['usage notes', 'index repair']).open, ['index repair']);
  assert.deepEqual(staffing(rows, ['usage notes']).open, []);
});

test('a stopped mind does not staff its line: the line is open again', () => {
  const rows = [row('a', 'usage notes', 1234)];
  assert.deepEqual(staffing(rows, ['usage notes']).open, ['usage notes']);
});

test('nothing declared means nothing is named', () => {
  assert.deepEqual(staffing([row('a', '', 0)], []), { open: [], faults: [] });
  assert.deepEqual(staffing([row('a', '', 0)]), { open: [], faults: [] });
});

test('a mendable fault whose mind has stopped is named, oldest first; a live mind or a non-mendable fault is silent', () => {
  const rows = [
    row('b', '', 5, [{ t: 300, text: 'second', mend: true }]),
    row('a', '', 5, [{ t: 100, text: 'first', mend: true }, { t: 150, text: 'not mendable' }]),
    row('c', '', 0, [{ t: 50, text: 'live mind', mend: true }]),
  ];
  assert.deepEqual(staffing(rows).faults.map((f) => f.text), ['first', 'second']);
});

test('watch wires the new notice in, before the pace line', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../lead/minds.mjs', import.meta.url)), 'utf8');
  assert.match(src, /staffing\(look\(\), standingLines\(\)\)/);
  assert.ok(src.indexOf('staffing(look(), standingLines())') < src.indexOf('const p = plan()'));
});
