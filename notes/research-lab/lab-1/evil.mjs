// Branches that took the main line in: where git merged without a conflict and a hand still had to change something.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
const r = process.argv[2], dir = `/home/user/repos/${r}`, git = (a, input) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1e9, input }).stdout
const main = new Set(git(['log', '--first-parent', '--format=%H']).trim().split('\n')), shallow = new Set(fs.readFileSync(`${dir}/.git/shallow`, 'utf8').trim().split('\n'))
const m = git(['log', '--merges', '--format=%H %P']).trim().split('\n').map((l) => l.split(' ')).filter((p) => p.length === 3 && main.has(p[2]) && !main.has(p[0]) && spawnSync('git', ['-C', dir, 'merge-base', p[1], p[2]], { encoding: 'utf8' }).stdout.trim().length === 40)
const raw = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', '--stdin'], m.map((p) => `${p[1]} ${p[2]}`).join('\n') + '\n').split('\0'), trees = new Map(git(['log', '--merges', '--format=%H %T']).trim().split('\n').map((l) => l.split(' ')))
let k = 0, conf = 0; const evil = []
for (const p of m) { const st = raw[k++].trim(), t = raw[k++]; while (raw[k]) k += 1; k += 1; if (st === '0') conf += 1; else if (t.trim() !== trees.get(p[0])) evil.push(`${p[0]} ${t.trim()}`) }
console.log(r, 'branches took main', m.length, 'conflict in the text', conf, 'merged clean but changed by hand', evil.length); fs.writeFileSync(`/home/user/data/${r}.evil`, evil.join('\n') + '\n')
