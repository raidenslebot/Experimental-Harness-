import fs from 'node:fs'
const TUNE = ['sympy', 'osu', 'rails'], HOLD = ['matplotlib', 'symfony', 'jellyfin', 'roslyn', 'vscode']
const COPY = /(^|\/)(tests?|specs?|samples?|examples?|ref|docs?|bench\w*|fuzz\w*)\//i
const load = (r) => fs.readFileSync(`/home/user/data/${r}.feats.jsonl`, 'utf8').trim().split('\n').map((l) => { const q = JSON.parse(l); q.set = new Set(q.truth); return q }).filter((q) => q.exist > 0)
const D = Object.fromEntries([...TUNE, ...HOLD].map((r) => [r, load(r)]))
// f = [path, size, name, base, dir, text, exact, history, words]
const old = (f, q) => (f[2] + f[3] + 0.6 * f[4] + 0.7 * f[5]) * (0.5 + f[8] / (2 * q.terms)) * (COPY.test(f[0]) ? 0.5 : 1)
const mix = (w) => (f, q) => { q.m ||= [2, 3, 4, 5, 6, 7].map((k) => Math.max(1e-9, ...q.files.map((x) => x[k]))); const s = Math.pow(1 + f[1] / 2000, -w.size); return ((w.n * f[2] / q.m[0] + w.t * f[5] / q.m[3]) * s + w.b * f[3] / q.m[1] + w.d * f[4] / q.m[2] + w.x * f[6] / q.m[4] + w.h * f[7] / q.m[5]) * (1 - w.c + w.c * f[8] / q.terms) * (COPY.test(f[0]) ? w.copy : 1) }
function judge(rows, score) { let h1 = 0, h5 = 0, r10 = 0, r20 = 0; for (const q of rows) { const top = q.files.map((f) => [score(f, q), f[0]]).sort((a, b) => b[0] - a[0] || a[1].length - b[1].length), hit = (k) => top.slice(0, k).filter((x) => q.set.has(x[1])).length; if (hit(1)) h1 += 1; if (hit(5)) h5 += 1; r10 += hit(10) / q.exist; r20 += hit(20) / q.exist } const n = rows.length; return { n, first: h1 / n, in5: h5 / n, r10: r10 / n, r20: r20 / n } }
const pct = (o) => `first ${(o.first * 100).toFixed(0)}% in5 ${(o.in5 * 100).toFixed(0)}% recall@10 ${(o.r10 * 100).toFixed(0)}% @20 ${(o.r20 * 100).toFixed(0)}% (n=${o.n})`
const kinds = ['t1', 't2'], rowsOf = (rs, k) => rs.flatMap((r) => D[r].filter((q) => q.kind === k))
for (const k of kinds) for (const [nm, rs] of [['tune', TUNE], ['held', HOLD]]) { const R = rowsOf(rs, k); console.log(k, nm, 'where.mjs   ', pct(judge(R, old))); for (const [c, i] of [['exact only', 6], ['history only', 7]]) console.log(k, nm, c.padEnd(12), pct(judge(R, (f) => f[i]))) }
let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)]
const G = { n: [0.2, 0.5, 1, 1.5], b: [0.3, 0.6, 1, 1.5], d: [0, 0.2, 0.5], t: [0.2, 0.5, 1, 1.5], x: [0, 0.5, 1, 2], h: [0, 0.5, 1, 2, 3], size: [0, 0.1, 0.2, 0.3, 0.5], c: [0, 0.3, 0.6], copy: [0.5, 0.75, 1] }
// Judged per project and averaged, so that no project outweighs the others.
const goal = (w, k) => TUNE.map((r) => judge(D[r].filter((q) => q.kind === k).filter((_, i) => i % 2 === 0), mix(w))).reduce((s, x) => s + x.r10 + 0.5 * x.in5, 0)
let best = { w: { n: 1, b: 1, d: 0.5, t: 1, x: 1, h: 1, size: 0.2, c: 0.3, copy: 0.75 } }; best.g = goal(best.w, 't2'); const T = Date.now()
while (Date.now() - T < 45000) { const w = { ...best.w }; for (let i = 0; i < 1 + Math.floor(rnd() * 2); i += 1) { const k = pick(Object.keys(G)); w[k] = pick(G[k]) } const g = goal(w, 't2'); if (g > best.g) best = { w, g } }
console.log(JSON.stringify(best.w))
for (const k of kinds) for (const [nm, rs] of [['tune', TUNE], ['held', HOLD]]) console.log(k, nm, 'mix         ', pct(judge(rowsOf(rs, k), mix(best.w))), '| without history', pct(judge(rowsOf(rs, k), mix({ ...best.w, h: 0 }))))
for (const r of HOLD) console.log(r, pct(judge(D[r].filter((q) => q.kind === 't2'), old)), '->', pct(judge(D[r].filter((q) => q.kind === 't2'), mix(best.w))))
fs.writeFileSync('/home/user/lab/mix.json', JSON.stringify(best.w))
