// Reading and writing files that several processes share. What was read stays in memory and is read again only when the
// file has changed, so a process that keeps running answers from memory and is never out of date.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isInside, rel, STATE } from './places.mjs';
import { beat } from './pulse.mjs';
import { Problem, sha } from './text.mjs';

const stat = (file) => { try { return fs.statSync(file); } catch { return null; } };
const sign = (s) => (s ? `${s.ino}:${s.size}:${s.mtimeMs}` : '');
export const signature = (file) => sign(stat(file));

export function read(file, fallback = null) {
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return fallback; }
}
// like: what stands in for the file where there is none. Where that is an object or a list, the file has to hold the same.
const kind = (v) => (Array.isArray(v) ? 'a list' : v && typeof v === 'object' ? 'an object' : '');
function parse(file, text, like = null) {
  let v; try { v = JSON.parse(text); } catch (e) { throw new Problem(`${rel(file)} is not valid JSON: ${e.message}`); }
  if (kind(like) && kind(v) !== kind(like)) throw new Problem(`${rel(file)} has to hold ${kind(like)}, and it holds ${text.trim().slice(0, 20)}`);
  return v;
}
// A fresh object every time, for callers that change it. A damaged file of the state, which a power cut can leave behind, is
// set aside and reported, and the work goes on with what "instead" makes of it, or without it. Anywhere else, and in the code
// that runs from the state, it is a mistake that somebody has to see.
export function readJson(file, fallback = null, instead = null) {
  const text = read(file);
  if (text === null) return fallback;
  try { return parse(file, text, fallback); } catch (e) {
    if (!isInside(file, STATE) || isInside(file, path.join(STATE, 'live'))) throw e;
    const aside = `${file}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.damaged`;
    try { fs.renameSync(file, aside); } catch { return instead ? instead() : fallback; }
    // Somebody may have written a good one since: that one goes back, unless there is a newer one by now.
    try { const good = parse(file, read(aside), fallback); try { fs.linkSync(aside, file); } catch { /* there is a newer one */ } fs.rmSync(aside, { force: true }); return good; } catch { /* it is the damaged one */ }
    try { fs.appendFileSync(path.join(STATE, 'errors.log'), `${new Date().toISOString().slice(0, 19)}Z state: ${e.message} It is set aside as ${rel(aside)}\n`); } catch { /* nowhere to log */ }
    if (!instead) return fallback;
    const value = instead(); try { fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' }); } catch { /* there is a newer one */ }
    return value;
  }
}

// For what must not be guessed, such as which files are the project's own: damage is a mistake here too.
export const readSure = (file, fallback = null) => { const text = read(file); return text === null ? fallback : parse(file, text, fallback); };

const memory = new Map();
// What make() found out from these files, kept until one of them changes. Everyone gets the same object: don't change it.
export function kept(key, files, make) {
  const now = [].concat(files).map(signature).join('|'), old = memory.get(key);
  if (old && old.now === now) return old.value;
  const value = make();
  memory.set(key, { now, value });
  return value;
}
export const keptJson = (file, fallback = null) => kept(`json ${file}`, file, () => readJson(file, fallback));

const logs = new Map(), TAIL = 256, PIECE = 2 ** 26;
function readPart(file, from, to) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(to - from); let n = 0; while (n < b.length) { const got = fs.readSync(fd, b, n, b.length - n, from + n); if (!got) break; n += got; } return b.subarray(0, n); } finally { fs.closeSync(fd); }
}
const object = (text) => { try { return Object.freeze(JSON.parse(text)); } catch { return null; } };
// Two rows on one line come from a file whose last line had no end when the next one was added: both count.
function objects(line) {
  const one = object(line), out = []; let from = 0;
  if (one) return [one];
  for (let i = line.indexOf('}{'); i >= 0; i = line.indexOf('}{', i + 1)) { const o = object(line.slice(from, i + 1)); if (o) { out.push(o); from = i + 1; } }
  const last = from ? object(line.slice(from)) : null;
  return last ? [...out, last] : out;
}
// The rows of a file that only grows, one JSON object per line. Only what was added since the last time is read. A damaged
// line is skipped, because several processes append at once. Rows are frozen: they are shared.
export function readLines(file) {
  const s = stat(file);
  if (!s) { logs.delete(file); return []; }
  let l = logs.get(file);
  if (l && l.sign === sign(s)) return all(l);
  const grown = l && l.ino === s.ino && s.size > l.size && readPart(file, Math.max(0, l.end - TAIL), l.end).equals(l.tail);
  if (!grown) l = { rows: [], end: 0 };
  // In pieces, because no text can be longer than 512 MB, and a few long logs pasted into messages come to more than that.
  let part, stop;
  for (let size = PIECE; ; l.end += stop) {
    part = readPart(file, l.end, Math.min(s.size, l.end + size)); stop = part.lastIndexOf(10) + 1; const ends = l.end + part.length >= s.size;
    if (!stop && !ends) { size *= 2; continue; }
    let rows = 0;
    for (const line of part.subarray(0, stop).toString('utf8').replace(/^\uFEFF/, '').split('\n')) {
      if (rows++ % 256 === 0) beat();
      if (line.trim()) for (const o of objects(line)) l.rows.push(o);
    }
    if (ends) break;
    size = PIECE;
  }
  // A last line without its line end may still be growing: it counts now and is read again next time.
  const rest = part.subarray(stop).toString('utf8');
  l.end += stop; l.last = object(rest);
  Object.assign(l, { ino: s.ino, size: s.size, sign: sign(s), tail: readPart(file, Math.max(0, l.end - TAIL), l.end) });
  logs.set(file, l);
  return all(l);
}
const all = (l) => (l.last ? [...l.rows, l.last] : l.rows.slice());
// After a line that was cut off in the middle the next one starts on a line of its own, or both would be lost.
export function appendLine(file, ...values) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a+');
  try {
    const { size } = fs.fstatSync(fd), last = Buffer.alloc(1);
    const cut = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10;
    fs.appendFileSync(fd, `${cut ? '\n' : ''}${values.map((v) => `${JSON.stringify(v)}\n`).join('')}`);
  } finally { fs.closeSync(fd); }
}

