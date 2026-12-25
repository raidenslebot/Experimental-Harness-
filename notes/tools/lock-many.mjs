// Several processes take the harness's own lock while they are killed from outside at any moment. Every holder writes signs of
// life into one log. Two were inside at once only when A came in, then B, and A still gave a sign of life after that.
//   node lock-many.mjs <checkout> [processes] [seconds] [mean life in ms]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
const me = fileURLToPath(import.meta.url), [root, n = '12', seconds = '20', life = '60', child] = process.argv.slice(2), dir = process.env.LOCK_DIR;
if (child) {
  const { lock } = await import(pathToFileURL(path.resolve(root, '.harness/core/store.mjs')));
  const log = fs.openSync(path.join(dir, 'log'), 'a'), say = (w, i) => fs.writeSync(log, `${w} ${process.pid}.${i}\n`), until = +child;
  for (let i = 0; Date.now() < until; i++) {
    const free = lock('x', { dir }); say('in', i);
    if (Math.random() < 0.15) { say('die', i); process.kill(process.pid, 'SIGKILL'); }
    for (let k = Math.floor(Math.random() * 6); k > 0; k--) say('on', i);
    // One number that everybody raises: a lost raise is a double entry too.
    const f = path.join(dir, 'n'); let v = 0; try { v = +fs.readFileSync(f, 'utf8'); } catch { /* first */ }
    fs.writeFileSync(`${f}.${process.pid}`, String(v + 1)); fs.renameSync(`${f}.${process.pid}`, f); say(`raised`, i);
    say('out', i); free();
  }
  process.exit(0);
}
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-')), until = Date.now() + seconds * 1000; let deaths = 0, shot = 0;
await Promise.all(Array.from({ length: +n }, () => new Promise((done) => {
  const go = () => { if (Date.now() >= until) { done(); return; }
    const c = spawn(process.execPath, [me, root, n, seconds, life, String(until)], { env: { ...process.env, LOCK_DIR: top }, stdio: ['ignore', 'ignore', 'inherit'] });
    const t = setTimeout(() => { shot++; c.kill('SIGKILL'); }, 45 - Math.log(Math.random()) * life);
    c.on('exit', (code) => { clearTimeout(t); if (code !== 0) deaths++; go(); }); };
  go();
})));
const rows = fs.readFileSync(path.join(top, 'log'), 'utf8').trim().split('\n').map((l) => l.split(' ')), began = new Map(), last = new Map();
rows.forEach(([w, id], i) => { if (w === 'in') began.set(id, i); last.set(id, i); });
let double = 0, prev = [];
for (const [id, i] of began) { prev = prev.filter((p) => last.get(p) > i); if (prev.length) double++; prev.push(id); }
const raised = rows.filter((r) => r[0] === 'raised').length, value = +fs.readFileSync(path.join(top, 'n'), 'utf8');
console.log(JSON.stringify({ root: path.basename(root), processes: +n, entries: began.size, deaths, 'killed from outside': shot, 'two inside at once': double, 'raises lost': Math.max(0, raised - value), left: fs.readdirSync(top).filter((f) => !/^(log|n(\.\d+)?)$/.test(f)) }));
fs.rmSync(top, { recursive: true, force: true });
