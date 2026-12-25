// The code index: every file path, every declaration with its line range, who inherits or changes what,
// and which file contains which word. One SQLite file that everybody shares, so nobody has to guess a path
// or take in whole files to find a few lines.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../core/config.mjs';
import { tryGit } from '../core/git.mjs';
import { beat } from '../core/pulse.mjs';
import { value } from '../core/values.mjs';
import { abs, CODE, globRe, HOME, isInside, lock, now, Problem, rel, ROOT, STATE, words } from '../core/util.mjs';
import { logError } from '../run/memo.mjs';
import { BRACE_LANGS, extractBraces } from './extract/brace.mjs';
import { extractLines, LINE_LANGS } from './extract/lines.mjs';
import { extractXml } from './extract/xml.mjs';
import { source } from './source.mjs';

export const DB_FILE = path.join(STATE, 'index.db');
const FORMAT = '5';
const XML = new Set(['.xml', '.csproj', '.props', '.targets', '.config', '.xaml', '.plist', '.resx']);
const PLAIN = new Set(['.txt', '.csv', '.tsv', '.html', '.htm', '.svg', '.css', '.scss', '.less', '.vue', '.svelte', '.proto', '.graphql', '.tf', '.sln', '.editorconfig', '.gitattributes', '.gitignore', '.bat', '.cmd', '.il', '.r', '.jl', '.ex', '.exs', '.erl', '.hs', '.ml', '.clj', '.fs', '.fsx', '.vb', '.pl', '.pm', '.zig', '.nim', '.cmake', '.gradle', '.jsonc', '.json5', '.jsonl']);
export const isText = (ext) => ext in BRACE_LANGS || ext in LINE_LANGS || XML.has(ext) || PLAIN.has(ext);

let sqlite;
async function driver() {
  if (sqlite) return sqlite;
  const emit = process.emitWarning;
  process.emitWarning = (w, ...rest) => { if (!String(w).includes('SQLite')) emit.call(process, w, ...rest); };
  try { sqlite = await import('node:sqlite'); } catch { throw new Problem(`The index needs Node.js 22.13 or later; this is ${process.version}.`); }
  return sqlite;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, base TEXT NOT NULL, ext TEXT, size INTEGER, mtime INTEGER, lines INTEGER, tag TEXT);
