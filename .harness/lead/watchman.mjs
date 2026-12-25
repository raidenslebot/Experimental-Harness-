// The watchman's judgement, apart from the loop that looks: when the lead is woken. It takes the clock and the free disk as
// facts, so that the same judgement is tested with a fake clock. Every threshold is a value of the harness: h values.
import fs from 'node:fs';
import path from 'node:path';
import { need } from '../core/values.mjs';
import { STATE } from '../core/util.mjs';

const MIN = 6e4;
export const freeGB = (where = STATE) => { const s = fs.statfsSync(path.parse(path.resolve(where)).root); return (s.bavail * s.bsize) / 2 ** 30; };
export const thresholds = () => ({ stand: need('watch.stand'), nobody: need('watch.nobody'), free: need('watch.free') });

// st keeps what was said, so that each thing is said once until it changes: work resumes, the mind moves on, the disk is freed.
// rows: the minds of the session (look()), each with a step.at time; a stopped one is not at work.
export function watchStep(st, { now, rows, free, reset }, th) {
  const said = [], working = rows.filter((r) => !r.stopped);
  if (working.length) { st.idle = null; st.told.delete('nobody'); } else if (st.idle === null || st.idle === undefined) st.idle = now;
  if (!working.length && now - st.idle >= th.nobody * MIN && !st.told.has('nobody')) { st.told.add('nobody'); said.push('Nobody is at work.'); }
  const standing = new Set();
  for (const r of working) {
    const key = `stand ${r.id}`;
    if (now - r.step.at < th.stand * MIN) continue;
    standing.add(key);
    if (!st.told.has(key)) { st.told.add(key); said.push(`${r.role} ${r.name || r.id} stands still for a long time, last: ${r.step.text}`); }
  }
  for (const key of [...st.told]) if (key.startsWith('stand ') && !standing.has(key)) st.told.delete(key);
  if (free < th.free) { if (!st.told.has('disk')) { st.told.add('disk'); said.push('The disk runs low.'); } } else st.told.delete('disk');
  if (reset) { if (!st.told.has('reset')) { st.told.add('reset'); said.push('A five-hour limit was reset.'); } } else st.told.delete('reset');
  return said;
}
export const fresh = () => ({ idle: null, told: new Set() });

// One line for h usage: signs only, no counts and no times.
export function watchLine(rows, free = freeGB()) {
  const working = rows.filter((r) => !r.stopped);
  const standing = working.some((r) => Date.now() - r.step.at >= thresholds().stand * MIN);
  const what = !working.length ? 'no mind is at work' : standing ? 'a mind stands still' : 'work goes on';
  return `Watch: ${what}${free < thresholds().free ? ', the disk runs low' : ''}.`;
}
