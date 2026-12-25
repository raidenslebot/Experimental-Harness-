// Several processes at the same moment: nothing that one of them writes down is lost through another one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project } from './helper.mjs';

const run = (p, args) => new Promise((done) => { const c = spawn(process.execPath, args, { cwd: p.dir, env: { ...process.env, ...p.env } }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('exit', (code) => done({ code, out })); });
test('a note for tier 1 arrives once, also when it is written while others are handed over', async (t) => {
  const p = project(t), at = JSON.stringify(pathToFileURL(p.at('.harness/run/memo.mjs')).href), out = p.at('got'); fs.writeFileSync(out, '');
  const by = (code) => run(p, ['--input-type=module', '-e', `import fs from 'node:fs'; const { post, mail } = await import(${at}); ${code}`]);
  const writers = Promise.all([0, 1, 2].map((w) => by(`for (let i = 0; i < 100; i += 1) post('${w}-' + i);`))); let over = false; writers.then(() => { over = true; });
  const reader = () => by(`const end = Date.now() + 1500; while (Date.now() < end) { const t = mail(); if (t) fs.appendFileSync(${JSON.stringify(out)}, t + '\\n'); }`);
  while (!over) await Promise.all([reader(), reader()]); await reader();
  const got = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean); assert.equal(new Set(got).size, 300, 'none is missing'); assert.equal(got.length, 300, 'none comes twice');
});
test('attempts that are logged at the same moment keep a number and a state of their own', async (t) => {
  const p = project(t, { 'a.txt': 'a\n' }, { git: true }), [id] = /P-\w+/.exec(p.h(['try', 'start', 'the door sticks', '--target', 'opens', '--measure', 'push']));
  const said = await Promise.all([1, 2, 3, 4].map((i) => run(p, ['.harness/h.mjs', 'try', 'log', id, `change ${i}`, '--score', String(i), '--by', 'push', '--gaps', 'x']))); for (const r of said) assert.equal(r.code, 0, r.out);
  const tries = p.read('.harness/ledger/work.jsonl').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.t === 'try'); assert.deepEqual(tries.map((e) => e.n), [1, 2, 3, 4]);
  for (const e of tries) assert.equal(p.run('git', ['rev-parse', `refs/harness/${id}/${e.n}`]).trim(), e.snap);
});
test('a ref lock that another git process holds is waited out; an attempt whose state never gets its ref is refused, not logged', async (t) => {
  const p = project(t, { 'a.txt': 'a\n' }, { git: true }), [id] = /P-\w+/.exec(p.h(['try', 'start', 'the door sticks', '--target', 'opens', '--measure', 'push']));
  const attempt = (n) => run(p, ['.harness/h.mjs', 'try', 'log', id, `change ${n}`, '--score', String(n), '--by', 'push', '--gaps', 'x']);
  const lock = p.at(`.git/refs/harness/${id}/1.lock`); fs.mkdirSync(p.at(`.git/refs/harness/${id}`), { recursive: true }); fs.writeFileSync(lock, '');
  const freed = setTimeout(() => fs.rmSync(lock), 400); const first = await attempt(1); clearTimeout(freed);
  assert.equal(first.code, 0, first.out);
  const tries = () => p.read('.harness/ledger/work.jsonl').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.t === 'try');
  assert.equal(tries().length, 1); assert.equal(p.run('git', ['rev-parse', `refs/harness/${id}/1`]).trim(), tries()[0].snap, 'the first attempt has its ref');
  fs.writeFileSync(p.at(`.git/refs/harness/${id}/2.lock`), '');
  const stuck = await attempt(2); assert.notEqual(stuck.code, 0, 'a lock that never goes away must not log an attempt without its state');
  assert.match(stuck.out, /Could not keep the state/); assert.equal(tries().length, 1, 'the refused attempt is not in the ledger');
});