CREATE INDEX IF NOT EXISTS files_base ON files(base);
CREATE TABLE IF NOT EXISTS symbols(id INTEGER PRIMARY KEY, file INTEGER NOT NULL, kind TEXT, name TEXT COLLATE NOCASE, parent TEXT, line INTEGER, end INTEGER, sig TEXT);
CREATE INDEX IF NOT EXISTS symbols_name ON symbols(name);
CREATE INDEX IF NOT EXISTS symbols_file ON symbols(file);
CREATE TABLE IF NOT EXISTS links(kind TEXT, src TEXT COLLATE NOCASE, dst TEXT COLLATE NOCASE, file INTEGER, line INTEGER, note TEXT);
CREATE INDEX IF NOT EXISTS links_dst ON links(dst, kind);
CREATE INDEX IF NOT EXISTS links_src ON links(src, kind);
CREATE INDEX IF NOT EXISTS links_file ON links(file);
CREATE VIRTUAL TABLE IF NOT EXISTS names USING fts5(words, content='', contentless_delete=1, detail=none, prefix='3');
CREATE VIRTUAL TABLE IF NOT EXISTS body USING fts5(text, content='', contentless_delete=1, detail=none, tokenize="unicode61 tokenchars '_'");
CREATE VIRTUAL TABLE IF NOT EXISTS about USING fts5(base, dir, names, content='', contentless_delete=1, detail=column, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS past(id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE);
CREATE VIRTUAL TABLE IF NOT EXISTS titles USING fts5(title, content='', contentless_delete=1, detail=none, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS touched(change INTEGER, file INTEGER, share REAL, PRIMARY KEY(change, file)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS touched_file ON touched(file);
`;

const TABLES = ['meta', 'files', 'symbols', 'links', 'names', 'body', 'about', 'past', 'titles', 'touched'];
// The reading connection stays open between questions, so that a process that keeps running doesn't open the file each time.
// Closing it is therefore nothing the caller has to care about; it is renewed when the file was replaced.
let reader = null, readerFile = '';
const inode = () => { try { const s = fs.statSync(DB_FILE); return `${s.ino}`; } catch { return ''; } };
// A power cut can leave half an index behind. It is made of the project's files, so nothing is lost with it: whoever meets the
// damage marks it, nobody reads it from then on, and the next build starts from nothing.
const DAMAGED = `${DB_FILE}.damaged`, ANEW = 'The index is damaged. This builds it anew: h index', building = () => fs.existsSync(path.join(STATE, 'index.lock'));
const without = (e) => /no such (?:table|column)/i.test(e?.message || ''), damaged = (e) => [11, 26].includes(e?.errcode) || /malformed|not a database/i.test(e?.message || '') || without(e);
const shut = () => { try { reader?.really(); } catch { /* it was closed with its file */ } reader = null; };
function sound(fn) { try { return fn(); } catch (e) { if (!damaged(e)) throw e; shut(); if (without(e) && building()) throw new Problem('The index is just being built. Try again in a moment.'); fs.writeFileSync(DAMAGED, ''); throw new Problem(ANEW); } }
const guarded = (q) => Object.fromEntries(['all', 'get'].map((k) => [k, (...a) => sound(() => q[k](...a))]));
export async function openIndex({ write = false } = {}) {
  const { DatabaseSync } = await driver(), at = inode();
  if (!write) {
    if (!at || fs.existsSync(DAMAGED)) { shut(); return null; }
    if (reader && readerFile === at) return reader;
    shut();
    const db = sound(() => { const d = new DatabaseSync(DB_FILE, { readOnly: true }); d.exec('PRAGMA busy_timeout=5000'); return d; });
    const prepared = new Map(), prepare = db.prepare.bind(db);
    db.prepare = (sql) => { let q = prepared.get(sql); if (!q) { if (prepared.size > 100) prepared.clear(); q = guarded(sound(() => prepare(sql))); prepared.set(sql, q); } return q; };
    db.really = db.close.bind(db); db.close = () => {};
    reader = db; readerFile = at;
    return db;
  }
  fs.mkdirSync(STATE, { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  try { db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536'); db.exec(SCHEMA); } catch (e) { db.close(); throw e; }
  return db;
}
// Whoever still has it open lets go of it with their next question.
function discard() {
  shut();
  try { for (const end of ['', '-wal', '-shm']) fs.rmSync(`${DB_FILE}${end}`, { force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { throw new Problem(`The index is damaged and can't be replaced, because somebody has it open (${e.code}). Close the other chats of this project, then: h index`); }
  fs.rmSync(DAMAGED, { force: true });
}
// Everything out and the tables made new, inside whatever transaction is open. The file stays, because somebody may be reading it.
function empty(db) { for (const t of TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`); db.exec(SCHEMA); }
export async function needIndex() {
  const db = await openIndex();
  if (!db) throw new Problem(fs.existsSync(DAMAGED) ? ANEW : 'There is no index yet. Run: h index');
  return db;
}

// What this project adds to the harness: names for the index, and its own commands, events and background work. A file per
// adapter, or a folder with an index.mjs, under .harness/adapters. One that fails to load is tried again by the next caller.
let loading;
export function adapters() {
  loading ||= (async () => {
    const out = [];
    for (const name of config().adapters) {
      const file = [HOME, CODE].flatMap((d) => [`${name}.mjs`, path.join(name, 'index.mjs')].map((f) => path.join(d, 'adapters', f))).find((f) => fs.existsSync(f));
      if (!file) throw new Problem(`project.json names the adapter "${name}", but there is no such file in .harness/adapters.`);
      out.push({ name, ...(await import(pathToFileURL(file).href)).default });
    }
    return out;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

// Folders that patterns such as **/build/** and **/.{tox,nox}/** name outright, in small letters.
const folders = (g) => { const m = /^\*\*\/([^*?{}/]*)(?:\{([\w.,-]+)\})?([^*?{}/]*)\/\*\*$/.exec(g); return m ? (m[2] ?? '').split(',').map((x) => `${m[1]}${x}${m[3]}`.toLowerCase()) : null; };
function excluder(globs = [...config().index.exclude, ...config().index.output]) {
  const names = new Set();
  const res = [];
  for (const g of globs) { const f = folders(g); if (f) for (const x of f) names.add(x); else res.push(globRe(g)); }
  return (p, isDir) => (isDir && names.has(p.slice(p.lastIndexOf('/') + 1).toLowerCase())) || res.some((r) => r.test(isDir ? `${p}/` : p) || (isDir && r.test(`${p}/x`)));
}

function* walk(dir, skip) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const p = rel(full);
    // Where a link leads is walked already or is somebody else's, so only its name counts.
    if (e.isDirectory()) { if (!skip(p, true)) yield* walk(full, skip); } else if ((e.isFile() || e.isSymbolicLink()) && !skip(p, false)) yield { full, p, link: e.isSymbolicLink() };
  }
}

// Whether some folder on the way to a file, or the file itself, is left out.
const hides = (skip, p) => skip(p, false) || p.split('/').slice(0, -1).some((_, i, all) => skip(all.slice(0, i + 1).join('/'), true));
// What git tracks in the folders that usually hold only what a build wrote.
function* tracked(base, only = ['--', ...config().index.output.map((g) => `:(glob,icase)${g}`)]) {
  if (!config().index.output.length) return;
  const list = tryGit(base, ['ls-files', '-z', '--recurse-submodules', ...only]), skip = excluder(config().index.exclude);
  for (const f of (list || '').split('\0')) if (f && !hides(skip, rel(path.join(base, f)))) yield { full: path.join(base, f), p: rel(path.join(base, f)) };
}

// Base classes and interfaces named in a type's header.
function inherits(sig) {
  const m = /\b(?:class|struct|interface|record|enum|trait|protocol|extension|object)\s+[\w.]+(?:\s*<[^{]*?>)?\s*(?:\([^)]*\))?\s*(?::|extends|implements)\s*(.+)$/.exec(sig);
  if (!m) return [];
  const list = m[1].replace(/\bwhere\b.*$/, '').replace(/\b(?:extends|implements|with|public|private|protected|virtual)\b/g, ',');
  let depth = 0, cur = '';
  const out = [];
  for (const c of `${list},`) {
    if (c === '<' || c === '(') depth += 1;
    if (c === ',' && depth === 0) { const name = cur.trim().replace(/[<(].*$/s, '').split(/[.:]/).pop().trim(); if (/^\w+$/.test(name)) out.push(name); cur = ''; } else cur += c;
    if (c === '>' || c === ')') depth -= 1;
  }
  return out;
}

function defaultExtract(text, ext) {
  if (ext in BRACE_LANGS) {
    const symbols = extractBraces(text, ext);
    const links = [];
    for (const s of symbols) if (/^(class|struct|interface|record|trait|protocol|object|enum)$/.test(s.kind)) for (const b of inherits(s.sig)) links.push({ kind: 'inherits', src: s.name, dst: b, line: s.line });
    return { symbols, links };
  }
  if (ext in LINE_LANGS) return { symbols: extractLines(text, ext) };
  if (XML.has(ext)) return { symbols: extractXml(text) };
  return { symbols: [] };
}

// The declarations of one text, for whoever needs them before the index does, or for a copy that the index doesn't cover.
export async function declarations(p, text) {
  const ext = path.extname(p).toLowerCase(); if (!isText(ext)) return [];
  for (const a of await adapters()) { const r = a.extract?.(p, ext, text, defaultExtract); if (r) return r.symbols || []; }
  return defaultExtract(text, ext).symbols;
}

function writer(db, plugs) {
  const q = {
    delSym: db.prepare('SELECT id FROM symbols WHERE file=?'), delName: db.prepare('DELETE FROM names WHERE rowid=?'), delSyms: db.prepare('DELETE FROM symbols WHERE file=?'),
    delLinks: db.prepare('DELETE FROM links WHERE file=?'), delBody: db.prepare('DELETE FROM body WHERE rowid=?'), delAbout: db.prepare('DELETE FROM about WHERE rowid=?'), delTouched: db.prepare('DELETE FROM touched WHERE file=?'), delFile: db.prepare('DELETE FROM files WHERE id=?'),
    addFile: db.prepare('INSERT INTO files(id,path,base,ext,size,mtime,lines,tag) VALUES(?,?,?,?,?,?,?,?)'), addSym: db.prepare('INSERT INTO symbols(file,kind,name,parent,line,end,sig) VALUES(?,?,?,?,?,?,?)'),
    addName: db.prepare('INSERT INTO names(rowid,words) VALUES(?,?)'), addLink: db.prepare('INSERT INTO links(kind,src,dst,file,line,note) VALUES(?,?,?,?,?,?)'), addBody: db.prepare('INSERT INTO body(rowid,text) VALUES(?,?)'), addAbout: db.prepare('INSERT INTO about(rowid,base,dir,names) VALUES(?,?,?,?)'),
  };
  const kb = value('index.file');
  const limit = kb === null ? Infinity : kb * 1024;
  // Keep history attached to the same file number when its contents change.
  function drop(id, gone = true) {
    for (const s of q.delSym.all(id)) q.delName.run(s.id);
    q.delSyms.run(id); q.delLinks.run(id); q.delBody.run(id); q.delAbout.run(id); q.delFile.run(id); if (gone) q.delTouched.run(id);
  }
  function add(full, p, st, link = false, number = null) {
    const ext = path.extname(p).toLowerCase();
    const got = link ? null : source(full, limit), text = got ?? null;
    let found = { symbols: [], links: [] };
    let tag = got === undefined ? 'large' : '';
    if (text !== null) {
      // One file that can't be taken apart stays findable by its words. It never costs the project its whole index.
      try {
        for (const a of plugs) { const r = a.extract?.(p, ext, text, defaultExtract); if (r) { found = r; tag = r.tag || ''; break; } found.none = true; }
        if (found.none || !plugs.length) found = defaultExtract(text, ext);
      } catch (e) { found = { symbols: [], links: [] }; tag = ''; logError(e, `index ${p}`); }
    }
    let lines = 0;
    if (text !== null) { lines = 1; for (let k = text.indexOf('\n'); k >= 0; k = text.indexOf('\n', k + 1)) lines += 1; }
    const id = Number(q.addFile.run(number, p, path.posix.basename(p).toLowerCase(), ext, st.size, Math.round(st.mtimeMs), lines, tag).lastInsertRowid);
    const names = new Set(), at = p.lastIndexOf('/') + 1, split = (t) => words(t).join(' ');
    for (const s of found.symbols || []) {
      const sid = Number(q.addSym.run(id, s.kind, s.name, s.parent || '', s.line, s.end, s.sig || '').lastInsertRowid);
      const own = words(`${s.name} ${s.label || ''}`); for (const w of own) names.add(w);
      q.addName.run(sid, own.join(' '));
    }
    q.addAbout.run(id, split(p.slice(at).replace(/\.\w+$/, '')), split(p.slice(0, at)), [...names].join(' '));
    for (const l of found.links || []) q.addLink.run(l.kind, l.src, l.dst, id, l.line || 0, l.note || '');
    if (text !== null) q.addBody.run(id, text);
  }
  return { add, drop };
}

export async function buildIndex(options = {}) {
  const plugs = await adapters(), release = lock('index', { wait: false });
  try {
    if (fs.existsSync(DAMAGED)) discard();
    try { return await build(plugs, options); } catch (e) { if (!damaged(e)) throw e; discard(); return await build(plugs, options); }
  } finally { release(); }
}
async function build(plugs, { full = false, log = () => {} }) {
  const started = Date.now(), db = await openIndex({ write: true });
  try {
    const format = db.prepare("SELECT value FROM meta WHERE key='format'").get()?.value, anew = full || (format && format !== FORMAT);
    const skip = excluder();
    for (const a of plugs) await a.prepare?.({ root: ROOT, config: config() });
    let added = 0, changed = 0, seen = 0, bytes = 0, known;
    const met = new Set(); // two roots may lie in each other
    db.exec('BEGIN');
    try {
      if (anew) empty(db);
      known = new Map(db.prepare('SELECT id,path,size,mtime FROM files').all().map((f) => [f.path, f]));
      const w = writer(db, plugs);
      for (const r of config().index.roots) {
        const base = abs(r);
        if (!fs.existsSync(base)) { log(`Skipped ${r}: it does not exist here.`); continue; }
        for (const { full: file, p, link } of [walk(base, skip), tracked(base)].flatMap((g) => [...g])) {
          if (plugs.some((a) => a.skip?.(p)) || met.has(p)) continue;
          met.add(p);
          let st;
          try { st = fs.statSync(file); } catch { continue; }
          if (link && !st.isFile()) continue;
          seen += 1;
          const old = known.get(p);
          if (old) {
            known.delete(p);
            if (old.size === st.size && old.mtime === Math.round(st.mtimeMs)) continue;
            w.drop(old.id, false); changed += 1;
          } else added += 1;
          w.add(file, p, st, link, old?.id);
          bytes += st.size;
          if ((added + changed) % 5000 === 0) log(`${added + changed} files indexed, ${Math.round((Date.now() - started) / 1000)} s`);
        }
      }
      for (const f of known.values()) w.drop(f.id);
      for (const a of plugs) await a.finish?.(db);
      const { learnPast } = await import('./past.mjs');
      db.exec('SAVEPOINT search_history');
      try { learnPast(db); } catch (e) {
        if (damaged(e)) throw e;
        db.exec('ROLLBACK TO search_history');
        logError(e, 'index past');
      }
      db.exec('RELEASE search_history');
      const set = db.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)');
      set.run('format', FORMAT); set.run('built', now());
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing to roll back */ } throw e; }
    if (anew || added + changed > seen / 2) { db.exec("INSERT INTO names(names) VALUES('optimize')"); db.exec("INSERT INTO body(body) VALUES('optimize')"); db.exec("INSERT INTO about(about) VALUES('optimize')"); db.exec('PRAGMA optimize'); }
    const symbols = db.prepare('SELECT count(*) n FROM symbols').get().n;
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return { files: seen, added, changed, removed: known.size, symbols, bytes, ms: Date.now() - started };
  } finally { db.close(); }
}

// Brings single files up to date after an edit. Does nothing when there is no index or a full build is running.
export async function updateFiles(list) {
  if (!fs.existsSync(DB_FILE) || fs.existsSync(DAMAGED) || building()) return 0;
  const plugs = await adapters();
  const skip = excluder();
  const roots = config().index.roots.map(abs);
  const todo = [...new Set(list.map((f) => path.resolve(ROOT, f)))].filter((f) => roots.some((r) => isInside(f, r)));
  if (!todo.length) return 0;
  let db, n = 0;
  try {
    db = await openIndex({ write: true });
    for (const a of plugs) await a.prepare?.({ root: ROOT, config: config(), light: true });
    const w = writer(db, plugs);
    const before = db.prepare('SELECT id FROM files WHERE path=?');
    db.exec('BEGIN IMMEDIATE');
    for (const f of todo) {
      beat();
      const p = rel(f);
      const old = before.get(p);
      const hidden = (hides(skip, p) && ![...tracked(path.dirname(f), ['--', `:(literal)${path.basename(f)}`])].length) || plugs.some((a) => a.skip?.(p));
      const st = hidden ? null : fs.statSync(f, { throwIfNoEntry: false }), there = st?.isFile();
      if (old) w.drop(old.id, !there);
      if (there) w.add(f, p, st, fs.lstatSync(f).isSymbolicLink(), old?.id);
      n += 1;
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db?.exec('ROLLBACK'); } catch { /* nothing to roll back */ }
    if (!damaged(e)) throw e; fs.writeFileSync(DAMAGED, ''); return 0;
  } finally { db?.close(); }
  return n;
}
