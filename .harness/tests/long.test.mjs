// A conversation of any length: nothing of it is lost, and what lies far back is not read again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { events, linesFrom, placeOf } from '../core/transcript.mjs';
import { asked, context, project, step } from './helper.mjs';

const folder = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'h-long-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const rows = (p) => p.read('.harness/ledger/human/messages.jsonl').trim().split('\n').map((l) => JSON.parse(l));
const ago = (minutes) => new Date(Date.now() - minutes * 6e4).toISOString();
const gap = (file, bytes) => { fs.truncateSync(file, fs.statSync(file).size + bytes); fs.appendFileSync(file, '\n'); };

test('a conversation larger than any text the program can hold is taken over whole', (t) => {
  const p = project(t);
  p.lines(p.transcript, [asked('make the door blue', ago(900)), step('a', { output_tokens: 5 }, [{ type: 'tool_use', id: 'c1', name: 'Edit', input: { file_path: p.at('door.js') } }], ago(899)), asked('go on', ago(800)), asked('go on', ago(799.5))]);
  gap(p.transcript, 6e8);
  p.lines(p.transcript, [asked('oil the hinge', ago(20)), step('b', { output_tokens: 5 }, [], ago(19)), asked('carry on', ago(0))]); fs.appendFileSync(p.transcript, '{"type":"user","mess');
  const told = context(p.pipe('UserPromptSubmit', { prompt: 'carry on' }));
  assert.match(told, /older than the harness/); assert.match(told, /door\.js/); assert.equal(p.errors(), '');
  assert.deepEqual(rows(p).map((m) => m.text), ['make the door blue', 'go on', 'go on', 'oil the hinge', 'carry on'], 'in order, the same words twice, and what is said now only once');
  assert.deepEqual(rows(p).map((m) => m.source), ['import', 'import', 'import', 'import', 'live']);
  // The line that was still being written is read once it is whole.
  fs.appendFileSync(p.transcript, `age":{"role":"user","content":"and red"},"timestamp":"${ago(0)}"}\n`);
  for (let i = 0; i < 4; i += 1) p.pipe('Stop', { last_assistant_message: 'Done.' });
  assert.deepEqual(rows(p).map((m) => m.text).slice(-2), ['carry on', 'and red']);
});
test('a second takeover adds nothing', (t) => {
  const p = project(t);
  p.lines(p.transcript, [asked('make the door blue', ago(900)), step('a', { output_tokens: 5 }), asked('go on', ago(800)), asked('go on', ago(799.5))]);
  p.pipe('SessionStart', { source: 'resume' }); assert.equal(rows(p).length, 3);
  fs.rmSync(p.at('.harness/state/conversations'), { recursive: true }); p.pipe('SessionStart', { source: 'resume' }); assert.equal(rows(p).length, 3);
});
test('lines come out whole, wherever the pieces end', (t) => {
  const f = path.join(folder(t), 'a.jsonl'), all = ['ä', '✓'.repeat(3e6), '', 'x'.repeat(4194303), 'é'.repeat(2097152), 'last'];
  fs.writeFileSync(f, `${all.join('\n')}\nnot finished`);
  const at = {}; assert.deepEqual([...linesFrom(f, at)].map((l) => l.length), all.filter(Boolean).map((l) => l.length)); assert.equal(at.next, fs.statSync(f).size - 'not finished'.length);
  assert.ok([...linesFrom(f)][1] === all[1], 'no letter is torn apart');
  const once = {}; for (const l of linesFrom(f, once)) { assert.equal(l, 'ä'); break; } assert.equal(once.next, 3, 'whoever stops early knows where they are');
  const more = { from: at.next }; assert.deepEqual([...linesFrom(f, more)], []); assert.equal(more.next, at.next);
  const gone = { from: 7 }; assert.deepEqual([...linesFrom(path.join(path.dirname(f), 'none'), gone)], []); assert.equal(gone.next, 7);
});
test('what happened since a moment is found without reading what came before', (t) => {
  const f = path.join(folder(t), 'a.jsonl'), begin = Date.parse('2026-01-01T00:00:00Z'), pad = 'x'.repeat(20000), fd = fs.openSync(f, 'w');
  for (let i = 0; i < 1500; i += 1) fs.writeSync(fd, `${JSON.stringify({ n: i, pad, ...(i % 5 ? { timestamp: new Date(begin + i * 6e4).toISOString() } : {}) })}\n`);
  fs.closeSync(fd);
  for (const minute of [0, 1, 400, 1111, 1499, 5000]) {
    const since = begin + minute * 6e4, from = placeOf(f, since), later = (at) => [...events(f, at)].filter((e) => Date.parse(e.timestamp) >= since).map((e) => e.n);
    assert.deepEqual(later({ from }), later({}), `since minute ${minute}`); if (minute === 1111) assert.ok(from > 1.5e7, 'most of it is passed over');
  }
  assert.equal(placeOf(path.join(path.dirname(f), 'none'), begin), 0);
});
test('a long conversation is not read again by the next process', (t) => {
  const p = project(t), edit = (n) => step(`s${n}`, { output_tokens: 1 }, [{ type: 'tool_use', id: `c${n}`, name: 'Edit', input: { file_path: p.at(`f${n}.js`), new_string: 'x'.repeat(30000) } }]), done = (n) => ({ type: 'user', timestamp: ago(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${n}`, content: 'ok' }] } });
  p.pipe('SessionStart', { source: 'startup' });
  p.lines(p.transcript, Array.from({ length: 300 }, (_, n) => [edit(n), done(n)]).flat());
  p.pipe('Stop', { last_assistant_message: 'Done.' });
  // The beginning becomes unreadable: whoever starts there again finds less.
  const fd = fs.openSync(p.transcript, 'r+'); fs.writeSync(fd, Buffer.alloc(4e6, 32), 0, 4e6, 0); fs.closeSync(fd);
  p.lines(p.transcript, [edit(300), done(300)]); p.pipe('Stop', { last_assistant_message: 'Done.' });
  const edits = JSON.parse(p.read('.harness/state/journal.json')).edits; assert.equal(edits.length, 20); assert.equal(edits.at(-1), 'f300.js');
  const [memo] = fs.readdirSync(p.at('.harness/state/followed')); assert.ok(fs.statSync(p.at('.harness/state/followed', memo)).size < 2e5, 'what was written into the files is not kept');
  assert.equal(JSON.parse(p.read(`.harness/state/followed/${memo}`)).calls.length, 300);
  // Another conversation under the same name is not mistaken for it.
  fs.writeFileSync(p.transcript, ''); p.lines(p.transcript, Array.from({ length: 400 }, (_, n) => [edit(1000 + n), done(1000 + n)]).flat()); p.pipe('Stop', { last_assistant_message: 'Done.' });
  assert.equal(JSON.parse(p.read('.harness/state/journal.json')).edits[0], 'f1380.js');
});
