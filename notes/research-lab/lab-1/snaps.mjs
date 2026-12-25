// Lays out a public project as it stood at several moments, each with the harness and its index.  usage: node snaps.mjs <repo> <n>
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
const [name, n] = process.argv.slice(2), repo = `/home/user/repos/${name}`
const works = fs.readFileSync(`/home/user/data/${name}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.kind === 'work')
const main = execFileSync('git', ['-C', repo, 'log', '--first-parent', '--reverse', '--format=%H'], { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n')
const from = works[0].id, to = works.at(-1).id, V = JSON.parse(fs.readFileSync('/home/user/lab/values.json', 'utf8'))
for (let k = 0; k < +n; k += 1) {
  const i = Math.floor(from + (k * (to - from)) / +n), dir = `/home/user/snaps/${name}/${i}`
  if (fs.existsSync(`${dir}/.harness/state/index.db`)) continue
  fs.mkdirSync(dir, { recursive: true }); execSync(`git -C ${repo} archive ${main[i]} | tar x -C ${dir}`, { maxBuffer: 1e9 })
  fs.rmSync(`${dir}/.harness`, { recursive: true, force: true }); execSync(`cp -r /home/user/eh/.harness ${dir}/.harness`)
  fs.writeFileSync(`${dir}/.harness/project.json`, JSON.stringify({ name, harness: 'Lab', goals: 'x' }))
  fs.mkdirSync(`${dir}/.harness/ledger`, { recursive: true }); fs.writeFileSync(`${dir}/.harness/ledger/values.jsonl`, Object.entries(V).map(([nm, value]) => JSON.stringify({ at: '2026-01-01T00:00:00Z', name: nm, value, why: 'lab', by: 'lab' })).join('\n') + '\n')
  const o = execFileSync('node', [`${dir}/.harness/h.mjs`, 'index'], { cwd: dir, encoding: 'utf8', env: { ...process.env, HARNESS_QUIET: '1' } }); console.log(name, i, o.trim())
}
