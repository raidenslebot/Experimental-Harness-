// Notes for tier 1: some processes write them while others hand them over. Each one has to arrive once.
import { spawn } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url'; import { make, clean, say } from './kit.mjs';
const p = make(), url = pathToFileURL(p.at('.harness/run/memo.mjs')).href, per = 400, out = p.at('got');
const run = (code) => new Promise((d) => spawn(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; const { post, mail } = await import(${JSON.stringify(url)}); ${code}`], { stdio: 'inherit' }).on('exit', d));
fs.writeFileSync(out, '');
const writers = Array.from({ length: 4 }, (_, w) => run(`for (let i = 0; i < ${per}; i++) post('note ${w}-' + i);`));
const readers = Array.from({ length: 3 }, () => run(`const end = Date.now() + 4000; while (Date.now() < end) { const t = mail(); if (t) fs.appendFileSync(${JSON.stringify(out)}, t + '\\n'); }`));
await Promise.all([...writers, ...readers]); const got = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean), one = new Set(got);
say('notes for tier 1', one.size === 4 * per && got.length === one.size, `${4 * per} written, ${4 * per - one.size} never arrived, ${got.length - one.size} arrived twice`); await clean();
