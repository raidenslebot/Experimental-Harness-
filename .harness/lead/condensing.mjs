// How often each mind's memory was condensed: the lines h stats shows per mind and per hour, and the warning h doctor gives
// when one mind condenses more than twice within an hour. Read from the events file, where run/events.mjs writes each one.
import path from 'node:path';
import { readLines, STATE } from '../core/util.mjs';

const EVENTS = path.join(STATE, 'events.jsonl');
const HOUR = 36e5, TOO_OFTEN = 2;
const hourOf = (t) => new Date(Math.floor(t / HOUR) * HOUR).toISOString().slice(0, 16) + 'Z';

// mind -> hour -> how many condensings, for the events since the given time (and of one session, if one is given).
export function condensings({ since = 0, session } = {}) {
  const per = new Map();
  for (const e of readLines(EVENTS)) {
    if (e.k !== 'condensed' || !(e.t >= since) || (session && e.s !== session)) continue;
    const hours = per.get(e.mind) || new Map(), h = hourOf(e.t);
    hours.set(h, (hours.get(h) || 0) + 1);
    per.set(e.mind, hours);
  }
  return per;
}

// The stats lines: the total per mind, then the hours in which each mind condensed.
export function condensingLines(opts = {}) {
  const per = condensings(opts);
  if (!per.size) return [];
  const total = [...per].map(([mind, hours]) => `${mind} ${[...hours.values()].reduce((a, b) => a + b, 0)}`);
  const hours = [...per].flatMap(([mind, hrs]) => [...hrs].sort((a, b) => a[0].localeCompare(b[0])).map(([h, n]) => `${mind} ${n} at ${h}`));
  return [`Condensings: ${total.join(', ')}`, `Condensings per hour: ${hours.join(', ')}`];
}

// The doctor's warnings: a mind condensed more than twice in the last hour.
export function condensingWarnings(at = Date.now()) {
  const recent = condensings({ since: at - HOUR });
  return [...recent].filter(([, hours]) => [...hours.values()].reduce((a, b) => a + b, 0) > TOO_OFTEN).map(([mind]) => `${mind} was condensed more than twice in the last hour. A mind that is condensed this often had too much to hold: look at its task first. Stats: h stats`);
}
