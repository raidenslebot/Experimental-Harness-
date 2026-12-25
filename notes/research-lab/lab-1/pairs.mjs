// Real pieces of work that were open at the same time, out of a public history, and whether they really collided.
// usage: node pairs.mjs <repo> <out.jsonl>
// A piece of work is a branch that was merged into the main line. While branch B was open, every branch A that landed is a
// pair (A,B). They collide when B (as it stood) merges cleanly with the main line just before A and no longer just after A.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
const [repo, out, most = '900'] = process.argv.slice(2), T0 = Date.now(), lap = (n) => process.stderr.write(`${repo.split('/').pop()} ${n} ${((Date.now() - T0) / 1000).toFixed(1)}s\n`)
const git = (args, input) => { const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 2 ** 30, input }); if (r.status > 1) throw new Error(args.join(' ') + r.stderr); return r.stdout }
const HEAD = git(['rev-parse', 'HEAD']).trim()
// The main line, oldest first, with its number.
const main = git(['log', '--first-parent', '--reverse', '--format=%H%x09%P%x09%ct', HEAD]).trim().split('\n').map((l) => { const [h, p, t] = l.split('\t'); return { h, p: p.split(' '), t: +t } })
const at = new Map(main.map((m, i) => [m.h, i]))
const shallow = new Set(fs.existsSync(`${repo}/.git/shallow`) ? fs.readFileSync(`${repo}/.git/shallow`, 'utf8').trim().split('\n') : [])
let works = []
const bodies = new Map(git(['log', '--first-parent', '--merges', '-z', '--format=%H%x09%B', HEAD]).split('\0').map((x) => [x.slice(0, 40), x.slice(41).trim()]))
for (const [i, m] of main.entries()) {
  if (m.p.length !== 2 || shallow.has(m.h)) continue
  const msg = bodies.get(m.h) || '', head = msg.split('\n')[0]
  if (/^Merge (?:remote-tracking )?branch '[^']*'(?: of \S+)?(?: into \S+)?$/.test(head) && !/pull|#\d/.test(msg.split('\n').slice(0, 3).join(' '))) continue
  works.push({ i, m, msg, tip: m.p[1] })
}
const total = works.length; works = works.slice(-Number(most)); lap(`works ${works.length} of ${total}`)
// Where each branch left the main line, and its states: the tip, and each state just before it took the main line in.
const rows = [], parents = new Map(git(['log', '--format=%H %P', HEAD]).trim().split('\n').map((l) => { const [h, ...p] = l.split(' '); return [h, p] }))
// The place on the main line a state of a branch rests on: the newest main-line commit it holds, along its own first parents.
const rest = (h) => { let best = -1; for (let x = h; x; x = parents.get(x)?.[0]) { if (at.has(x)) return Math.max(best, at.get(x)); for (const q of (parents.get(x) || []).slice(1)) if (at.has(q)) best = Math.max(best, at.get(q)) } return best }
for (const w of works) {
  const states = [{ s: w.tip, until: w.i }]
  for (let x = w.tip; x && !at.has(x); x = parents.get(x)?.[0]) for (const q of (parents.get(x) || []).slice(1)) if (at.has(q)) states.push({ s: parents.get(x)[0], until: at.get(q) + 1, took: q })
  for (const st of states) { const base = rest(st.s); if (base < 0 || shallow.has(main[base].h)) continue; rows.push({ ...st, w, base, b: main[base].h }) }
}
lap(`states ${rows.length}`)
// What changed between two commits, all in one go.
const tree = new Map(git(['log', '--format=%H %T', HEAD]).trim().split('\n').map((l) => l.split(' '))), files = new Map()
function load(list) {
  const ask = [...new Set(list.map(([a, b]) => `${tree.get(a)} ${tree.get(b)}`))].filter((k) => !files.has(k) && k.slice(0, 40) !== k.slice(41)); if (!ask.length) return
  let cur = null; for (const x of git(['diff-tree', '--stdin', '-r', '--name-only', '--no-renames', '-z'], ask.join('\n') + '\n').split('\0')) { let rest_ = x; const m = /^([0-9a-f]{40}) ([0-9a-f]{40})\n/.exec(rest_); if (m) { cur = []; files.set(`${m[1]} ${m[2]}`, cur); rest_ = rest_.slice(82) } if (rest_ && cur) cur.push(rest_) }
}
const changed = (a, b) => files.get(`${tree.get(a)} ${tree.get(b)}`) || []
load([...works.map((w) => [w.m.p[0], w.m.h]), ...rows.map((r) => [r.b, r.s])])
for (const w of works) w.files = changed(w.m.p[0], w.m.h) // what landing it did to the main line
const landed = new Map(works.map((w) => [w.i, w])), pairs = []
for (const r of rows) {
  const mine = changed(r.b, r.s); if (!mine.length || mine.length > 200) continue
  const set = new Set(mine)
  for (let i = r.base + 1; i < r.until; i += 1) { const a = landed.get(i); if (!a || a === r.w || !a.files.length || a.files.length > 200) continue; pairs.push({ r, a, mine, same: a.files.filter((f) => set.has(f)) }) }
}
// Only pairs that share a file can collide in text, apart from moved folders; a sample of the others checks that.
lap(`pairs ${pairs.length}`)
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const test = pairs.filter((p) => p.same.length || (p.sample = rnd() < Math.min(1, 400 / pairs.length)))
const lines = []; for (const p of test) lines.push(`${p.r.s} ${p.a.m.h}`, `${p.r.s} ${p.a.m.p[0]}`)
lap('to merge ' + new Set(lines).size)
const uniq = [...new Set(lines)], res = new Map()
const raw = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', '--allow-unrelated-histories', '--stdin'], uniq.join('\n') + '\n').split('\0')
for (let k = 0, n = 0; n < uniq.length; n += 1) { const status = raw[k++]; const tree = raw[k++]; const bad = []; while (raw[k]) bad.push(raw[k++]); k += 1; res.set(uniq[n], { status, bad }); if (!/^[01]$/.test(status)) throw new Error(`format at ${n}: ${JSON.stringify(raw.slice(k - 5, k + 5))}`) }
const fd = fs.openSync(out, 'w'), seen = new Set(); let hit = 0, sampleHit = 0, sampleN = 0
fs.writeSync(fd, JSON.stringify({ kind: 'repo', repo, main: main.length, works: works.length }) + '\n')
for (const w of works) fs.writeSync(fd, JSON.stringify({ kind: 'work', id: w.i, tip: w.tip, merge: w.m.h, before: w.m.p[0], t: w.m.t, files: w.files, msg: w.msg.slice(0, 6000) }) + '\n')
for (const p of pairs) {
  const k = `${p.r.s} ${p.a.m.h}`, after = res.get(k), before = res.get(`${p.r.s} ${p.a.m.p[0]}`), was = new Set(before?.bad || [])
  const bad = after && before ? after.bad.filter((f) => !was.has(f)) : []
  if (bad.length) hit += 1; if (p.sample) { sampleN += 1; if (bad.length) sampleHit += 1 }
  fs.writeSync(fd, JSON.stringify({ kind: 'pair', b: p.r.w.i, a: p.a.i, s: p.r.s, base: p.r.b, last: p.r.s === p.r.w.tip ? 1 : 0, same: p.same, bad, ...(p.sample ? { sample: 1 } : {}) }) + '\n')
}
console.log(JSON.stringify({ repo: repo.split('/').pop(), works: works.length, states: rows.length, pairs: pairs.length, sharing: pairs.filter((p) => p.same.length).length, collided: hit, sample: `${sampleHit}/${sampleN}` }))
