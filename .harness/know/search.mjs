// Questions to the index. Answers are ranked, carry path:line, stop at a budget and say loudly how much was left out, because
// half an answer that looks whole is what false conclusions are built on. The budget is the caller's (--budget) or the one
// tier 1 decided. Nothing else limits an answer.
import { COPY, where } from './where.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { needIndex, openIndex } from './index.mjs';
import { noteText } from './notes.mjs';
import { source } from './source.mjs';
import { abs, cost, escapeRe, globRe, plural, Problem, rel, short, similarity, words } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

const TYPES = ['class', 'struct', 'interface', 'record', 'enum', 'trait', 'type'];
const SMALL = [['field', 'const', 'member', 'variable', 'macro', 'signal', 'key'], ['property', 'event'], ['method', 'def', 'function', 'constructor']];
const KIND_ORDER = [...TYPES, 'macro', 'function', 'def', 'method', 'property', 'field', 'const', 'variable', 'member', 'event', 'delegate', 'impl', 'mod', 'namespace', 'section', 'key'];
// Headings of documents come last. A kind nobody knows is an element of a data file, and there it is the thing itself.
const kindRank = (k) => { const i = KIND_ORDER.indexOf(k); return /^h\d$/.test(k) ? KIND_ORDER.length : i < 0 ? 0 : i; };
const isDocument = (k) => kindRank(k) >= KIND_ORDER.indexOf('section');
const full = (s) => (s.parent ? `${s.parent}.${s.name}` : s.name);
const span = (s) => `${s.line}${s.end > s.line ? `-${s.end}` : ''}`;
const cut = (l) => { const n = need('answer.line'); return l.length > n ? `${l.slice(0, n)}...` : l; };
const row = (s) => `${s.kind} ${full(s)}  ${s.path}:${span(s)}${s.sig && !s.sig.startsWith('namespace') ? `  ${cut(s.sig)}` : ''}`;
const SELECT = 'SELECT s.*, f.path, f.tag FROM symbols s JOIN files f ON f.id=s.file';

// Adds rows until the budget is used. The first row always fits, so an answer is never empty.
export function fill(rows, budget, how = 'Narrow it with --kind or --in, or raise --budget.') {
  const out = [];
  let used = 0;
  for (const r of rows) { const t = cost(r) + 1; if (out.length && used + t > budget) break; used += t; out.push(r); }
  const left = rows.length - out.length;
  return { text: `${out.join('\n')}${left ? `\nINCOMPLETE: ${out.length} of ${rows.length} shown. ${how}` : ''}`, cut: left > 0, shown: out.length };
}

function filters({ kind, in: where } = {}) {
  const re = where ? globRe(where.includes('*') ? where : `**/${where.replace(/^\/|\/$/g, '')}{,/**}`) : null;
  const kinds = kind ? new Set(String(kind).toLowerCase().split(',')) : null;
  return (s) => (!re || re.test(s.path)) && (!kinds || kinds.has(String(s.kind).toLowerCase()));
}

