// A lead below tier 1 waits here for its helpers, inside its turn and without a paid step: node wait.mjs [--all] [--max <seconds>] [--session <id>]
// It returns when one of them has finished (--all: when nobody works any more), when a message has come in, or when the time is up.
// Ending the turn instead would send an empty report to the lead above, who pays for reading it.
import fs from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { open } from './spend.mjs';

export function look(db, id) {
  const rows = db.prepare('select id, title, time_busy b, time_idle i from session_v2 where parent_id = ?').all(id);
  return { busy: rows.filter((r) => (r.b || 0) > (r.i || 0)), idle: rows.filter((r) => (r.b || 0) <= (r.i || 0)), mail: db.prepare('select count(*) n from session_inbox where session_id = ?').get(id).n };
}
export async function wait(db, id, { all = false, max = 570, every = 3 } = {}) {
  const end = Date.now() + max * 1000, first = look(db, id), was = new Set(first.busy.map((r) => r.id)), names = (rows) => rows.map((r) => r.title).join(', ');
  if (!first.busy.length) return 'Nobody works for you any more.';
  for (;;) {
    const now = look(db, id), done = now.idle.filter((r) => was.has(r.id));
    if (!now.busy.length) return `All have finished: ${names(done)}. Their reports are with you now.`;
    if (now.mail || (!all && done.length)) return `${done.length ? `Finished: ${names(done)}.` : 'Something has come in for you.'} Still working: ${names(now.busy)}.`;
    if (Date.now() >= end) return `Still working: ${names(now.busy)}. Wait again, or look into one of them if its time is unusual.`;
    await pause(every * 1000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const option = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? '' : process.argv[i + 1]; }, id = option('session') || process.env.OPENCODE_SESSION_ID;
  if (!id) throw new Error('Whose helpers? OPENCODE_SESSION_ID is not set.');
  console.log(await wait(open(), id, { all: process.argv.includes('--all'), max: Number(option('max')) || 570 }));
}
