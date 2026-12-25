// The ground everything stands on: files that several processes share, patterns, and lines cut into arguments.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendLine, globRe, lock, readLines, splitLine } from '../core/util.mjs';

const UTIL = pathToFileURL(path.join(import.meta.dirname, '..', 'core', 'util.mjs')).href;
const folder = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'h-core-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('a file that only grows is read whole every time, whatever happens to it', (t) => {
  const f = path.join(folder(t), 'x.jsonl'), n = () => readLines(f).map((r) => r.n).join();
  assert.equal(n(), '');
  fs.writeFileSync(f, '{"n":1}\n{"n":2}'); assert.equal(n(), '1,2'); assert.equal(n(), '1,2', 'the last line counts without its line end, the second time too');
  fs.appendFileSync(f, '\n{"n":3}\nnot json\n{"n":'); assert.equal(n(), '1,2,3', 'half a line and a damaged one are left out');
  fs.appendFileSync(f, '4}\n'); assert.equal(n(), '1,2,3,4'); appendLine(f, { n: 5 }); assert.equal(n(), '1,2,3,4,5');
  fs.writeFileSync(f, '{"n":9}\n{"n":8}\n{"n":7}\n{"n":6}\n{"n":5}\n{"n":4}\n'); assert.equal(n(), '9,8,7,6,5,4', 'another file under the same name');
  fs.writeFileSync(f, '{"n":1}'); assert.equal(n(), '1'); appendLine(f, { n: 2, x: '}{' }); assert.equal(n(), '1,2', 'two rows on one line are both there');
  fs.rmSync(f); assert.equal(n(), '');
});
test('a lock belongs to one at a time, and nobody waits for the dead', async (t) => {
  const dir = folder(t), f = path.join(dir, 'x.lock'), other = `${process.ppid} other`, old = (s) => fs.utimesSync(f, Date.now() / 1000 - s, Date.now() / 1000 - s);
  const free = (wait) => { try { lock('x', { wait, dir })(); return true; } catch { return false; } };
  const mine = lock('x', { dir }); assert.throws(() => lock('x', { dir }), /already under way/); mine(); assert.equal(fs.existsSync(f), false);
  fs.writeFileSync(f, other); assert.equal(free(false), false);
  old(60); assert.equal(free(false), false, 'long work may take a while'); old(3600); assert.equal(free(false), true, 'but not an hour');
  fs.writeFileSync(f, other); old(60); assert.equal(free(true), true, 'short work never takes a minute');
  fs.writeFileSync(f, ''); old(60); assert.equal(free(true), true, 'a lock that says nothing was left behind');
  const late = lock('x', { dir }); fs.writeFileSync(f, other); late(); assert.equal(fs.readFileSync(f, 'utf8'), other, 'what somebody else holds by now stays');
  const n = path.join(dir, 'n'); fs.writeFileSync(n, '0');
  const code = `import(${JSON.stringify(UTIL)}).then(({ withLock }) => { const fs = require('node:fs'), f = ${JSON.stringify(n)}; for (let i = 0; i < 25; i += 1) withLock('n', () => fs.writeFileSync(f, String(+fs.readFileSync(f, 'utf8') + 1)), { dir: ${JSON.stringify(dir)} }); })`;
  await Promise.all(Array.from({ length: 6 }, () => new Promise((done) => { spawn(process.execPath, ['-e', code], { stdio: 'inherit' }).on('exit', done); })));
  assert.equal(fs.readFileSync(n, 'utf8'), '150');
});
test('patterns match names as they are written', () => {
  for (const [glob, yes, no] of [['**/*.js', 'a/b/c.js', 'a.ts'], ['src/*.js', 'src/a.js', 'src/b/a.js'], ['x/{a,b}/**', 'x/b/c/d', 'x/c/d'], ['**/lib{,/**}', 'q/lib', 'q/library'], ['Foo, Bar/*.xml', 'Foo, Bar/a.xml', 'Foo'], ['[1.6] Mod (new)/*', '[1.6] Mod (new)/x', '1/x'], ['a}b{c', 'a}b{c', 'abc'], ['a?c', 'abc', 'a/c']]) {
    assert.ok(globRe(glob).test(yes), `${glob} fits ${yes}`); assert.ok(!globRe(glob).test(no), `${glob} does not fit ${no}`);
  }
});
test('a line is cut the way a shell does it', () => {
  for (const [line, parts] of [['find  a.b --in src', ['find', 'a.b', '--in', 'src']], ['learn "say \\"hi\\" now" --id x', ['learn', 'say "hi" now', '--id', 'x']], ["why it's 'a b' c", ['why', "it's", 'a b', 'c']], ['map "C:\\Some Folder\\" --budget 100', ['map', 'C:\\Some Folder\\', '--budget', '100']], ['show C:\\a\\b.cs:12', ['show', 'C:\\a\\b.cs:12']], ['now ""', ['now', '']]]) assert.deepEqual(splitLine(line), parts);
});