// Symbols whose name fits the query, best first: exact, then prefix, then all words, then most words.
export function match(db, query, options = {}) {
  const keep = filters(options);
  const q = query.trim();
  const parts = q.split(/::|[.#]/).filter(Boolean);
  const name = parts.at(-1) || q;
  const owner = parts.slice(0, -1).join('.').toLowerCase();
  const seen = new Set();
  const out = [];
  const take = (rows, tier) => { for (const s of rows) { if (seen.has(s.id) || !keep(s)) continue; seen.add(s.id); out.push({ ...s, tier }); } };
  // The owner as it was written, or one of the types an "impl A for B<T>" names. Only without any, one that contains the word.
  const plain = (s) => s.parent.toLowerCase().replace(/<[^<>]*>/g, '').replace(/<.*>/g, ''), whose = (s) => plain(s).split(' for ').some((x) => `.${x.trim()}`.endsWith(`.${owner}`));
  const owned = (rows) => { if (!owner) return rows; const own = rows.filter(whose); return own.length ? own : rows.filter((s) => plain(s).includes(owner)); };
  if (!/\s/.test(name)) {
    take(owned(db.prepare(`${SELECT} WHERE s.name=?`).all(name)), 0);
    if (owner && !out.length) take(db.prepare(`${SELECT} WHERE s.name=?`).all(q), 0);
    // Whoever wants only the exact name must not wait for everything that is merely like it: that can be half the project.
    if (!options.exact) take(owned(db.prepare(`${SELECT} WHERE s.name LIKE ? ESCAPE '!'`).all(`${name.replace(/[!%_]/g, '!$&')}%`)), 1);
  }
  const w = [...new Set(words(q))];
  if (w.length && !options.exact) {
    const by = (w_) => JSON.parse(db.prepare('SELECT json_group_array(rowid) l FROM names WHERE names MATCH ?').get(`"${w_}"*`).l), rows = (ids) => db.prepare(`${SELECT} WHERE s.id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids));
    const lists = w.map(by), hits = new Map(); for (const l of lists) for (const id of l) hits.set(id, (hits.get(id) || 0) + 1);
    const most = hits.size ? [...hits.values()].reduce((x, y) => Math.max(x, y)) : 0, best = (n) => [...hits].filter((h) => h[1] === n).map((h) => h[0]);
    if (most === w.length) take(rows(best(most)), 2);
    // Nothing holds them all: those that hold the most of them, among what the caller lets through.
    for (let n = Math.min(most, w.length - 1); !out.length && n > 0; n -= 1) take(rows(best(n)).map((x) => ({ ...x, hits: n })), 3);
  }
  // Written exactly like this comes before another case, code before documents, the thing itself before its tests and copies.
  const order = (s) => (s.name === name || s.name === q ? 0 : 1), copy = new Map(), isCopy = (p) => { if (!copy.has(p)) copy.set(p, COPY.test(p) ? 1 : 0); return copy.get(p); };
  return out.sort((a, b) => a.tier - b.tier || (b.hits || 0) - (a.hits || 0) || order(a) - order(b) || isDocument(a.kind) - isDocument(b.kind) || isCopy(a.path) - isCopy(b.path) || kindRank(a.kind) - kindRank(b.kind) || a.name.length - b.name.length || a.path.length - b.path.length || a.line - b.line);
}

// Real paths that a wrong path may have meant, best first: the same file name, then similar names; shared folder names decide ties.
export function likelyPaths(db, wanted) {
  const target = String(wanted).replaceAll('\\', '/').replace(/\/+$/, '');
  const base = path.posix.basename(target).toLowerCase();
  const least = value('match.path');
  if (!base || least === null) return [];
  const dirs = new Set(target.split('/').slice(0, -1).flatMap((d) => words(d)));
  const folders = (p) => words(path.posix.dirname(p)).filter((d) => dirs.has(d)).length;
  const rank = (rows) => rows.map((r) => ({ ...r, f: folders(r.path) })).sort((a, b) => b.s - a.s || b.f - a.f || a.path.length - b.path.length);
  const same = db.prepare('SELECT path, 1 AS s FROM files WHERE base=?').all(base);
  if (same.length) return rank(same);
  const ext = path.posix.extname(base);
  const stem = (b) => b.slice(0, b.length - path.posix.extname(b).length);
  const rows = db.prepare(ext ? 'SELECT path, base FROM files WHERE ext=?' : 'SELECT path, base FROM files WHERE ext<>?').all(ext).map((r) => ({ path: r.path, s: similarity(stem(base), stem(r.base)) })).filter((r) => r.s >= least);
  return rank(rows);
}
// The best of them as one line, for hints: only those that fit equally well.
export function pathHint(db, wanted) {
  const all = likelyPaths(db, wanted);
  if (!all.length) return '';
  const best = all.filter((r) => r.s === all[0].s && r.f === all[0].f);
  const line = need('answer.line');
  const out = [];
  for (const r of best) { if (out.length && [...out, r.path].join(' or ').length > line) break; out.push(r.path); }
  return `${out.join(' or ')}${best.length > out.length ? ` (${best.length} files have that name: h path ${path.posix.basename(all[0].path)})` : ''}`;
}

// What an empty answer covers, so that nobody takes "not found" for "does not exist".
const scope = (db) => `Searched ${plural(db.prepare('SELECT count(*) n FROM files').get().n, 'file')} under ${config().index.roots.join(', ')}. What index.exclude in .harness/project.json leaves out is not covered.`;

export async function find(query, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    // Exact matches answer the question. Weaker ones are only counted, and only gathered where the caller narrows them down.
    const sure = options.kind || options.in || /[.:#\s]/.test(query.trim()) ? [] : match(db, query, { exact: true }), hits = sure.length ? sure : match(db, query, options);
    if (!hits.length) {
      const hint = pathHint(db, query);
      const n = countWord(db, query);
      return [`No declaration matches "${query}".`, hint ? `A file with a similar name: ${hint}` : '', n ? `The word is used in ${plural(n, 'file')}: h uses "${query}"` : 'The word is in no indexed file either.', scope(db)].filter(Boolean).join('\n');
    }
    const top = hits[0].tier;
    const rows = hits.filter((s) => s.tier === top && (top < 3 || s.hits === hits[0].hits));
    const head = top === 3 ? `No declaration matches all of "${query}". ${scope(db)} Closest:\n` : '';
    const r = fill(rows.map(row), budget);
    const parts = words(query), weaker = !sure.length ? hits.length - rows.length : parts.length ? db.prepare('SELECT count(*) n FROM names WHERE names MATCH ?').get(parts.map((x) => `"${x}"*`).join(' AND ')).n - sure.length : 0;
    return head + r.text + (weaker > 0 && top === 0 ? `\n(${plural(weaker, 'other name')} start with or contain it: h find "${words(query).join(' ')}")` : '');
  } finally { db.close(); }
}

const wordQuery = (text) => (text.match(/[\p{L}\p{N}_]+/gu) || []).map((w) => `"${w}"`).join(' AND ');
function countWord(db, text) {
  const q = wordQuery(text);
  return q ? db.prepare('SELECT count(*) n FROM body WHERE body MATCH ?').get(q).n : 0;
}

// Pool.Shared is also written Pool<char>.Shared, pool?.Shared, Pool::Shared or over two lines. Leaving those out would pass off
// a few uses as all of them. Type arguments may hold others, four deep.
const ARGS = '[^<>;{}()=]', TYPED = [1, 2, 3].reduce((g) => `(?:${ARGS}|\\(${ARGS}*\\)|<${g}*>)`, ARGS);
const STEP = `\\s*(?:<${TYPED}*>)?\\s*(?:[?!]?\\.|::|->)\\s*`;
// The numbers of the lines on which something begins that fits.
function linesOf(src, re) {
  const out = []; let line = 1, at = 0;
  for (const m of src.matchAll(re)) { for (let k = src.indexOf('\n', at); k >= 0 && k < m.index; k = src.indexOf('\n', k + 1)) { line += 1; at = k + 1; } if (out.at(-1) !== line) out.push(line); }
  return out;
}
// Files too large to have been taken in: whatever is in them, nobody looked.
const unread = (db, keep) => db.prepare("SELECT path, ext FROM files WHERE tag='large'").all().filter(keep).length;

// Where a name or a piece of text occurs. Files are read until the budget is used, the likeliest first.
export async function uses(text, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    const q = wordQuery(text);
    if (!q) throw new Problem('Give a name or a piece of text to look for.');
    const keep = filters({ in: options.in });
    const single = /^[\p{L}\p{N}_$]+$/u.test(text);
    const re = new RegExp(`${single ? '(?<![\\p{L}\\p{N}_$])' : ''}${escapeRe(text).replace(/(?<=\w)(?:\\\.|::|->)(?=\w)/g, () => STEP)}${single ? '(?![\\p{L}\\p{N}_$])' : ''}`, options.case || (single && !options.any) ? 'gu' : 'giu');
    const decl = new Set(), home = new Set();
    for (const s of db.prepare('SELECT f.path, s.line FROM symbols s JOIN files f ON f.id=s.file WHERE s.name=?').all(text)) { decl.add(`${s.path}:${s.line}`); home.add(s.path); }
    const near = [...home].map((p) => path.posix.dirname(p).split('/'));
    const shared = (p) => { const d = p.split('/'); return Math.max(0, ...near.map((h) => { let i = 0; while (i < h.length && h[i] === d[i]) i += 1; return i; })); };
    const files = db.prepare('SELECT f.path, f.ext FROM body b JOIN files f ON f.id=b.rowid WHERE body MATCH ?').all(q).filter(keep)
      .map((f) => ({ ...f, own: home.has(f.path) ? 1 : 0, near: shared(f.path) })).sort((a, b) => b.own - a.own || b.near - a.near || a.path.length - b.path.length);
    const show = ([n, l], p) => `  ${n}${decl.has(`${p}:${n}`) ? ' (declared here)' : ''}: ${cut(l)}`;
    const groups = [];
    let used = 0, lines = 0, looked = 0, apart = 0;
    for (const f of files) {
      if (groups.length && used >= budget) break;
      looked += 1;
      const src = source(abs(f.path)), at = src ? linesOf(src, re) : [];
      if (!at.length) { apart += 1; continue; }
      const every = src.split('\n'), hit = at.map((n) => [n, every[n - 1].trim()]);
      lines += hit.length;
      const g = { path: f.path, hit, open: 1 };
      groups.push(g);
      used += cost(`${g.path}\n${show(hit[0], g.path)}`) + (hit.length > 1 ? cost(hit.slice(1).map((h) => h[0]).join(', ')) : 0);
    }
    const large = unread(db, keep), blind = large ? `\nINCOMPLETE: ${plural(large, 'file')} larger than index.file ${large === 1 ? 'was' : 'were'} not looked into.` : '';
    if (!groups.length && single && !options.any && !options.case && files.length) return `"${text}" is only written with other capitals:\n${await uses(text, { ...options, any: true })}`;
    const others = apart && !single ? `\n(${plural(apart, 'other file')} ${apart === 1 ? 'holds' : 'hold'} these words, but not put together like this: h uses ${text.match(/[\p{L}\p{N}_]+/gu)?.at(-1)})` : '';
    if (!groups.length) return `"${text}" is in no indexed file${options.in ? ` under ${options.in}` : ''}. ${scope(db)}${blind}${others}`;
    // Room left: print more lines in full, file by file.
    for (let grew = true; grew && used < budget;) { grew = false; for (const g of groups) { if (g.open >= g.hit.length || used >= budget) continue; used += cost(show(g.hit[g.open], g.path)); g.open += 1; grew = true; } }
    const all = looked === files.length;
    const body = groups.map((g) => { const rest = g.hit.slice(g.open).map((h) => h[0]); return `${g.path}\n${g.hit.slice(0, g.open).map((h) => show(h, g.path)).join('\n')}${rest.length ? `\n  also ${compress(rest)}` : ''}`; });
    const r = fill(body, budget + cost(body[0]), 'Raise --budget.');
    return `${all ? `${plural(lines, 'line')} in ${plural(groups.length, 'file')}` : `Up to ${plural(files.length, 'file')} contain it; the likeliest ${groups.length}`}\n${r.text}${all ? '' : `\nINCOMPLETE: ${files.length - looked} files that may contain it were not opened. Narrow it with --in or raise --budget.`}${blind}${others}`;
  } finally { db.close(); }
}
// 3,4,5,9 becomes 3-5, 9.
function compress(nums) {
  const out = [];
  for (const n of nums) { const last = out.at(-1); if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(', ');
}

// The declarations of a file with their lines. Small ones are left out first when the budget is short.
export function outlineOf(db, p, budget) {
  const f = db.prepare('SELECT * FROM files WHERE path=?').get(p);
  if (!f) return null;
  const rows = db.prepare('SELECT * FROM symbols WHERE file=? ORDER BY line, end DESC').all(f.id);
  const line = (s) => `${span(s)} ${s.kind} ${s.parent && !/^h\d$/.test(s.kind) ? `${s.parent.split('.').at(-1)}.` : ''}${s.name}`;
  const note = noteText(p), src = source(abs(p)) || '';
  const head = `${p}: ${plural(f.lines || src.split('\n').length, 'line')}, ${short(cost(src))} tokens to take in whole${note ? `\n${note}` : ''}`;
  let part = rows;
  for (const drop of [[], ...SMALL]) {
    part = part.filter((s) => !drop.includes(s.kind));
    if (cost(part.map(line).join('\n')) <= budget) break;
  }
  if (!part.length) return head;
  const r = fill(part.map(line), budget, 'The others are further down in the file: h show <file>:<from>-<to>');
  return `${head}\n${r.text}${part.length < rows.length ? `\n(${rows.length - part.length} smaller declarations not listed)` : ''}`;
}

const resolveFile = (db, p) => {
  const r = rel(p);
  if (db.prepare('SELECT 1 FROM files WHERE path=?').get(r) || fs.existsSync(abs(r))) return r;
  const tail = `/${r.toLowerCase()}`;
  const ends = db.prepare('SELECT path FROM files WHERE base=?').all(path.posix.basename(r).toLowerCase()).filter((f) => `/${f.path.toLowerCase()}`.endsWith(tail));
  if (ends.length === 1) return ends[0].path;
  const hint = ends.length ? ends.map((f) => f.path).join(' or ') : pathHint(db, p);
  throw new Problem(ends.length ? `${plural(ends.length, 'file')} end in ${p}: ${cut(hint)}` : `${p} does not exist.${hint ? ` Did you mean ${hint}?` : ''}`);
};
export async function outline(p, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    const f = resolveFile(db, p);
    if (isFolder(f)) return await map(f, options);
    return outlineOf(db, f, budget) || `${f} is not in the index, because of its kind or because index.exclude leaves it out. Its text: h show ${f}:1`;
  } finally { db.close(); }
}
const isFolder = (p) => { try { return fs.statSync(abs(p)).isDirectory(); } catch { return false; } };

function cutLines(p, from, to, budget) {
  const src = source(abs(p));
  if (src === null) throw new Problem(`${p} can't be read as text.`);
  const lines = src.split(/\r?\n/);
  const a = Math.max(1, from), b = Math.min(lines.length, to);
  if (a > lines.length) throw new Problem(`${p} has only ${plural(lines.length, 'line')}.`);
  const out = [];
  let used = 0, end = a - 1;
  for (let i = a; i <= b; i += 1) { const l = `${i}\t${lines[i - 1]}`; used += cost(l); if (used > budget && out.length) break; out.push(l); end = i; }
  return { text: out.join('\n'), end, wanted: b };
}

// The lines of one declaration or range: "Type.Method", "path:120" (the declaration around line 120), "path:120-180", "path#Name".
export async function show(target, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    const range = /^(.*?):(\d+)(?:-(\d+))?$/.exec(target);
    let p, from, to, label = '';
    if (range) {
      p = resolveFile(db, range[1]); from = +range[2]; to = +(range[3] || range[2]);
      if (!range[3]) {
        // The smallest declaration around the line; without one, as much as fits from there on.
        const s = db.prepare("SELECT s.* FROM symbols s JOIN files f ON f.id=s.file WHERE f.path=? AND s.line<=? AND s.end>=? AND s.kind<>'namespace' ORDER BY s.end-s.line LIMIT 1").get(p, from, from);
        const src = (source(abs(p)) || '').split('\n');
        if (s && cost(src.slice(s.line - 1, s.end).join('\n')) <= budget) { from = s.line; to = s.end; label = `${s.kind} ${full(s)}`; } else to = src.length;
      }
    } else {
      const hash = /^(.+?)#(.+)$/.exec(target);
      let hits;
      if (hash) { const f = resolveFile(db, hash[1]); hits = match(db, hash[2], { exact: true }).filter((s) => s.path === f); if (!hits.length) hits = match(db, hash[2]).filter((s) => s.path === f); } else hits = match(db, target, { ...options, exact: true });
      if (!hits.length) {
        if (!hash && /[\\/]|\.\w+$/.test(target)) {
          let f = ''; try { f = resolveFile(db, target); } catch (e) { if (/[\\/]/.test(target)) throw e; }
          if (f && isFolder(f)) return await map(f, options);
          // Declarations tell where to look. A file without any is shown itself.
          if (f && db.prepare('SELECT 1 FROM symbols s JOIN files f ON f.id=s.file WHERE f.path=? LIMIT 1').get(f)) return outlineOf(db, f, budget);
          if (f) { const c = cutLines(f, 1, Infinity, budget); return `${f}:1-${c.end}\n${c.text}${c.end < c.wanted ? `\nINCOMPLETE: it goes on to line ${c.wanted}: h show ${f}:${c.end + 1}-${c.wanted}` : ''}`; }
        }
        db.close();
        return await find(target, options);
      }
      const types = hits.filter((s) => TYPES.includes(s.kind));
      let list = types.length ? types : hits;
      if (list.length > 1) {
        const pick = Number(options.pick);
        if (!pick || !list[pick - 1]) return `${plural(list.length, 'declaration')} named ${target}. Add --pick <number>, or write Owner.Name or path#Name:\n${fill(list.map((s, i) => `${i + 1}. ${row(s)}`), budget).text}`;
        list = [list[pick - 1]];
      }
      const s = list[0];
      p = s.path; from = s.line; to = s.end; label = `${s.kind} ${full(s)}`;
      const body = (source(abs(p)) || '').split('\n').slice(from - 1, to).join('\n');
      if (TYPES.includes(s.kind) && !options.all && cost(body) > budget) {
        let members = db.prepare('SELECT * FROM symbols WHERE file=? AND line>? AND end<=? ORDER BY line').all(s.file, s.line, s.end);
        const many = members.length;
        let text = (m) => `${span(m)} ${cut(m.sig || `${m.kind} ${m.name}`)}`;
        if (cost(members.map(text).join('\n')) > budget) { text = (m) => `${span(m)} ${m.kind} ${m.name}`; for (const drop of SMALL.slice(0, 2)) { if (cost(members.map(text).join('\n')) <= budget) break; members = members.filter((m) => !drop.includes(m.kind)); } }
        const r = fill(members.map(text), budget, 'The others are further down.');
        return `${label}  ${p}:${span(s)}  ${cut(s.sig)}\n${short(cost(body))} tokens in whole, so here are its members. Print one with h show ${s.name}.<member> or h show ${path.posix.basename(p)}:<line>\n${r.text}${members.length < many ? `\n(${many - members.length} smaller ones not listed)` : ''}`;
      }
    }
    const c = cutLines(p, from, to, budget);
    return `${p}:${Math.max(1, from)}-${c.end}${label ? `  ${label}` : ''}\n${c.text}${c.end < c.wanted ? `\nINCOMPLETE: it goes on to line ${c.wanted}: h show ${p}:${c.end + 1}-${c.wanted}` : ''}`;
  } finally { try { db.close(); } catch { /* closed above */ } }
}

// Who derives from a type, or refers to it through any other link an adapter records, and what it derives from.
export async function tree(name, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    const kind = options.link || 'inherits';
    const up = [], seen = new Set();
    for (let cur = name; cur && !seen.has(cur.toLowerCase());) { seen.add(cur.toLowerCase()); const l = db.prepare('SELECT * FROM links WHERE src=? AND kind=? ORDER BY rowid LIMIT 1').get(cur, kind); if (!l) break; up.push(l.dst); cur = l.dst; }
    const down = db.prepare('SELECT l.src, l.line, f.path FROM links l JOIN files f ON f.id=l.file WHERE l.dst=? AND l.kind=? ORDER BY l.src').all(name, kind);
    return `${name}${up.length ? ` -> ${up.join(' -> ')}` : ''}\n${down.length ? `${plural(down.length, 'direct child', 'direct children')}:\n${fill(down.map((d) => `${d.src}  ${d.path}:${d.line}`), budget, 'Raise --budget.').text}` : 'Nothing derives from it directly.'}`;
  } finally { db.close(); }
}

export async function paths(text, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    let rows;
    if (/[*?]/.test(text)) { const re = globRe(text.includes('/') ? text : `**/${text}`); rows = db.prepare('SELECT path FROM files').all().filter((f) => re.test(f.path)); } else {
      rows = db.prepare("SELECT path FROM files WHERE path LIKE ? ESCAPE '!'").all(`%${text.replaceAll('\\', '/').replace(/[!%_]/g, '!$&')}%`);
      if (!rows.length) rows = likelyPaths(db, text);
      else rows.sort((a, b) => a.path.length - b.path.length);
    }
    return rows.length ? fill(rows.map((r) => r.path), budget, 'Narrow the text or raise --budget.').text : `No file matches "${text}". ${scope(db)}`;
  } finally { db.close(); }
}

// A map of the project: the folders that hold the most, as deep as the budget allows.
export async function map(dir = '.', options = {}) {
  const budget = need('answer.size', options.budget);
  const db = await needIndex();
  try {
    const base = rel(dir) === '.' ? '' : `${rel(dir)}/`;
    const rows = db.prepare('SELECT f.path, f.ext, f.lines, (SELECT count(*) FROM symbols s WHERE s.file=f.id) n FROM files f').all().filter((f) => f.path.startsWith(base));
    if (!rows.length) return `${dir} has no indexed files.`;
    const nodes = new Map();
    for (const f of rows) {
      const parts = f.path.slice(base.length).split('/');
      for (let d = 0; d < parts.length; d += 1) {
        const key = parts.slice(0, d).join('/');
        let x = nodes.get(key);
        if (!x) { x = { key, files: 0, lines: 0, symbols: 0, ext: new Map(), kids: [] }; nodes.set(key, x); if (key) nodes.get(parts.slice(0, d - 1).join('/')).kids.push(x); }
        x.files += 1; x.lines += f.lines; x.symbols += f.n; x.ext.set(f.ext, (x.ext.get(f.ext) || 0) + 1);
      }
    }
    const weight = (x) => x.symbols || x.lines || x.files;
    const label = (x) => { const [e, n] = [...x.ext].sort((a, b) => b[1] - a[1])[0]; return `${x.key.split('/').pop() || (base || './')}  ${plural(x.files, 'file')}, ${plural(x.lines, 'line')}${x.symbols ? `, ${plural(x.symbols, 'declaration')}` : ''} (mostly ${e || 'without ending'}${n === x.files ? '' : ` ${n}`})`; };
    const root = nodes.get('');
    const chosen = new Set([root]);
    let used = cost(label(root));
    const queue = [...root.kids];
    while (queue.length) {
      queue.sort((a, b) => weight(b) - weight(a));
      const x = queue.shift();
      const c = cost(label(x)) + 1;
      if (used + c > budget) break;
      used += c; chosen.add(x);
      // A folder that only holds one folder says nothing by itself, so its child counts in its place.
      queue.push(...x.kids);
    }
    const out = [label(root)];
    const print = (x, ind) => {
      const kids = x.kids.sort((a, b) => weight(b) - weight(a));
      for (const c of kids) if (chosen.has(c)) { out.push(`${ind}${label(c)}`); print(c, `${ind}  `); }
      const hidden = kids.filter((c) => !chosen.has(c)).length;
      if (hidden) out.push(`${ind}(${plural(hidden, 'smaller folder')})`);
    };
    print(root, '  ');
    return out.join('\n');
  } finally { db.close(); }
}

// Whether each name exists anywhere: as a declaration, a file, or a word in any indexed text.
export async function known(names) {
  const db = await openIndex();
  if (!db) return null;
  try {
    const out = new Map();
    for (const name of names) {
      const last = name.split(/::|[.#]/).filter(Boolean).at(-1) || name;
      out.set(name, !!db.prepare('SELECT 1 FROM symbols WHERE name=? LIMIT 1').get(last) || countWord(db, name) > 0 || !!db.prepare('SELECT 1 FROM files WHERE base=? LIMIT 1').get(name.toLowerCase()));
    }
    return out;
  } finally { db.close(); }
}

const PATHS = /[\w.@+-]+(?:[\\/][\w.@+-]+)+\.\w+(?::\d+)?|[\w@+-][\w.@+-]*\.(?:[a-z][a-z0-9]{0,5}|csproj)\b(?![\w(])/g;
// A path or the end of one, as the index knows it; nothing where it fits none or several.
const indexed = (db, p) => {
  const tail = `/${rel(p.replace(/:\d+.*$/, '')).toLowerCase()}`, ends = db.prepare('SELECT path FROM files WHERE base=?').all(path.posix.basename(tail)).filter((f) => `/${f.path.toLowerCase()}`.endsWith(tail));
  return ends.length === 1 ? ends[0].path : ends.find((f) => `/${f.path.toLowerCase()}` === tail)?.path || '';
};
// Where a task begins: the files it is probably about, likeliest first, each with the lines of what the task names in it. Then
// which names are declared elsewhere, only used, or found nowhere.
export async function pack(task, options = {}) {
  const budget = need('answer.size', options.budget);
  const db = options.quiet ? await openIndex() : await needIndex();
  if (!db) return '';
  try {
    const text = task.replace(/\bhttps?:\/\/\S+/g, ' '), paths = text.match(PATHS) || [], rest = text.replace(PATHS, ' ');
    const names = new Set([...paths, ...(rest.match(/`([^`\n]+)`/g) || []).map((x) => x.slice(1, -1).replace(/\(\)$/, '')).filter((x) => /^[\w.$:#<>@-]*\p{L}[\w.$:#<>@-]*$/u.test(x)), ...(rest.match(/\b[A-Za-z_]\w*(?:[._][A-Za-z]\w*)+\b|\b[A-Za-z]*[a-z][A-Z]\w*\b|\b\w+_\w+\b/g) || [])]);
    const likely = where(db, text), inFile = new Map(likely.map((f) => [f.path, []])), elsewhere = [], used = [], nowhere = [], rows = [], end = [];
    for (const n of names) {
      if (paths.includes(n) && indexed(db, n)) continue;
      const hits = match(db, n, { exact: true }), here = hits.filter((s) => inFile.has(s.path));
      for (const s of here) { const list = inFile.get(s.path); if (!list.some((x) => x.id === s.id)) list.push({ ...s, all: hits.length }); }
      if (!hits.length) (!/[\\/]/.test(n) && countWord(db, n) ? used : nowhere).push(n); else if (!here.length) elsewhere.push([n, hits]);
    }
    for (const { path: p, why } of likely) {
      // What few places declare says more than a name that is declared everywhere.
      const [first, ...more] = inFile.get(p).sort((x, y) => x.all - y.all || kindRank(x.kind) - kindRank(y.kind));
      rows.push(cut(first ? `${p}:${span(first)}  ${first.kind} ${full(first)}${more.map((s) => `; ${span(s)} ${s.name}`).join('')}` : options.quiet ? p : `${p}${why.length ? `  (${why.join(', ')})` : ''}`));
      const note = text.includes(path.posix.basename(p)) ? noteText(p) : ''; if (note) rows.push(`  ${note}`);
    }
    if (nowhere.length) end.push(cut(`Found nowhere: ${nowhere.join(', ')}`));
    if (used.length) end.push(cut(`Used, but not declared in this project: ${used.join(', ')}`));
    for (const [n, hits] of elsewhere) end.push(`${row(hits[0])}${hits.length > 1 ? `  (${hits.length - 1} more: h find ${n})` : ''}`);
    if (!rows.length && !end.length) return '';
    // The files come first, but never push out what is missing altogether.
    const last = end.length ? fill(end, budget / 4, `Raise --budget.`).text : '', main = rows.length ? fill(rows, budget - cost(last), 'Raise --budget.').text : '';
    return [main && `Files this is probably about, likeliest first:\n${main}`, last].filter(Boolean).join('\n');
  } finally { db.close(); }
}
