// The manager seat text: a refused start is given on to a worker with room, and a message between leaders is only for what would otherwise go wrong now.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const seat = fs.readFileSync(fileURLToPath(new URL('../host/roles/manager.md', import.meta.url)), 'utf8');

test('New work always goes to a fresh worker with a complete brief. If the harness refuses your start for nesting, send `main` one line with the name and the path of the brief; tier 1 starts that worker.', () => {
  assert.match(seat, /New work always goes to a fresh worker with a complete brief\./);
  assert.match(seat, /If the harness refuses your start for nesting, write the brief to a file, send `main` one line with the name and the path of the brief, and rest\./);
  assert.doesNotMatch(seat, /say so in one line to `main` and rest/);
  assert.doesNotMatch(seat, /give the task by message to a worker of yours/);
  assert.doesNotMatch(seat, /Rest only when nobody of yours has room/);
  assert.doesNotMatch(seat, /still has room/);
});

test('between leaders a message is only for what the other one would otherwise do wrong right now, with no answer, thanks, notice or copy', () => {
  assert.match(seat, /Between leaders a message is only for what the other one would otherwise do wrong right now/);
  assert.match(seat, /No answer, no thanks, no notice, no copy\./);
  assert.match(seat, /they find it at their next step\./);
  assert.doesNotMatch(seat, /no thanks and no confirmations/);
});
