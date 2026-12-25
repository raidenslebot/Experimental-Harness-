// What earlier changes teach: a file that was touched while somebody worked on "the shield loses heat" is about shields and
// heat, also where no name in it says so. Titles come from the project's history and from the tasks of the minds that worked
// here. The more files a change touched, the less it says about each of them.
import path from 'node:path';
import { git, tryGit } from '../core/git.mjs';
import { value } from '../core/values.mjs';
import { readLines, ROOT, STATE } from '../core/util.mjs';
import { STARTS } from '../lead/ground.mjs';
import { takers } from '../lead/places.mjs';

// [{ key, title, files }] of the newest changes in git that came after "since", without merges, paths as in the index.
function fromGit(most, since) {
  const text = git(ROOT, ['-c', 'core.quotePath=false', '-c', 'log.showSignature=false', 'log', `--max-count=${most}`, '--no-merges', '--no-renames', '--name-only', '--relative', '--format=%x01%H%x02%s', since ? `${since}..HEAD` : 'HEAD'], { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  return text.split('\x01').slice(1).map((c) => { const [key, rest] = c.split('\x02'), [title, ...files] = rest.split('\n'); return { key, title, files: files.map((f) => f.trimEnd()).filter(Boolean) }; });
}
// What the minds were given as their task, and which files they wrote.
function fromMinds() {
  const wrote = new Map(), out = [];
  for (const r of readLines(path.join(STATE, 'reads.jsonl'))) if (r.w) { if (!wrote.has(r.who)) wrote.set(r.who, new Set()); wrote.get(r.who).add(r.f); }
  const calls = new Map(), born = new Map([...takers()].map(([use, id]) => [id, use]));
  for (const e of readLines(STARTS)) {
    if (e.use) calls.set(e.use, e);
    else if (e.born && !born.has(e.id)) born.set(e.id, e.born);
  }
  for (const [id, use] of born) {
    const c = calls.get(use), files = wrote.get(id);
    if (c && files) out.push({ key: 'mind ' + id, title: c.about || c.title || String(c.task || '').split('\n')[0], files: [...files] });
  }
  return out;
}

// Brings the index up to date with them, inside the transaction that is open. Without a decision, history stays unread.
export function learnPast(db) {
  const get = (k) => db.prepare('SELECT value FROM meta WHERE key=?').get(k)?.value, set = (k, v) => db.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)').run(k, v);
  const q = { file: db.prepare('SELECT id FROM files WHERE path=?'), had: db.prepare('SELECT id FROM past WHERE key=?'), add: db.prepare('INSERT INTO past(key) VALUES(?)'), title: db.prepare('INSERT INTO titles(rowid,title) VALUES(?,?)'), touch: db.prepare('INSERT OR REPLACE INTO touched VALUES(?,?,?)') };
  const forget = (where, ...args) => { for (const r of db.prepare(`SELECT id FROM past WHERE ${where}`).all(...args)) { db.prepare('DELETE FROM touched WHERE change=?').run(r.id); db.prepare('DELETE FROM titles WHERE rowid=?').run(r.id); db.prepare('DELETE FROM past WHERE id=?').run(r.id); } };
  const take = ({ key, title, files }) => {
    if (q.had.get(key)) return;
    const here = files.map((f) => q.file.get(f)?.id).filter(Boolean); if (!here.length) return;
    const id = Number(q.add.run(key).lastInsertRowid);
    q.title.run(id, title); for (const f of here) q.touch.run(id, f, 1 / Math.sqrt(files.length));
  };
  const most = value('index.past') || 0, head = tryGit(ROOT, ['rev-parse', '--verify', '-q', 'HEAD']), last = get('past'), had = +(get('past.most') || 0);
  if (`${head} ${most}` !== `${last} ${had}`) {
    // A history that was rewritten, or a decision to look further back, starts anew.
    const goesOn = last && had === most && tryGit(ROOT, ['merge-base', '--is-ancestor', last, head || '']) !== null;
    if (!goesOn) forget("key NOT LIKE 'mind %'");
    if (most && head) for (const c of fromGit(most, goesOn ? last : '')) take(c);
    set('past', head || ''); set('past.most', String(most));
  }
  // A mind may have written more since the last time.
  forget("key LIKE 'mind %'"); for (const c of fromMinds()) take(c);
}
