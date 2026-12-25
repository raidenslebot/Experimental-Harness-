// The pace line said step after step with nothing changing it: from the third step a line asks for the decision, and it stays in
// view until the pace line changes. A changed or empty pace line starts the count again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { repeated } from '../run/systems/pace.mjs';

const step = (prev, text) => repeated(prev, text);

test('the same pace line for three steps asks for a decision, and keeps asking until it changes', () => {
  let s = { text: '', n: 0 }, notes = [];
  for (let i = 0; i < 5; i += 1) { const r = step(s, 'Weekly limit 40% used.'); s = r.state; notes.push(r.note); }
  assert.deepEqual(notes.map((n) => (n ? 'ask' : '')), ['', '', 'ask', 'ask', 'ask']);
  const changed = step(s, 'Weekly limit 41% used.');
  assert.equal(changed.note, '');
  assert.equal(changed.state.n, 1);
});

test('a quiet pace (no line) is silent and starts the count again', () => {
  let s = { text: '', n: 0 };
  for (let i = 0; i < 2; i += 1) s = step(s, 'Weekly limit 40% used.').state;
  const quiet = step(s, '');
  assert.deepEqual(quiet, { state: { text: '', n: 0 }, note: '' });
  assert.equal(step(quiet.state, 'Weekly limit 40% used.').note, '');
});

test('the decision line names the way to decide, and the pace line itself is still the one said', () => {
  let s = { text: '', n: 0 };
  let r; for (let i = 0; i < 3; i += 1) { r = step(s, 'x'); s = r.state; }
  assert.match(r.note, /h values set/);
  assert.match(r.note, /h usage set <percent> --resets <time>/);
});

test('pace.mjs keeps the pace line in every step and adds the decision line after it', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../run/systems/pace.mjs', import.meta.url)), 'utf8');
  assert.match(src, /e\.notes\.unshift\(text\);/);
  assert.match(src, /if \(r\.note\) e\.notes\.unshift\(r\.note\);/);
});
