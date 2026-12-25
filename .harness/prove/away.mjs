// Deleting that can be taken back. A thing is renamed into a bin on the same drive, which takes one step however big it is.
// Nothing is looked into on the way, so a folder that is only linked from elsewhere loses its link here and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { fill } from '../know/search.mjs';
import { abs, HOME, isInside, LEDGER, LESSONS, now, plural, Problem, read, rel, ROOT, short, slash, STATE, writeJson } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

export const BIN = path.join(STATE, 'away');
const NOTE = 'list.json', home = (thing) => path.join(ROOT, thing.from);
// What lies there, a link as the link it is, or null.
const lies = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
// The first thing above it in the project that is no folder of its own: a link into somewhere else, or a file by now.
function above(full) {
  for (let d = path.dirname(full); isInside(d, ROOT) && path.relative(ROOT, d); d = path.dirname(d)) if (lies(d)?.isDirectory() === false) return d;
  return '';
}
const reason = (e) => ({ EPERM: 'it is open in a program or protected', EACCES: 'it is open in a program or protected', EBUSY: 'it is open in a program', ENOENT: 'it is gone', EXDEV: 'it lies on another drive than the bin' })[e.code] || e.message;
const note = (id) => { try { const n = JSON.parse(read(path.join(BIN, id, NOTE))); return Array.isArray(n?.things) ? n : null; } catch { return null; } };
const close = (dir) => { fs.rmSync(path.join(dir, NOTE), { force: true }); try { fs.rmdirSync(dir); } catch { /* somebody put something of their own there */ } };

// Looks at every target first and moves nothing if one of them is wrong.
export function away(targets) {
  const top = real(ROOT), own = [HOME, STATE, LEDGER, LESSONS].map(real), bad = [], good = new Set();
  for (const t of targets) {
    const full = abs(t), s = t.trim() ? lies(full) : null;
    if (!s) { bad.push(!t.trim() ? 'one name is empty' : `${t}: ${/[*?$%]/.test(t) ? 'write the exact name, without a pattern or a variable' : 'not there'}`); continue; }
    // The name as the drive has it, so that it comes back spelled the same.
    const p = s.isSymbolicLink() ? path.join(real(path.dirname(full)), path.basename(full)) : real(full), r = path.relative(top, p);
    if (above(full)) bad.push(`${t}: ${rel(above(full))} is a link. Name the thing where it really lies`);
    else if (!r) bad.push(`${t}: the project itself`);
    else if (!isInside(p, top)) bad.push(`${t}: outside the project`);
    else if (/^\.(?:git|harness)$/i.test(r.split(path.sep)[0]) || own.some((o) => isInside(p, o) || isInside(o, p))) bad.push(`${t}: the history and the harness stay where they are`);
    else good.add(r);
  }
  if (bad.length) throw new Problem(`Nothing was moved.\n${bad.map((b) => `- ${b}`).join('\n')}`);
  const things = [...good].filter((r) => ![...good].some((o) => o !== r && isInside(r, o))).map((r, i) => ({ from: slash(r), as: `${i}-${path.basename(r)}` }));
  const id = `${now().replace(/[-:Z]/g, '').replace('T', '-')}-${Math.random().toString(36).slice(2, 6)}`, dir = path.join(BIN, id);
  // The list comes first: whatever happens in between, back() finds what is here already.
  writeJson(path.join(dir, NOTE), { at: Date.now(), things });
  for (const [i, x] of things.entries()) {
    try { fs.renameSync(home(x), path.join(dir, x.as)); } catch (e) {
      for (const y of things.slice(0, i).reverse()) fs.renameSync(path.join(dir, y.as), home(y));
      close(dir); throw new Problem(`Nothing was moved.\n- ${x.from}: ${reason(e)}`);
    }
  }
  return `Moved away: ${things.map((x) => x.from).join(', ')}. To take it back: h back ${id}`;
}
// Everything of one move goes back where it was, or nothing does if something new stands there.
export function back(id) {
  const n = /^[\w-]+$/.test(id || '') ? note(id) : null, dir = path.join(BIN, id || ''), there = n?.things.filter((x) => lies(path.join(dir, x.as))) || [];
  if (!there.length) throw new Problem(`Nothing is away under "${id || ''}". h away list shows what is.`);
  const taken = there.map((x) => (lies(home(x)) ? home(x) : above(home(x)))).filter(Boolean);
  if (taken.length) throw new Problem(`Nothing was put back, because something new stands there: ${[...new Set(taken)].map(rel).join(', ')}. Move that away first.`);
  for (const x of there) {
    try { fs.mkdirSync(path.dirname(home(x)), { recursive: true }); fs.renameSync(path.join(dir, x.as), home(x)); } catch (e) { throw new Problem(`${x.from} did not go back: ${reason(e)}. It is still away; repeat h back ${id} for what is left.`); }
  }
  close(dir);
  return `Back in place: ${there.map((x) => x.from).join(', ')}.`;
}
// One line for each thing, the newest move first. A folder is counted by what lies directly in it.
export function list(budget) {
  const size = (p, s) => (s.isSymbolicLink() ? 'a link' : s.isDirectory() ? plural(fs.readdirSync(p).length, 'entry', 'entries') : `${short(s.size)} bytes`);
  const all = (lies(BIN) ? fs.readdirSync(BIN) : []).map((id) => ({ id, ...note(id) })).filter((n) => n.things).sort((a, b) => b.at - a.at);
  const rows = all.flatMap((n) => n.things.map((x) => { const p = path.join(BIN, n.id, x.as), s = lies(p); return s && `${n.id}  ${x.from}  ${size(p, s)}`; }).filter(Boolean));
  if (!rows.length) return `Nothing is away. The bin is ${rel(BIN)}.`;
  return `The bin is ${rel(BIN)}. h back <id> returns everything with that id. Nothing here empties it; the human does that by hand.\n${fill(rows, budget ? need('answer.size', budget) : value('answer.size') ?? Infinity, 'Raise --budget.').text}`;
}