export function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
// Windows can refuse to rename or remove a file for a moment while another process has it open, so try again briefly.
function patient(fn) {
  for (let pause = 1; ; pause *= 2) try { return fn(); } catch (e) { if (pause > 1024 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; sleep(pause); }
}
// Write next to the target and rename, so that a reader never sees half a file.
export function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  try { fs.writeFileSync(tmp, content); patient(() => fs.renameSync(tmp, file)); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
export const writeJson = (file, value) => write(file, `${JSON.stringify(value, null, 2)}\n`);

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// A process number says something only where it was given: the same folder can be open in Windows and in a Linux beside it.
const HERE = sha(`${process.platform} ${os.hostname()}`, 6), mine = new Set(), ME = `${process.pid} ${Math.random().toString(36).slice(2)} ${HERE}`;
const LEFT = 30000, LONG = 40 * LEFT, LOOK = LEFT / 60, GIVE_UP = 3000;
// Whose lock this is and which one: a lock that was given back and taken again is another one, also for the same process.
function holder(file) {
  const s = stat(file), by = read(file); if (!s || by === null) return null;
  const [pid, , where] = by.split(' ');
  return { by, id: `${by} ${sign(s)}`, pid: Number.parseInt(pid, 10), here: !where || where === HERE, age: Math.abs(Date.now() - s.mtimeMs) };
}
function put(file) {
  const fd = fs.openSync(file, 'wx');
  // On a full disk the file is there and empty. Left like that it would hold everybody up.
  try { fs.writeSync(fd, ME); } catch (e) { fs.rmSync(file, { force: true }); throw e; } finally { fs.closeSync(fd); }
}
// Removes this very lock and no other. Between looking and removing, somebody else may have removed it, and a third one holds
// the next one by now. So there is one turn for each lock that was left behind: whoever has it looks again, and nobody else
// may remove that lock. Whoever dies in their turn leaves a lock like any other, and that one goes the same way.
function clear(file, id) {
  const free = lock(`turn-${sha(`${file} ${id}`)}`, { dir: path.dirname(file) });
  try { if (holder(file)?.id === id) patient(() => fs.rmSync(file, { force: true })); } finally { free(); }
}
// Takes a named lock and returns the function that releases it. Short work waits for its turn; long work (wait: false) says
// that somebody else is at it. A lock whose process died is taken over at once. One whose process seems to live is taken over
// when it is far too old, but not on the word of the clock alone, which somebody may just have set: it has to stand there
// unchanged for a while too. Never hold one across an await in code that serves many callers: inside one process nobody else
// could release it.
export function lock(name, { wait = true, dir = STATE } = {}) {
  const file = path.join(dir, `${name}.lock`);
  if (mine.has(file)) throw new Problem(`"${name}" is already under way here. Try again in a moment.`);
  fs.mkdirSync(dir, { recursive: true });
  for (let pause = 1, seen = null, since = performance.now(); ; pause = Math.min(pause * 2, 256)) {
    try { put(file); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      const h = holder(file); if ((h?.id || '') !== seen) { seen = h?.id || ''; since = performance.now(); }
      const watched = performance.now() - since, old = h && h.age > (wait || !h.pid || h.pid === process.pid ? LEFT : LONG);
      if (h && ((h.pid && h.here && !alive(h.pid)) || (old && watched >= LOOK))) { clear(file, h.id); continue; }
      // Nobody holds it, and still it can't be taken: nobody may write here, and waiting would never end.
      if (!h && watched > GIVE_UP) throw e;
      if (!wait && h && !old) throw new Problem(`Another process is busy with "${name}". Try again in a moment.`);
      sleep(Math.min(pause, LOOK)); beat();
    }
  }
  const since = performance.now(); mine.add(file);
  return () => {
    mine.delete(file); const h = holder(file); if (h ? h.by !== ME : !fs.existsSync(file)) return;
    // Held for so long that somebody may be taking it over right now: then one after the other.
    if (!h || performance.now() - since < LOOK / 2) patient(() => fs.rmSync(file, { force: true })); else clear(file, h.id);
  };
}
// What a thread that was cut off in the middle held. Its process lives on, so nobody could see by its number that it is gone.
export const HOLDER = ME;
export function release(who, dir = STATE) {
  let all = []; try { all = fs.readdirSync(dir).filter((f) => f.endsWith('.lock')); } catch { /* nothing was ever held here */ }
  for (const f of all.map((x) => path.join(dir, x))) { const h = holder(f); if (who && h?.by === who) clear(f, h.id); }
}
export function withLock(name, fn, options) {
  const free = lock(name, options);
  try { return fn(); } finally { free(); }
}
