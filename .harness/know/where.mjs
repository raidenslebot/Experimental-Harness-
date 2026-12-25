// Which files is a task about? Every word of the task counts by how rare it is in this project. A file collects a word once
// if its path or one of its declarations holds it, more if its name does. Tests and other copies stand behind the thing itself.
// Works on the index the harness has already; no model, no extra table.
import { words } from '../core/util.mjs'
const SMALL = new Set('a an and are as at be by for from in into is it its no not of on or so that the then this to up use was when with without fix fixes add adds remove allow make support update improve change set get new when only more'.split(' '))
export const COPY = /(^|\/)(tests?|specs?|samples?|examples?|ref|docs?|bench\w*|fuzz\w*)\//i
// How much a word in the text counts against one in a name. 0.7 did best on 100 changes and held on 200 others.
const TEXT = 0.7
// How much a word of the first line, the headline of a task, counts against one of the long text below it. Without it the many
// words of a long text drown the few that say what it is about. 5 did best on 230 long texts of three projects and held on others.
const HEAD = 5
export function where(db, task, { most = 20 } = {}) {
  const total = db.prepare('SELECT count(*) n FROM files').get().n, gist = String(task).trim().split('\n')[0], head = new Set(words(gist)), terms = [...new Set(words(task))].filter((w) => w.length > 1 && !SMALL.has(w)), score = new Map(), why = new Map()
  const byName = db.prepare('SELECT DISTINCT s.file id FROM names n JOIN symbols s ON s.id=n.rowid WHERE names MATCH ?'), all = db.prepare('SELECT id, path FROM files').all()
  const paths = all.map((f) => ({ id: f.id, path: f.path, dir: new Set(words(f.path.slice(0, f.path.lastIndexOf('/') + 1))), base: new Set(words(f.path.slice(f.path.lastIndexOf('/') + 1).replace(/\.\w+$/, ''))) })), at = new Map(paths.map((f) => [f.id, f]))
  const give = (id, x, w) => { score.set(id, (score.get(id) || 0) + x); if (!why.has(id)) why.set(id, new Set()); why.get(id).add(w) }
  for (const w of terms) {
    const inName = new Set(byName.all(`"${w}"`).map((r) => r.id)), inPath = paths.filter((f) => f.base.has(w) || f.dir.has(w))
    const df = new Set([...inName, ...inPath.map((f) => f.id)]).size; if (!df) continue
    const rare = Math.log(total / df); if (rare < 1) continue
    const worth = rare * (head.has(w) ? HEAD : 1)
    for (const id of inName) give(id, worth, w)
    for (const f of inPath) give(f.id, f.base.has(w) ? worth : worth * 0.6, w)
  }
  // The text of the files themselves: weaker, but it finds what no name tells. Whole words of the task, as they were written.
  const inText = db.prepare('SELECT rowid id FROM body WHERE body MATCH ?'), spoken = (t) => t.match(/[\p{L}_][\p{L}\p{N}_]+/gu) || [], first = new Set(spoken(gist)), raw = [...new Set(spoken(String(task)))].filter((w) => !SMALL.has(w.toLowerCase()))
  for (const w of raw) { const hits = inText.all(`"${w}"`), rare = hits.length ? Math.log(total / hits.length) : 0; if (rare < 2) continue; for (const { id } of hits) if (at.has(id)) give(id, rare * TEXT * (first.has(w) ? HEAD : 1), words(w)[0]) }
  return [...score].map(([id, s]) => { const f = at.get(id), n = why.get(id).size; return { path: f.path, s: s * (0.5 + n / (2 * (terms.length || 1))) * (COPY.test(f.path) ? 0.5 : 1), why: [...why.get(id)] } }).sort((a, b) => b.s - a.s || a.path.length - b.path.length).slice(0, most)
}
