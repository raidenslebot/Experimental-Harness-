// The manager seat text: a refused start is given on to a worker with room, and a message between leaders is only for what would otherwise go wrong now.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const seat = fs.readFileSync(fileURLToPath(new URL('../host/roles/manager.md', import.meta.url)), 'utf8');

test('a refused start is not a reason to rest: the task goes by message to a worker with room, and rest comes only when nobody has room', () => {
  assert.match(seat, /If the harness refuses your start for nesting, do not rest: give the task by message to a worker of yours that has finished and still has room/);
  assert.match(seat, /Rest only when nobody of yours has room\./);
  assert.doesNotMatch(seat, /say so in one line to `main` and rest/);
});

test('between leaders a message is only for what the other one would otherwise do wrong right now, with no answer, thanks, notice or copy', () => {
  assert.match(seat, /Between leaders a message is only for what the other one would otherwise do wrong right now/);
  assert.match(seat, /No answer, no thanks, no notice, no copy\./);
  assert.match(seat, /they find it at their next step\./);
  assert.doesNotMatch(seat, /no thanks and no confirmations/);
});
