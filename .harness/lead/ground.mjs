// Whose ground is whose. Two at once in one file rarely get in each other's way; two in the same declaration do. In eight
// public projects 9 of 2,976 pairs of works that shared a file but no declaration collided, and 361 of 2,596 that shared one.
// So ground is measured in declarations. A brief says what it may change, every real change is noted, and both are compared
// before somebody starts and at the moment two copies of one declaration drift apart. Nothing here is guessed.
import fs from 'node:fs';
import path from 'node:path';
import { declarations, openIndex } from '../know/index.mjs';
import { abs, appendLine, globRe, HOME, isInside, plural, read, readLines, rel, ROOT, slash, STATE, write } from '../core/util.mjs';
import { byId } from './bank.mjs';

export const STARTS = path.join(STATE, 'births.jsonl');
const CHANGES = path.join(STATE, 'changes.jsonl'), HOUR = 36e5;
const GAP = '|after ', full = (s) => (s.parent ? `${s.parent}.${s.name}` : s.name), pattern = (f) => /[*?{]/.test(f);

// The line of a brief that says what may be changed: "Changes: src/Turret.cs#TryFire, Store.load, src/ui/**", or a list under it.
export function claimed(text) {
  const all = String(text || '').split('\n'), out = []; let said = false;
  for (let i = 0; i < all.length; i += 1) {
    const m = /^[\s>*_-]*Changes[*_]*\s*:[*_]*\s*(.*)$/.exec(all[i]); if (!m) continue;
    said = true; const parts = [m[1]];
    while (/^\s*[-*]\s+\S/.test(all[i + 1] || '')) parts.push(all[i += 1].replace(/^\s*[-*]\s+/, ''));
    for (const p of parts) out.push(...p.split(/[,;]\s*(?![^{]*\})/).map((x) => x.replace(/\s+\([^)]*\)\s*$/, '').replace(/^[\s`'"]+|[\s`'".]+$/g, '')).filter((x) => x && !/^(?:nothing|none|no files?)$/i.test(x)));
  }
  return said ? [...new Set(out)] : null;
}
// Each thing named becomes a place: a file or a pattern, and the declaration in it, if one was named.
export async function places(names) {
  const db = await openIndex(), out = [], unclear = [];
  // The harness's own files are meant only when nothing in the project has that name.
  const own = `${rel(HOME)}/`, first = (list, at = (x) => x) => { const l = list.filter((x) => !at(x).startsWith(own)); return l.length ? l : list; };
  const file = (p) => { const f = slash(p).replace(/^\.\//, ''); return isInside(abs(f), ROOT) ? rel(f) : f; };
  try {
    for (const n of names) {
      const hash = /^(.+?)#(.+)$/.exec(n), name = hash ? hash[2] : n;
      if (hash) { out.push({ f: file(hash[1]), d: name.replaceAll('::', '.') }); continue; }
      if (pattern(n) || /[\\/]$/.test(n)) { out.push({ f: pattern(n) ? slash(n) : `${file(n)}/**`, d: '' }); continue; }
      const there = db?.prepare('SELECT path FROM files WHERE path=?').get(file(n))?.path || (db && !/[\\/]/.test(n) ? first(db.prepare('SELECT path FROM files WHERE base=?').all(n.toLowerCase()).map((r) => r.path)) : null);
      if (typeof there === 'string' || there?.length === 1) { out.push({ f: [there].flat()[0], d: '' }); continue; }
      if (/[\\/]/.test(n)) { const dir = (() => { try { return fs.statSync(abs(n)).isDirectory(); } catch { return false; } })(); out.push({ f: dir ? `${file(n)}/**` : file(n), d: '' }); continue; }
      const parts = n.split(/::|[.#]/).filter(Boolean), last = parts.at(-1), owner = parts.slice(0, -1).join('.').toLowerCase();
      const hits = db ? first(db.prepare('SELECT DISTINCT f.path, s.name, s.parent FROM symbols s JOIN files f ON f.id=s.file WHERE s.name=?').all(last).filter((s) => !owner || `.${s.parent.toLowerCase()}`.endsWith(`.${owner}`)), (s) => s.path) : [], files = new Set([...hits.map((s) => s.path), ...(there || [])]);
      if (files.size === 1) out.push({ f: [...files][0], d: full(hits[0]) });
      else if (files.size) unclear.push(`${n} is in ${plural(files.size, 'file')}: write file#${last}`);
      else out.push({ f: '', d: n }); // not there yet: only the same name can meet it
    }
  } finally { db?.close(); }
  return { places: out, unclear };
}
const covers = (a, b) => a === b || (pattern(a) && !pattern(b) && globRe(a).test(b)) || (pattern(b) && !pattern(a) && globRe(b).test(a)) || (pattern(a) && pattern(b) && (globRe(a).test(b.replace(/\*+.*$/, 'x')) || globRe(b).test(a.replace(/\*+.*$/, 'x'))));
const low = (d) => `.${d.toLowerCase()}`, holds = (a, b) => low(a) === low(b) || low(b).startsWith(`${low(a)}.`) || low(a).endsWith(low(b));
// How two places meet: "same" when both may change the same declaration, "file" when they only share the file.
export function meets(a, b) {
  if (!a.f || !b.f) return a.d && b.d && low(a.d) === low(b.d) ? 'same' : '';
  if (!covers(a.f, b.f)) return '';
  if (!a.d || !b.d) return 'same';
  const [x, gx] = a.d.split(GAP), [y, gy] = b.d.split(GAP);
  // A gap belongs to whoever holds the declaration around it; two gaps are the same when they follow the same one.
  if (gx !== undefined && gy !== undefined) return a.d === b.d ? 'same' : 'file';
  if (gx !== undefined || gy !== undefined) { const [gap, d] = gx !== undefined ? [x, y] : [y, x]; return gap && (low(gap) === low(d) || low(gap).startsWith(`${low(d)}.`) || low(gap).endsWith(low(d))) ? 'same' : 'file'; }
  return holds(x, y) || holds(y, x) ? 'same' : 'file';
}

// A copy of the project that somebody works in alone. The same file has one name everywhere.
const roots = new Map();
export function placed(f) {
  const file = abs(f); let dir = path.dirname(file);
  for (const from = dir; ; dir = path.dirname(dir)) {
    if (!roots.has(dir)) { let own = null; try { const g = path.join(dir, '.git'), s = fs.statSync(g); own = s.isDirectory() ? '' : /[\\/]worktrees[\\/]/.test(read(g) || '') ? dir : ''; } catch { /* not the top of a copy */ } if (own === null && dir !== from) roots.set(dir, null); else roots.set(dir, own); }
    const own = roots.get(dir);
    if (own) return { f: slash(path.relative(own, file)), copy: own };
    if (own === '' || dir === path.dirname(dir)) return { f: rel(file), copy: '' };
  }
}
// What an edit really changed, in the text before and after it: the smallest declaration around each line, those right next to
// it, and between two declarations the gap after the one before, where two new ones would meet.
const OPEN = /^(?:namespace|class|struct|interface|record|enum|trait|module|mod|impl|object|extension|h\d)/;
function around(all, l) { let best = null, before = null; for (const s of all) { if (s.line <= l && s.end >= l && (!best || s.end - s.line <= best.end - best.line)) best = s; if (s.end < l && (!before || s.end >= before.end)) before = s; } return { best, before: before && (!best || before.line >= best.line) ? before : null }; }
function touched(all, text, from, count) {
  const out = new Set(), body = text.split('\n');
  for (let l = from; l < from + count; l += 1) if (body[l - 1]?.trim()) { const { best, before } = around(all, l); out.add(best && !OPEN.test(best.kind) ? full(best) : `${best ? full(best) : ''}${GAP}${before ? full(before) : ''}`); }
  for (const l of [from - 1, from + count]) { const { best } = around(all, l); if (best && !OPEN.test(best.kind)) out.add(full(best)); }
  return out;
}
// The app hands over a change with the lines around it; only its own lines count.
export function named(hunks, all, text, old = [], was = '') {
  const out = new Set(), add = (...x) => { for (const d of touched(...x)) out.add(d); };
  for (const h of hunks || []) {
    if (!h.lines) { add(all, text, h.newStart, h.newLines); continue; }
    let o = h.oldStart, n = h.newStart;
    for (let i = 0; i < h.lines.length;) {
      if (h.lines[i][0] === ' ') { o += 1; n += 1; i += 1; continue; }
      let gone = 0, come = 0; for (; i < h.lines.length && h.lines[i][0] !== ' '; i += 1) if (h.lines[i][0] === '-') gone += 1; else if (h.lines[i][0] === '+') come += 1;
      if (gone && old.length) add(old, was, o, gone);
      if (come || !old.length) add(all, text, n, come);
      o += gone; n += come;
    }
  }
  return [...out];
}
export async function changed(f, hunks, was) {
  const text = read(abs(f)) || '', { f: name, copy } = placed(f), all = await declarations(name, text), old = was ? await declarations(name, was) : [], d = named(hunks, all, text, old, was);
  return { f: name, copy, d: d.length ? d : [''], listed: all.length + old.length > 0 };
}

// Who is at work, and who was started by whom, those included who have finished.
function lines(session) {
  const busy = new Set(), parent = new Map();
  for (const e of readLines(path.join(STATE, 'agents.jsonl'))) { if (session && e.session !== session) continue; if (e.what === 'start') { busy.add(e.id); if (e.parent) parent.set(e.id, e.parent); } else if (e.what === 'stop' || e.what === 'cut') busy.delete(e.id); }
  const up = (id) => { const out = new Set(); for (let x = id; x && !out.has(x); x = parent.get(x)) out.add(x); return out; };
  return { busy, up, kin: (a, b) => up(a).has(b) || up(b).has(a) };
}
// Everybody who holds ground right now: at work with a brief that names it, or with changes in a copy that still exists.
export function held(session, { busy } = lines(session)) {
  const rows = readLines(STARTS), born = new Map(rows.filter((x) => x.born).map((x) => [x.born, x.id])), gone = new Set(rows.map((x) => x.gone).filter(Boolean)), out = new Map();
  const at = (id, x = {}) => { if (!out.has(id)) out.set(id, { id, name: byId(id)?.name || x.name || '', task: x.about || x.task || '', claims: [], changes: [], open: busy.has(id) }); return out.get(id); };
  for (const x of rows) {
    if (!x.ground || gone.has(x.use) || (session && x.session !== session)) continue;
    const id = x.id || born.get(x.use), waits = !id && Date.now() - x.t < HOUR;
    if (!(waits || busy.has(id))) continue;
    const m = at(id || x.use, x); m.open = true; m.claims = x.ground;
  }
  for (const c of readLines(CHANGES)) if ((!session || c.session === session) && (busy.has(c.id) || copied(c))) { const m = at(c.id); for (const d of c.d) m.changes.push({ f: c.f, d, copy: c.copy, listed: c.listed }); }
  return [...out.values()];
}
const copied = (c) => !!c.copy && fs.existsSync(c.copy);
// Changes of those who are done and whose copy is gone say nothing any more.
export function tidy() { const { busy } = lines(), all = readLines(CHANGES), left = all.filter((c) => busy.has(c.id) || copied(c)); if (left.length < all.length) write(CHANGES, left.map((c) => `${JSON.stringify(c)}\n`).join('')); }
const title = (m) => { const t = m.task.trim().split('\n')[0].slice(0, 80); return t.startsWith(`${m.name}:`) ? t : `${m.name || (/^toolu/.test(m.id) ? 'just started' : m.id)}${t ? ` ("${t}")` : ''}`; };
const say = ({ f, d }) => { const [own, gap] = d.split(GAP); return gap === undefined ? (f && d ? `${f}#${d}` : f || d) : `${f}, ${gap ? `right after ${gap}` : own ? `at the top of ${own}` : 'at its top'}`; };

// Before somebody starts: where this brief meets the ground of those at work. Whoever gives the task holds it on purpose.
export function met(mine, { session, giver = '', self = '' } = {}) {
  const who = lines(session), above = who.up(giver), all = held(session, who).filter((m) => m.id !== self && !above.has(m.id) && !(self && who.kin(self, m.id))), same = [], near = [];
  for (const m of all) {
    const hit = new Set(), by = new Set();
    for (const a of mine) for (const b of [...m.claims, ...m.changes]) { const how = meets(a, b); if (how === 'same' && b.listed !== false) hit.add(say(b)); else if (how) by.add(say(b)); }
    if (hit.size) same.push({ who: m, on: [...hit] });
    const only = [...by].filter((x) => !hit.has(x)); if (only.length) near.push({ who: m, on: only });
  }
  return { same, near, others: all.filter((m) => m.open) };
}
export const told = (rows) => rows.map((r) => `${title(r.who)}: ${r.on.slice(0, 5).join(', ')}${r.on.length > 5 ? ` and ${r.on.length - 5} more` : ''}`);

// After an edit: remembers it, and says who else is changing the same declaration in another copy or was given it.
export async function step(e, f, hunks, was) {
  const c = await changed(f, hunks, was), who = lines(e.session_id), before = held(e.session_id, who), mine = before.find((m) => m.id === e.agent_id);
  appendLine(CHANGES, { t: Date.now(), id: e.agent_id, session: e.session_id, f: c.f, d: c.d, copy: c.copy, listed: c.listed });
  if (!c.listed) return [];
  const out = [];
  for (const m of before) {
    if (who.kin(e.agent_id, m.id)) continue;
    const twice = c.d.filter((d) => d && m.changes.some((x) => x.copy !== c.copy && x.f === c.f && x.d && low(x.d) === low(d))), theirs = c.d.filter((d) => d && !mine?.claims.some((a) => meets(a, { f: c.f, d }) === 'same') && m.claims.some((a) => a.d && meets(a, { f: c.f, d }) === 'same'));
    if (twice.length) out.push({ kind: 'twice', who: m, on: twice.map((d) => say({ f: c.f, d })) }); else if (theirs.length) out.push({ kind: 'theirs', who: m, on: theirs.map((d) => say({ f: c.f, d })) });
  }
  return out;
}
export function listing(session) {
  const all = held(session);
  return all.length ? all.map((m) => `${title(m)}${m.open ? '' : ', finished, copy not merged yet'}: ${[m.claims.length ? `may change ${m.claims.map(say).join(', ')}` : '', m.changes.length ? `has changed ${[...new Set(m.changes.map(say))].join(', ')}` : ''].filter(Boolean).join('; ') || 'nothing named'}`).join('\n') : 'Nobody holds any ground.';
}
