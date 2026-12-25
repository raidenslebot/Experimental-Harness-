// A conversation of any length is read in parts, each line once, and never twice in a row.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project, step } from './helper.mjs';

const code = (p, text) => { const r = p.run('node', ['--input-type=module', '-e', `process.env.HARNESS_HOME=${JSON.stringify(p.at('.harness'))};const t=await import(${JSON.stringify(pathToFileURL(p.at('.harness/core/transcript.mjs')).href)}),fs=await import('node:fs'),file=${JSON.stringify(p.transcript)};${text}`]); return JSON.parse(`${r}`.trim().split('\n').at(-1)); };
const wish = (i, more = {}) => ({ type: 'user', uuid: `u${i}`, timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: `wish ${i}: the door opens slowly` }, ...more });

test('lines longer than a part, a line still being written and what is added later', (t) => {
  const p = project(t), big = 'ä'.repeat(9e6), rows = [];
  for (let i = 0; i < 60; i += 1) rows.push(wish(i), step(`a${i}`, { input_tokens: 5, output_tokens: 5 }, [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: `make test ${i}` } }]), { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: i === 30 ? big : 'x'.repeat(400000) }] } });
  p.lines(p.transcript, rows); fs.appendFileSync(p.transcript, '{"type":"user","mess');
  const seen = code(p, `let n=0,last=0,at=0;for(const x of t.parts(file)){n+=x.text.split('\\n').filter(Boolean).length;at=x.next}console.log(JSON.stringify({n,rest:fs.statSync(file).size-at}))`);
  assert.deepEqual(seen, { n: 180, rest: 20 });
  const one = code(p, `const f=t.follow(file);console.log(JSON.stringify({steps:f.steps.size,calls:f.calls.length,ok:f.calls.every(c=>c.ok===true),prompt:f.prompt}))`);
  assert.deepEqual(one, { steps: 60, calls: 60, ok: true, prompt: 'wish 0: the door opens slowly' });
  fs.appendFileSync(p.transcript, 'age":{"role":"user","content":"late"}}\n'); p.lines(p.transcript, [step('late', { output_tokens: 1 }, [{ type: 'tool_use', id: 'late', name: 'Read', input: { file_path: 'a' } }])]);
  // Another process goes on where the first one stopped.
  const two = code(p, `const real=fs.default.readSync;let read=0;fs.default.readSync=(...a)=>{const n=real(...a);read+=n;return n};const f=t.follow(file);console.log(JSON.stringify({steps:f.steps.size,last:f.last.id,calls:f.calls.length,first:f.calls[0].input.command,little:read<2e6}))`);
  assert.deepEqual(two, { steps: 61, last: 'late', calls: 61, first: 'make test 0', little: true });
});
test('a long conversation is taken over whole, and its messages count once', (t) => {
  const p = project(t), rows = [];
  for (let i = 0; i < 40; i += 1) rows.push(wish(i), step(`a${i}`, { output_tokens: 5 }), { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'y'.repeat(900000) }] } });
  p.lines(p.transcript, rows);
  const told = JSON.stringify(p.pipe('UserPromptSubmit', { prompt: 'go on please' })); assert.match(told, /older than the harness/);
  p.pipe('Stop', { last_assistant_message: 'Done.' });
  const texts = p.read('.harness/ledger/human/messages.jsonl').trim().split('\n').map((l) => JSON.parse(l).text);
  for (let i = 0; i < 40; i += 1) assert.equal(texts.filter((x) => x === `wish ${i}: the door opens slowly`).length, 1, `wish ${i}`);
  assert.equal(p.errors(), '');
});
