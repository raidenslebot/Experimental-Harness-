// Would the check have spoken? The other work is under way (its changed files are known), the new one is only a text.
import fs from 'node:fs'
const TUNE = ['sympy', 'osu', 'rails'], HOLD = ['matplotlib', 'symfony', 'jellyfin', 'roslyn', 'vscode'], w = JSON.parse(fs.readFileSync('/home/user/lab/mix.json', 'utf8'))
const kind = process.argv[2] || 't2'
const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const rankOf = (q) => { const m = [2, 3, 4, 5, 6, 7].map((k) => Math.max(1e-9, ...q.files.map((x) => x[k]))); return q.files.map((f) => { const s = Math.pow(1 + f[1] / 2000, -w.size); return [((w.n * f[2] / m[0] + w.t * f[5] / m[3]) * s + w.b * f[3] / m[1] + w.d * f[4] / m[2] + w.x * f[6] / m[4] + w.h * f[7] / m[5]) * (1 - w.c + w.c * f[8] / q.terms), f[0]] }).sort((a, b) => b[0] - a[0]) }
const R = {}
for (const r of [...TUNE, ...HOLD]) {
  const all = lines(`/home/user/data/${r}.jsonl`), works = new Map(all.filter((x) => x.kind === 'work').map((x) => [x.id, x])), q = new Map(lines(`/home/user/data/${r}.feats.jsonl`).filter((x) => x.kind === kind).map((x) => [x.id, { top: rankOf(x), truth: new Set(x.truth) }]))
  const pairs = new Map(); for (const p of all) if (p.kind === 'pair') { const k = `${p.b} ${p.a}`, o = pairs.get(k) || { b: p.b, a: p.a, same: 0, hit: 0 }; o.same ||= p.same.length ? 1 : 0; o.hit ||= p.bad.length ? 1 : 0; pairs.set(k, o) }
  const bs = new Map(); for (const p of pairs.values()) { if (!bs.has(p.b)) bs.set(p.b, []); bs.get(p.b).push(p) }
  const hot = new Map(); for (const x of works.values()) for (const f of x.files) hot.set(f, (hot.get(f) || 0) + 1)
  R[r] = { works, q, bs, hot, n: works.size }
}
// How often is the file at rank r really changed? Learned on the tuning projects only.
const P = Array.from({ length: 60 }, () => [0, 0]); for (const r of TUNE) for (const x of R[r].q.values()) x.top.slice(0, 60).forEach((t, i) => { P[i][1] += 1; if (x.truth.has(t[1])) P[i][0] += 1 })
const prob = P.map(([a, b]) => a / b); console.log('chance by rank', prob.slice(0, 12).map((x) => x.toFixed(2)).join(' '), '... 30:', prob[29].toFixed(2))
function rows(rs, score) {
  const out = []; let handouts = 0, open = 0
  for (const r of rs) { const { works, q, bs, hot, n } = R[r]; const col = [...bs].filter(([, ps]) => ps.some((p) => p.hit)), rest = [...bs].filter(([, ps]) => !ps.some((p) => p.hit)), got = rest.filter(([b]) => q.has(b)), weight = rest.length / got.length
    for (const [b, ps] of [...col.map((x) => [...x, 1]), ...got.map((x) => [...x, weight])].map(([b, ps, k]) => [b, ps.map((p) => ({ ...p, k }))])) { if (!q.has(b)) continue; handouts += ps[0].k; for (const p of ps) { open += p.k; out.push({ s: score(q.get(b), works.get(p.a), hot, n, works.get(b)), hit: p.hit, same: p.same, k: p.k }) } } }
  return { out, handouts, open }
}
const show = (name, rs, score, cuts) => { const { out, handouts, open } = rows(rs, score), hits = out.filter((x) => x.hit), H = hits.reduce((s, x) => s + x.k, 0); for (const c of cuts) { const al = out.filter((x) => x.s >= c), t = al.filter((x) => x.hit).reduce((s, x) => s + x.k, 0), f = al.filter((x) => !x.hit).reduce((s, x) => s + x.k, 0), sh = al.filter((x) => !x.hit && x.same).reduce((s, x) => s + x.k, 0); console.log(`${name} cut ${c}: catches ${t} of ${H} (${(100 * t / H).toFixed(0)}%), alarms per 100 open pairs ${(100 * (t + f) / open).toFixed(2)}, right ${(100 * t / (t + f)).toFixed(1)}%, shared a file but merged ${(100 * sh / (t + f)).toFixed(0)}%, hand-outs ${Math.round(handouts)}, open per hand-out ${(open / handouts).toFixed(0)}`) } }
const same = (q, a, hot, n, b) => { const s = new Set(a.files); return b.files.filter((f) => s.has(f)).length ? 1 : 0 }
const rareSame = (lim) => (q, a, hot, n, b) => { const s = new Set(a.files); return Math.max(0, ...b.files.filter((f) => s.has(f)).map((f) => (hot.get(f) / n <= lim ? 1 : 0))) }
const expect = (q, a) => { const s = new Set(a.files); let e = 0; q.top.slice(0, 40).forEach((t, i) => { if (s.has(t[1])) e += prob[i] }); return e }
const expectRare = (q, a, hot, n) => { const s = new Set(a.files); let e = 0; q.top.slice(0, 40).forEach((t, i) => { if (s.has(t[1])) e += prob[i] * Math.min(1, 0.01 / (hot.get(t[1]) / n)) }); return e }
for (const [nm, rs] of [['tune', TUNE], ['held', HOLD]]) {
  show(`${nm} files known exactly, any shared file`, rs, same, [1]); for (const l of [0.05, 0.02, 0.01]) show(`${nm} files known exactly, shared by <=${l * 100}% of works`, rs, rareSame(l), [1])
  show(`${nm} text against changed files`, rs, expect, [0.05, 0.1, 0.2, 0.3, 0.5]); show(`${nm} same, busy files count less`, rs, expectRare, [0.05, 0.1, 0.2, 0.3])
}
