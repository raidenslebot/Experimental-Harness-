// For each piece of work: what its text says about every file, before anything was changed.  usage: node feats.mjs <repo> <sample>
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const [name, sample = '200', all] = process.argv.slice(2), repo = `/home/user/repos/${name}`
const git = (args, input) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 2 ** 30, input }).stdout
const rows = fs.readFileSync(`/home/user/data/${name}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), works = rows.filter((x) => x.kind === 'work'), pairs = rows.filter((x) => x.kind === 'pair')
const main = git(['log', '--first-parent', '--reverse', '--format=%H']).trim().split('\n'), at = new Map(main.map((h, i) => [h, i]))
const own = new Map(); for (const x of git(['log', '--no-merges', '-z', '--format=%H%x09%P%x09%B']).split('\0').filter(Boolean)) { const [h, p, ...b] = x.split('\t'); own.set(h, { p: p.split(' '), b: b.join('\t').trim() }) }
const title = (w) => { const l = w.msg.split('\n'), h = l[0]; const m = /^Merge pull request #\d+ from [^/\s]+\/(\S+)/.exec(h); return (m ? [m[1].replace(/[-_/]/g, ' '), ...l.slice(1)] : [h.replace(/#\d+/g, ''), ...l.slice(1)]).join('\n').replace(/^(?:Signed-off-by|Co-authored-by|Reviewed-by|cc @).*$/gim, '').trim() }
const commits = (w) => { const out = []; let x = w.tip; for (let n = 0; x && !at.has(x) && n < 60; n += 1) { const c = own.get(x); if (!c) { const p = git(['log', '-1', '--format=%P', x]).trim().split(' '); x = p[0]; continue } out.push(c.b.replace(/^(?:Signed-off-by|Co-authored-by|Reviewed-by).*$/gim, '')); x = c.p[0] } return out.reverse().join('\n') }
const base = new Map(); for (const p of pairs) if (p.last && !base.has(p.b)) base.set(p.b, at.get(p.base)); for (const p of pairs) if (!base.has(p.b)) base.set(p.b, at.get(p.base))
for (const w of works) { w.t1 = title(w); w.t2 = `${w.t1}\n${commits(w)}`; w.base = base.get(w.id) ?? w.id - 1 }
const snaps = fs.readdirSync(`/home/user/snaps/${name}`).map(Number).sort((a, b) => a - b), mods = new Map()
const snap = async (i) => { const s = snaps.filter((x) => x <= i).at(-1) ?? snaps[0]; if (!mods.has(s)) { const d = `/home/user/snaps/${name}/${s}/.harness`; const ix = await import(pathToFileURL(`${d}/know/index.mjs`).href), t = await import(pathToFileURL(`${d}/core/util.mjs`).href); const db = await ix.openIndex(); const files = db.prepare('SELECT id, path, size, lines FROM files').all(); mods.set(s, { s, db, files, byId: new Map(files.map((f) => [f.id, f])), words: t.words, paths: files.map((f) => { const c = f.path.lastIndexOf('/') + 1; return { id: f.id, dir: new Set(t.words(f.path.slice(0, c))), base: new Set(t.words(f.path.slice(c).replace(/\.\w+$/, ''))) } }) }) } return mods.get(s) }
const SMALL = new Set('a an and are as at be by for from in into is it its no not of on or so that the then this to up use was when with without fix fixes add adds remove allow make support update improve change set get new when only more'.split(' '))
// Where similar work landed before: every earlier landing counts by the rare words it shares.
const bag = (t, words) => [...new Set(words(t))].filter((w) => w.length > 1 && !SMALL.has(w)).slice(0, 200)
let hist = null
function history(terms, upto) { const N = hist.filter((h) => h.id < upto).length; if (!N) return new Map(); const out = new Map(), sims = []; for (const h of hist) { if (h.id >= upto) break; let s = 0; for (const w of terms) if (h.bag.has(w)) s += Math.log(1 + N / (1 + (df.get(w) || 0))); if (s) sims.push([s / Math.sqrt(1 + h.bag.size / 30), h]) } sims.sort((a, b) => b[0] - a[0]); for (const [s, h] of sims.slice(0, 15)) for (const f of h.files) out.set(f, (out.get(f) || 0) + (s * s) / Math.sqrt(h.files.length)); return out }
const df = new Map()
async function features(w, text) {
  const S = await snap(w.base), { db, words } = S, total = S.files.length, terms = bag(text, words), F = new Map()
  const g = (id) => { if (!F.has(id)) F.set(id, { n: 0, b: 0, d: 0, t: 0, x: 0, h: 0, w: new Set() }); return F.get(id) }
  const byName = db.prepare('SELECT DISTINCT s.file id FROM names n JOIN symbols s ON s.id=n.rowid WHERE names MATCH ?'), inText = db.prepare('SELECT rowid id FROM body WHERE body MATCH ?')
  let top = 0
  for (const t of terms) {
    if (!/^[\p{L}\p{N}_]+$/u.test(t)) continue
    const inName = byName.all(`"${t}"`).map((r) => r.id), inPath = S.paths.filter((f) => f.base.has(t) || f.dir.has(t)), d = new Set([...inName, ...inPath.map((f) => f.id)]).size; if (!d) continue
    const rare = Math.log(total / d); if (rare < 1) continue; top += rare
    for (const id of inName) { const f = g(id); f.n += rare; f.w.add(t) } for (const p of inPath) { const f = g(p.id); if (p.base.has(t)) f.b += rare; else f.d += rare; f.w.add(t) }
  }
  for (const t of [...new Set(text.match(/[\p{L}_][\p{L}\p{N}_]+/gu) || [])].filter((x) => !SMALL.has(x.toLowerCase())).slice(0, 200)) { const hits = inText.all(`"${t}"`), rare = hits.length ? Math.log(total / hits.length) : 0; if (rare < 2) continue; top += rare; for (const { id } of hits) if (S.byId.has(id)) { const f = g(id); f.t += rare; f.w.add(words(t)[0]) } }
  // Names and paths written out.
  const names = [...new Set([...(text.match(/`([^`\n]+)`/g) || []).map((x) => x.slice(1, -1).replace(/\(.*$/, '')), ...(text.match(/\b[A-Za-z_]\w*(?:(?:[._]|::)[A-Za-z]\w*)+\b|\b[A-Za-z]*[a-z][A-Z]\w*\b|\b\w+_\w+\b|[\w./-]+\/[\w.-]+\.\w+/g) || [])])].slice(0, 100)
  const sym = db.prepare('SELECT DISTINCT file id FROM symbols WHERE name=?'), isFile = db.prepare('SELECT id FROM files WHERE base=?')
  for (const n of names) { const last = n.split(/::|[.#]/).filter(Boolean).at(-1) || n; let hit = isFile.all(n.split('/').at(-1).toLowerCase()).map((r) => r.id); if (!hit.length) hit = sym.all(last).map((r) => r.id); if (hit.length && hit.length <= 30) for (const id of hit) g(id).x += 1 / hit.length }
  const byPath = new Map(S.files.map((f) => [f.path, f.id])); for (const [p, s] of history(terms, w.base + 1)) if (byPath.has(p)) g(byPath.get(p)).h += s
  const out = [...F].map(([id, f]) => { const x = S.byId.get(id); return { p: x.path, l: x.size, n: f.n, b: f.b, d: f.d, t: f.t, x: f.x, h: f.h, w: f.w.size } })
  const keep = new Set(); for (const k of ['n', 'b', 't', 'x', 'h']) for (const f of out.filter((o) => o[k] > 0).sort((a, b) => b[k] - a[k]).slice(0, 60)) keep.add(f)
  return { terms: terms.length, exist: w.files.filter((f) => byPath.has(f)).length, files: [...keep] }
}
const W = (await snap(0)).words; hist = works.map((w) => ({ id: w.id, files: w.files.slice(0, 100), bag: new Set(bag(w.t2, W)) })); for (const h of hist) for (const t of h.bag) df.set(t, (df.get(t) || 0) + 1)
// Every work of a pair that collided, a share of those that share a file, and others at random.
let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const byId = new Map(works.map((w) => [w.id, w])), want = new Set(); for (const p of pairs) if (p.bad.length) { want.add(p.a); want.add(p.b) }
const others = works.slice(Math.floor(works.length / 6)).filter((w) => !want.has(w.id)); while (others.length && want.size < +sample) want.add(others.splice(Math.floor(rnd() * others.length), 1)[0].id)
const fd = fs.openSync(`/home/user/data/${name}.feats.jsonl`, 'w'); const T = Date.now(); let k = 0
for (const id of want) { const w = byId.get(id); for (const kind of ['t1', 't2']) { const r = await features(w, w[kind]); fs.writeSync(fd, JSON.stringify({ id, kind, truth: w.files, ...r, files: r.files.map((f) => [f.p, f.l, ...[f.n, f.b, f.d, f.t, f.x, f.h].map((v) => Math.round(v * 100) / 100), f.w]) }) + '\n') } k += 1; if (Date.now() - T > 100000) break }
console.log(name, `${k} of ${want.size} works, ${((Date.now() - T) / k / 2).toFixed(0)} ms each`)
