// Disk space is a budget. What the harness makes in the system's temp folder (copies for gate runs, installs, runs of the
// weighing) is measured; when the disk gets tight the human hears it, and nothing is said while there is room.
// `h space clear` renames those copies into a bin of the harness on the same drive, and `h space back <id>` puts them back.
// Nothing else in the temp folder is looked at, and nothing is deleted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { now, plural, Problem, read, ROOT, short, STATE, writeJson } from '../core/util.mjs';

const MADE = ['h-index-', 'h-weigh-', 'h-gate-', 'h-base-', 'h-play-', 'h-install-'];
export const BIN = path.join(STATE, 'space-bin'), NOTE = 'list.json';
// Below this much free room on the drive of the project, the human is told. HARNESS_SPACE_LOW (bytes) moves the line.
export const low = () => Number(process.env.HARNESS_SPACE_LOW) || 20 * 2 ** 30;

const free = (p = ROOT) => { try { const s = fs.statfsSync(p); return s.bavail * s.bsize; } catch { return null; } };
// The one check that runs at the start of a copy: one call to the drive, no walk.
export function tight() {
  const f = free();
  return f !== null && f < low() ? `The disk is tight: ${short(f)} free on the drive of the project. Look at it with h space, and move what the harness made away with h space clear.` : '';
}
const made = () => {
  try { return fs.readdirSync(os.tmpdir(), { withFileTypes: true }).filter((e) => e.isDirectory() && MADE.some((p) => e.name.startsWith(p))).map((e) => path.join(os.tmpdir(), e.name)); } catch { return []; }
};
// A folder's bytes, by walking it; links are counted as nothing.
function size(p) {
  let n = 0;
  let list = []; try { list = fs.readdirSync(p, { withFileTypes: true }); } catch { return 0; } // gone while it was counted
  for (const e of list) {
    const f = path.join(p, e.name);
    try { if (e.isDirectory()) n += size(f); else if (e.isFile()) n += fs.statSync(f).size; } catch { /* gone meanwhile */ }
  }
  return n;
}
const notes = (id) => { try { const n = JSON.parse(read(path.join(BIN, id, NOTE))); return Array.isArray(n?.things) ? n : null; } catch { return null; } };

// Sizes of what the harness made, and the room left. Walks only when asked.
export function report() {
  const f = free(), rows = made().map((p) => ({ p, bytes: size(p) }));
  const head = f === null ? 'The room on the drive of the project could not be read.' : `${short(f)} free on the drive of the project${f < low() ? ', and that is tight' : ''}.`;
  if (!rows.length) return `${head} The harness has made nothing in the temp folder.`;
  return `${head} The harness made ${plural(rows.length, 'copy', 'copies')} in the temp folder, ${short(rows.reduce((a, r) => a + r.bytes, 0))} in all:\n${rows.map((r) => `- ${path.basename(r.p)}  ${short(r.bytes)}`).join('\n')}\nh space clear moves them into ${path.relative(ROOT, BIN)}; h space back <id> returns them.`;
}

// Everything the harness made goes into one bin, or nothing does; each folder is renamed, never deleted.
export function clear() {
  // A copy written in the last ten minutes may belong to a run that is still going: it stays where it is.
  const items = made().filter((p) => { try { return Date.now() - fs.statSync(p).mtimeMs > 10 * 60e3; } catch { return false; } });
  if (!items.length) return 'Nothing the harness made is idle in the temp folder.';
  const id = `${now().replace(/[-:Z]/g, '').replace('T', '-')}-${Math.random().toString(36).slice(2, 6)}`, dir = path.join(BIN, id);
  const things = items.map((p, i) => ({ from: p, as: `${i}-${path.basename(p)}` }));
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, NOTE), { at: Date.now(), things });
  for (const [i, x] of things.entries()) {
    try { fs.renameSync(x.from, path.join(dir, x.as)); } catch (e) {
      for (const y of things.slice(0, i).reverse()) fs.renameSync(path.join(dir, y.as), y.from);
      fs.rmSync(path.join(dir, NOTE), { force: true }); try { fs.rmdirSync(dir); } catch { /* not empty */ }
      throw new Problem(`Nothing was moved.\n- ${x.from}: ${e.message}`);
    }
  }
  return `Moved ${plural(things.length, 'copy', 'copies')} away. To take them back: h space back ${id}`;
}

// Everything of one clear goes back to the temp folder, or nothing does if something new stands there.
export function back(id) {
  const n = /^[\w-]+$/.test(id || '') ? notes(id) : null;
  if (!n) throw new Problem(`Nothing is in the space bin under "${id || ''}". h space lists what is.`);
  const dir = path.join(BIN, id), taken = n.things.filter((x) => fs.existsSync(x.from)).map((x) => x.from);
  if (taken.length) throw new Problem(`Nothing was put back, because something new stands there: ${taken.join(', ')}.`);
  for (const x of n.things) {
    try { fs.renameSync(path.join(dir, x.as), x.from); } catch (e) { throw new Problem(`${x.from} did not go back: ${e.message}. It is still in the bin; repeat h space back ${id} for what is left.`); }
  }
  fs.rmSync(path.join(dir, NOTE), { force: true }); try { fs.rmdirSync(dir); } catch { /* somebody put something of their own there */ }
  return `Back in the temp folder: ${plural(n.things.length, 'copy', 'copies')}.`;
}
export const run = (args) => {
  const [a, b] = args;
  if (!a) return report();
  if (a === 'clear') return clear();
  if (a === 'back') return back(b);
  throw new Problem('h space  shows the room and what the harness made | h space clear  moves that into the bin | h space back <id>  takes it back');
};
