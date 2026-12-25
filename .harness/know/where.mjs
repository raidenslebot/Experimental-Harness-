// Which files is a task about? Every word of it counts by how rare it is in this project, in whatever way it leads to a
// file: the file's name, its folder, its declarations, its text, or the titles of earlier changes that touched the file.
// No model is asked, and a file of its own is never opened.
import path from 'node:path';
import { words } from '../core/util.mjs';

const SMALL = new Set('a an and are as at be by for from in into is it its no not of on or so that the then this to up use was when with without fix fixes add adds remove allow make support update improve change set get new when only more'.split(' '));
export const COPY = /(^|\/)(tests?|specs?|samples?|examples?|ref|docs?|bench\w*|fuzz\w*)\//i;
// How much each way counts. Fitted on the real later changes of three projects, each judged by what the other two gave; plain
// numbers did as well as fitted ones. What a way gives a file is the share of the task's rare words that lead there by it.
const WAY = { base: 1, dir: 1, names: 1, declared: 1, text: 2, past: 3 };
const HEADLINE = 5;

export function where(db, task, { most = 20 } = {}) {
  const text = String(task).trim(), end = text.search(/\r?\n|$/), { total, top } = db.prepare('SELECT count(*) total, max(id) top FROM files').get();
  if (!total) return [];
  const score = new Float64Array(top + 1), based = new Uint32Array(top + 1), hits = [];
  const count = { about: db.prepare('SELECT count(*) n, min(rowid) a, max(rowid) z FROM about WHERE about MATCH ?'), body: db.prepare('SELECT count(*) n FROM body WHERE body MATCH ?'), titles: db.prepare('SELECT count(*) n FROM titles WHERE titles MATCH ?') };
  // One text holding all numbers is read several times faster than a row for each.
  const ids = { about: db.prepare('SELECT json_group_array(rowid) l FROM about WHERE about MATCH ?'), body: db.prepare('SELECT json_group_array(rowid) l FROM body WHERE body MATCH ?'), declared: db.prepare('SELECT json_group_array(DISTINCT file) l FROM symbols WHERE name=?') };
  const past = db.prepare('SELECT t.file id, sum(t.share) n FROM titles JOIN touched t ON t.change=titles.rowid WHERE titles MATCH ? GROUP BY t.file'), changes = db.prepare('SELECT count(*) n FROM past').get().n;
  const known = new Set(), spoken = new Set(), rare = (n, all) => (n ? Math.log((all + 1) / n) : 0);
  // How rare a word is counts squared, once for the task and once for the file: one word that hardly anything holds says more
  // than four that many hold. The headline says best what a task is about. The text below it is weighed for itself, so that its many words never drown
  // the few on top.
  for (const [i, part] of [text.slice(0, end), text.slice(end)].entries()) {
    const weight = i === 0 ? HEADLINE : 1;
    const about = [], told = [], said = [], sum = { about: 0, told: 0, said: 0, declared: 0 };
    for (const w of new Set(words(part))) {
      if (w.length < 2 || SMALL.has(w)) continue;
      const q = `"${w}"`, { n, a, z } = count.about.get(q), r = rare(n, total), c = changes ? rare(count.titles.get(q).n, changes) : 0;
      // Two words of one stem ("patch", "patches") reach the same files and count once.
      const key = n ? `${n} ${a} ${z}` : w; if (known.has(key)) continue; known.add(key);
      if (r >= 1) { about.push({ w, q, r: r * r }); sum.about += r * r; }
      if (c >= 1) { told.push({ w, q, r: c * c }); sum.told += c * c; }
    }
    for (const w of part.match(/[\p{L}_][\p{L}\p{N}_]+/gu) || []) {
      if (spoken.has(w) || SMALL.has(w.toLowerCase())) continue; spoken.add(w);
      const q = `"${w}"`, r = rare(count.body.get(q).n, total), x = { w, q, r: 0, declared: [], d: 0 };
      if (r >= 2) { x.r = r * r; sum.said += x.r; }
      if (/[a-z][A-Z]|_|[A-Z]{2}/.test(w)) { x.declared = JSON.parse(ids.declared.get(w).l); x.d = rare(x.declared.length, total); sum.declared += x.d; }
      if (x.r || x.d) said.push(x);
    }
    const give = (list, x, w) => { for (const id of list) score[id] += weight * x; if (!i) hits.push({ w, list }); };
    for (const { w, q, r } of about) {
      const at = (way) => JSON.parse(ids.about.get(`${way}:${q}`).l), x = r / sum.about, base = at('base');
      for (const id of base) based[id] += 1;
      give(base, x * WAY.base, w); const own = new Set(base); give(at('dir').filter((id) => !own.has(id)), x * WAY.dir, w); give(at('names'), x * WAY.names, w);
    }
    for (const { w, q, r } of told) { const list = []; for (const { id, n } of past.all(q)) { score[id] += weight * WAY.past * r / sum.told * n / (n + 1); list.push(id); } if (!i) hits.push({ w, list }); }
    for (const { w, q, r, declared, d } of said) { if (r) give(JSON.parse(ids.body.get(q).l), WAY.text * r / sum.said, words(w)[0]); if (d) give(declared, WAY.declared * d / sum.declared, w); }
  }
  // A file the task names outright, by its name or the end of its path.
  const same = db.prepare('SELECT id, path FROM files WHERE base=?');
  for (const p of new Set(text.match(/[\w.@+-]+(?:[\\/][\w.@+-]+)*\.\w+/g) || [])) { const tail = `/${p.replaceAll('\\', '/').toLowerCase()}`; for (const f of same.all(path.posix.basename(tail))) if (`/${f.path.toLowerCase()}`.endsWith(tail)) { score[f.id] += 2; } }
  const best = [], pathOf = db.prepare('SELECT path FROM files WHERE id=?');
  for (let id = 1; id <= top; id += 1) if (score[id] > 0) best.push(id);
  // What the path itself adds is at most one point, so only the leading ones need it looked up. Tests and other copies stand
  // behind the thing itself.
  const found = best.sort((a, b) => score[b] - score[a]).slice(0, most * 25).map((id) => { const p = pathOf.get(id).path, name = new Set(words(path.posix.basename(p).replace(/\.\w+$/, ''))).size; return { id, path: p, s: score[id] + (name ? Math.min(1, based[id] / name) : 0) - (COPY.test(p) ? 2 : 0) }; })
    .sort((a, b) => b.s - a.s || a.path.length - b.path.length).slice(0, most);
  const why = new Map(found.map((f) => [f.id, new Set()])); for (const { w, list } of hits) for (const id of list) why.get(id)?.add(w);
  return found.map((f) => ({ path: f.path, s: f.s, why: [...why.get(f.id)] }));
}
