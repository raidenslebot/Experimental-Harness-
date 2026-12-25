// What comes back after a condensing: the app's copies of the lead's chat stay out, reports come as lines, and only tier 1 gets the human's record.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { follow } from '../core/transcript.mjs';
import { sheet } from '../lead/handover.mjs';
import { context, project, VALUES } from './helper.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refill-'));
let files = 0;
// The record of one mind, one JSON line each, as the app writes it. What the app copies in is kept only for a mind's own record.
function record(lines) {
  const folder = path.join(dir, 'subagents');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `agent-${(files += 1)}.jsonl`);
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  return file;
}
const at = (i) => new Date(Date.UTC(2026, 11, 25, 9, 0, i)).toISOString();
const asked = (text, i) => ({ type: 'user', timestamp: at(i), message: { role: 'user', content: text } });
const told = (text, i, extra = {}) => ({ type: 'attachment', timestamp: at(i), attachment: { type: 'queued_command', prompt: text, ...extra } });
const condensed = (i) => ({ type: 'system', subtype: 'compact_boundary', timestamp: at(i) });
// A report of one worker, long as reports are: a first line, the verdict, and a good deal of detail.
const report = (n) => `<agent-message from="worker-${n}">\nDONE: report ${n} is in.\n${'Detail of the check, line after line. '.repeat(60)}\n</agent-message>`;

test('a copy the app marks forwardedIntent never comes back, and the mind\'s own words do', (t) => {
  const file = record([asked('Build the shelf.', 1), told('A copy of the lead\'s chat, forwarded.', 2, { forwardedIntent: true }), told('Use the oak, not the pine.', 3)]);
  const heard = follow(file).heard.map((m) => m.text);
  assert.deepEqual(heard, ['Use the oak, not the pine.'], 'only the words said to them are kept');
  assert.doesNotMatch(sheet(file), /forwarded/, 'and the sheet does not give the copy back either');
  t.diagnostic(heard.join(' | '));
});

test('twenty long reports come back as twenty lines', () => {
  const lines = [asked('Check the whole wall.', 1)];
  for (let n = 1; n <= 20; n += 1) lines.push(told(report(n), n + 1));
  const out = sheet(record(lines)), listed = out.split('\n').filter((l) => /^- \d{4}-\d\d-\d\d \d\d:\d\d worker-\d+: /.test(l));
  assert.equal(listed.length, 20, out.slice(0, 400));
  assert.match(out, /worker-20: DONE: report 20 is in\./);
  assert.ok(out.length < 20 * 300, `${out.length} characters`);
});

test('after a condensing a mind other than tier 1 gets no record of the human, and tier 1 gets it', (t) => {
  const p = project(t), say = (x) => p.hook('UserPromptSubmit', { prompt: x });
  say('Never paint the cellar.');
  const top = context(p.hook('SessionStart', { source: 'compact' }));
  assert.match(top, /Never paint the cellar\./, 'tier 1 keeps the words of the human');
  const worker = context(p.hook('SessionStart', { source: 'compact', agent_id: 'w1', agent_type: 'worker' }));
  assert.doesNotMatch(worker, /Never paint the cellar\./, 'a worker does not get the record');
  assert.equal(p.errors(), '');
});

test('after a condensing the sheet of a long-lived manager stays under a tenth of its window', () => {
  const lines = [asked('Plan the whole village.', 1), told('Keep the wells on the north side.', 2)];
  for (let n = 1; n <= 300; n += 1) lines.push(told(report(n), n + 2), { type: 'attachment', timestamp: at(n + 2), attachment: { type: 'queued_command', prompt: 'Look at it again.', forwardedIntent: true } });
  lines.push(condensed(400), told('Go on with the roof.', 401));
  const out = sheet(record(lines)), window = VALUES['compact.manager'], tokens = Math.ceil(out.length / 4);
  assert.ok(tokens < window / 10, `${tokens} tokens of a window of ${window}`);
  assert.match(out, /Keep the wells on the north side\./, 'an order from above is still whole');
  assert.match(out, /Go on with the roof\./, 'and so is the newest one');
});
