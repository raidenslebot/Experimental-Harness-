// The ground everything stands on: files that several processes share, patterns, and lines cut into arguments.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendLine, globRe, lock, readLines, sha, signature, splitLine } from '../core/util.mjs';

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
test('whoever is slow between looking and taking over does not take the lock from whoever was faster', async (t) => {
  const dir = folder(t), f = path.join(dir, 'x.lock'), at = (n) => path.join(dir, n), quiet = new Int32Array(new SharedArrayBuffer(4)), until = (n, most) => { for (let i = 0; i < most / 5 && !fs.existsSync(at(n)); i += 1) Atomics.wait(quiet, 0, 0, 5); return fs.existsSync(at(n)); };
  for (const look of [1, 2]) {
    fs.writeFileSync(f, '4194305 dead');
    const c = spawn(process.execPath, ['-e', `import(${JSON.stringify(UTIL)}).then(({ lock, sleep }) => { const fs = require('node:fs'), at = (n) => ${JSON.stringify(dir)} + '/' + n + ${look}; fs.writeFileSync(at('here'), ''); while (!fs.existsSync(at('go'))) sleep(2); const free = lock('x', { dir: ${JSON.stringify(dir)} }); fs.writeFileSync(at('inside'), ''); while (!fs.existsSync(at('end'))) sleep(2); free(); })`], { stdio: 'inherit' }), ended = new Promise((done) => { c.on('exit', done); }); t.after(() => c.kill('SIGKILL'));
    assert.ok(until(`here${look}`, 20000)); const really = fs.readFileSync; let n = 0;
    t.mock.method(fs, 'readFileSync', (file, ...more) => { const r = really(file, ...more); if (file === f && r === '4194305 dead' && (n += 1) === look) { fs.writeFileSync(at(`go${look}`), ''); until(`inside${look}`, 700); } return r; });
    let free = null; try { free = lock('x', { dir, wait: false }); } catch (e) { assert.match(e.message, /Another process is busy/); }
    assert.ok(!(free && fs.existsSync(at(`inside${look}`))), `both are inside, look ${look}`); t.mock.restoreAll(); free?.(); assert.ok(until(`inside${look}`, 20000), 'the other one gets its turn'); fs.writeFileSync(at(`end${look}`), ''); await ended;
  }
});
// Several processes take one lock and are killed while they hold it, while they take over and at any moment in between. Each
// one that is inside writes signs of life. Two were inside at once when one came in and another one still gave a sign after it.
test('however many die holding a lock, two are never inside at once, and nobody waits for a dead one', async (t) => {
  const dir = folder(t), log = path.join(dir, 'log'), cap = Date.now() + 60000; let deaths = 0;
  const code = (end) => `import(${JSON.stringify(UTIL)}).then(({ lock }) => { const fs = require('node:fs'), log = fs.openSync(${JSON.stringify(log)}, 'a'), say = (w) => fs.writeSync(log, w + ' ' + process.pid + '\\n'); process.stdout.write('here');
    while (Date.now() < ${end}) { const free = lock('x', { dir: ${JSON.stringify(dir)} }); say('in'); if (Math.random() < 0.2) process.kill(process.pid, 'SIGKILL'); for (let i = 0; i < 3; i += 1) say('on'); say('out'); free(); } })`;
  await Promise.all(Array.from({ length: 8 }, () => new Promise((done) => {
    const go = () => { if (deaths > 10 || Date.now() >= cap) { done(); return; } const c = spawn(process.execPath, ['-e', code(Date.now() + 1500)], { stdio: ['ignore', 'pipe', 'inherit'] }); let shot = null; c.stdout.once('data', () => { shot = setTimeout(() => c.kill('SIGKILL'), Math.random() * 200); }); c.on('exit', (n) => { clearTimeout(shot); if (n !== 0) deaths += 1; go(); }); };
    go();
  })));
  const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' ')), entries = rows.filter(([w]) => w === 'in').length; let inside = '';
  rows.forEach(([w, who], i) => { if (w === 'in') inside = who; else assert.equal(who, inside, `line ${i}: ${who} is still inside after ${inside} came in`); });
  assert.ok(deaths > 10 && entries > 20, `${entries} entries, ${deaths} deaths`);
});
test('neither the clock, nor a number from elsewhere, nor a folder that takes nothing holds anybody up or lets two in', (t) => {
  const dir = folder(t), f = path.join(dir, 'x.lock'), at = (s) => fs.utimesSync(f, Date.now() / 1000 + s, Date.now() / 1000 + s), took = (o) => { const from = performance.now(); lock('x', { dir, ...o })(); return performance.now() - from; };
  fs.writeFileSync(f, ''); at(86400 * 365); assert.ok(took() < 3000, 'left behind while the clock was a year ahead');
  // The clock jumps ahead while somebody holds it: they get a moment to finish.
  fs.writeFileSync(f, `${process.ppid} other`); at(-3600); assert.ok(took() >= 400);
  fs.writeFileSync(f, '4194305 other elsewhere'); assert.throws(() => took({ wait: false }), /Another process is busy/, 'nobody has that number here, but it was given elsewhere'); fs.rmSync(f);
  // Whoever dies while they take over holds nobody up either.
  fs.writeFileSync(f, '4194305 dead'); const id = `4194305 dead ${signature(f)}`; fs.writeFileSync(path.join(dir, `turn-${sha(`${f} ${id}`)}.lock`), '4194304 dead'); assert.ok(took() < 300);
  assert.deepEqual(fs.readdirSync(dir), []);
  t.mock.method(fs, 'openSync', () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); }); assert.throws(() => took(), /EPERM/, 'waiting for a folder that takes nothing would never end'); t.mock.restoreAll();
  t.mock.method(fs, 'writeSync', () => { throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); }); assert.throws(() => took(), /ENOSPC/); t.mock.restoreAll(); assert.deepEqual(fs.readdirSync(dir), [], 'a full disk leaves no empty lock behind');
});
test('patterns match names as they are written', () => {
  for (const [glob, yes, no] of [['**/*.js', 'a/b/c.js', 'a.ts'], ['src/*.js', 'src/a.js', 'src/b/a.js'], ['x/{a,b}/**', 'x/b/c/d', 'x/c/d'], ['**/lib{,/**}', 'q/lib', 'q/library'], ['Foo, Bar/*.xml', 'Foo, Bar/a.xml', 'Foo'], ['[1.6] Mod (new)/*', '[1.6] Mod (new)/x', '1/x'], ['a}b{c', 'a}b{c', 'abc'], ['a?c', 'abc', 'a/c']]) {
    assert.ok(globRe(glob).test(yes), `${glob} fits ${yes}`); assert.ok(!globRe(glob).test(no), `${glob} does not fit ${no}`);
  }
});
test('a line is cut the way a shell does it', () => {
  for (const [line, parts] of [['find  a.b --in src', ['find', 'a.b', '--in', 'src']], ['learn "say \\"hi\\" now" --id x', ['learn', 'say "hi" now', '--id', 'x']], ["why it's 'a b' c", ['why', "it's", 'a b', 'c']], ['map "C:\\Some Folder\\" --budget 100', ['map', 'C:\\Some Folder\\', '--budget', '100']], ['show C:\\a\\b.cs:12', ['show', 'C:\\a\\b.cs:12']], ['now ""', ['now', '']]]) assert.deepEqual(splitLine(line), parts);
});
test('a log is read whole, however long it is and wherever a piece of it ends', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-long-')), file = path.join(dir, 'log.jsonl'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Lines of a few MB with letters of two bytes, and one that is longer than a piece.
  const long = (n, mb) => `${JSON.stringify({ n, text: 'ü'.repeat(mb * 5e5) })}\n`; for (let n = 0; n < 24; n += 1) fs.appendFileSync(file, long(n, n === 11 ? 70 : 3)); fs.appendFileSync(file, '{"n":24,"te');
  const rows = readLines(file); assert.deepEqual(rows.map((r) => r.n), Array.from({ length: 24 }, (_, i) => i)); assert.ok(rows.every((r) => /^ü+$/.test(r.text))); assert.equal(rows[11].text.length, 35e6);
  fs.appendFileSync(file, 'xt":"end"}\n{"n":25}'); assert.deepEqual(readLines(file).slice(24).map((r) => r.n), [24, 25]);
});
