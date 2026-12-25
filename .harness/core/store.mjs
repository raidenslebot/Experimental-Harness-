// Reading and writing files that several processes share. What was read stays in memory and is read again only when the
// file has changed, so a process that keeps running answers from memory and is never out of date.
import fs from 'node:fs';
import path from 'node:path';
import { isInside, rel, STATE } from './places.mjs';
import { Problem } from './text.mjs';

const stat = (file) => { try { return fs.statSync(file); } catch { return null; } };
const sign = (s) => (s ? `${s.ino}:${s.size}:${s.mtimeMs}` : '');
export const signature = (file) => sign(stat(file));

export function read(file, fallback = null) {
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return fallback; }
}
function parse(file, text) { try { return JSON.parse(text); } catch (e) { throw new Problem(`${rel(file)} is not valid JSON: ${e.message}`); } }
// A fresh object every time, for callers that change it. A damaged file of the state, which a power cut can leave behind, is
// set aside and reported, and the work goes on with what "instead" makes of it, or without it. Anywhere else, and in the code
// that runs from the state, it is a mistake that somebody has to see.
export function readJson(file, fallback = null, instead = null) {
  const text = read(file);
  if (text === null) return fallback;
  try { return parse(file, text); } catch (e) {
    if (!isInside(file, STATE) || isInside(file, path.join(STATE, 'live'))) throw e;
    const aside = `${file}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.damaged`;
    try { fs.renameSync(file, aside); } catch { return instead ? instead() : fallback; }
    // Somebody may have written a good one since: that one goes back, unless there is a newer one by now.
    try { const good = JSON.parse(read(aside)); try { fs.linkSync(aside, file); } catch { /* there is a newer one */ } fs.rmSync(aside, { force: true }); return good; } catch { /* it is the damaged one */ }
    try { fs.appendFileSync(path.join(STATE, 'errors.log'), `${new Date().toISOString().slice(0, 19)}Z state: ${e.message} It is set aside as ${rel(aside)}\n`); } catch { /* nowhere to log */ }
    if (!instead) return fallback;
    const value = instead(); try { fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' }); } catch { /* there is a newer one */ }
    return value;
  }
}

// For what must not be guessed, such as which files are the project's own: damage is a mistake here too.
export const readSure = (file, fallback = null) => { const text = read(file); return text === null ? fallback : parse(file, text); };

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

const logs = new Map(), TAIL = 256;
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
  const part = readPart(file, l.end, s.size), stop = part.lastIndexOf(10) + 1;
  for (const line of part.subarray(0, stop).toString('utf8').replace(/^\uFEFF/, '').split('\n')) if (line.trim()) for (const o of objects(line)) l.rows.push(o);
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
// Write next to the target and rename, so that a reader never sees half a file. Windows can refuse a rename for a moment
// while another process has the file open, so retry briefly.
export function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmp, content);
  for (let pause = 1; ; pause *= 2) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (pause > 1024 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      sleep(pause);
    }
  }
}
export const writeJson = (file, value) => write(file, `${JSON.stringify(value, null, 2)}\n`);

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const mine = new Set(), ME = `${process.pid} ${Math.random().toString(36).slice(2)}`;
const age = (file) => { const s = stat(file); return s ? Date.now() - s.mtimeMs : 0; };
// Takes a named lock and returns the function that releases it. Short work waits for its turn; long work (wait: false) says
// that somebody else is at it. A lock whose process died, or that was left behind, is taken over. Never hold one across an
// await in code that serves many callers: inside one process nobody else could release it.
const LEFT = 30000, LONG = 40 * LEFT;
export function lock(name, { wait = true, dir = STATE } = {}) {
  const file = path.join(dir, `${name}.lock`);
  if (mine.has(file)) throw new Problem(`"${name}" is already under way here. Try again in a moment.`);
  fs.mkdirSync(dir, { recursive: true });
  for (let pause = 1; ; pause = Math.min(pause * 2, 256)) {
    try { fs.writeFileSync(file, ME, { flag: 'wx' }); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      const by = read(file), pid = Number.parseInt(by, 10), left = age(file) > (wait || !pid || pid === process.pid ? LEFT : LONG);
      // Between looking and taking over, somebody else may have done the same: then it is theirs.
      if ((left || (pid && !alive(pid))) && read(file) === by) { fs.rmSync(file, { force: true }); continue; }
      if (!wait) throw new Problem(`Another process is busy with "${name}". Try again in a moment.`);
      sleep(pause);
    }
  }
  mine.add(file);
  return () => { mine.delete(file); if (read(file) === ME) fs.rmSync(file, { force: true }); };
}
export function withLock(name, fn, options) {
  const release = lock(name, options);
  try { return fn(); } finally { release(); }
}
