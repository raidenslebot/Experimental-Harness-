// How long managers stood still: a start keeps its starter until the slowest worker has ended, and the others lie unread.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { project, step, result } from './helper.mjs';

const MIN = 6e4;
// The folder the app keeps this project's conversations in, as the harness is told about it.
const registered = (p) => p.put('.harness/state/transcripts.jsonl', JSON.stringify({ dir: path.join(p.app, 'projects', 'p'), session: 'p' }) + '\n');
// Times as the app writes them, counted from one moment.
const T0 = Date.parse('2026-12-25T07:00:00Z');
const at = (minutes) => new Date(T0 + minutes * MIN).toISOString();
const start = (id, when, ...uses) => step(id, { output_tokens: 5 }, uses.map((u) => ({ type: 'tool_use', id: u, name: 'Agent', input: { description: u, prompt: 'work' } })), at(when));
const answer = (use, when) => ({ ...result(use, 'done'), timestamp: at(when) });

test('managers held by a start show the hours they stood still, and the finished work that lay unread', (t) => {
  const p = project(t);
  registered(p);
  // Two workers started together: one answers after 10 minutes, the other after 30. The manager waits 30; 20 of it is unread.
  // A second, single start holds the manager 10 minutes more.
  p.lines(p.transcript, [
    start('m1', 0, 'w1', 'w2'), answer('w1', 10), answer('w2', 30),
    start('m2', 40, 'w3'), answer('w3', 50),
  ]);
  const out = `${p.h(['stats'])}`;
  assert.match(out, /Managers held by their starts: 0\.7 h from 3 answered starts; finished work lay unread for 0\.3 h/, out);
});

test('without any start that was answered the held time is unknown, never zero', (t) => {
  const p = project(t);
  registered(p);
  p.lines(p.transcript, [step('m1', { output_tokens: 5 }, [{ type: 'text', text: 'nothing started' }], at(0))]);
  const out = `${p.h(['stats'])}`;
  assert.match(out, /Managers held by their starts: unknown/, out);
  assert.doesNotMatch(out, /held by their starts: 0 h/);
});
