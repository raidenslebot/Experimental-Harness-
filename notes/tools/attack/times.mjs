// Reset times in every form, in zones with and without daylight saving, around the change of the clocks.
import { ROOT } from './kit.mjs'; import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os';
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'h-t-')); process.env.HARNESS_STATE = d; process.env.HARNESS_LEDGER = d;
const { parseReset, showTime } = await import(path.join(ROOT, '.harness/lead/usage.mjs'));
const T = (v, base, want, why) => { const r = parseReset(v, Date.parse(base)), w = want && Date.parse(want); console.log(`${r === w || (r === null && !want) ? 'holds ' : 'BREAKS'} ${JSON.stringify(v)} at ${base}: ${r ? new Date(r).toISOString() : r}${r === w ? '' : `, wanted ${want}`} ${why || ''}`); };
const LA = '(America/Los_Angeles)';
T(`2:30pm ${LA}`, '2026-12-25T20:00:00Z', '2026-12-25T22:30:00Z'); T(`12am ${LA}`, '2026-12-25T20:00:00Z', '2026-12-26T08:00:00Z'); T(`12pm ${LA}`, '2026-12-25T10:00:00Z', '2026-12-25T20:00:00Z');
T(`0:30 ${LA}`, '2026-12-25T20:00:00Z', '2026-12-26T08:30:00Z'); T('14:00 Etc/GMT+8', '2026-12-25T20:00:00Z', '2026-12-25T22:00:00Z'); T('2pm UTC', '2026-12-25T10:00:00Z', '2026-12-25T14:00:00Z');
// clocks go forward on 2027-03-14 at 2am, back on 2026-11-01 at 2am
T(`3:10am ${LA}`, '2027-03-14T08:00:00Z', '2027-03-14T10:10:00Z', 'the night the clocks go forward'); T(`1:30am ${LA}`, '2026-11-01T07:00:00Z', '2026-11-01T08:30:00Z', 'the night they go back, the first one'); T(`1:30am ${LA}`, '2026-11-01T08:45:00Z', '2026-11-01T09:30:00Z', 'and the second one'); T(`11:59pm ${LA}`, '2026-11-01T07:30:00Z', '2026-11-02T07:59:00Z', 'a day of 25 hours');
T(`6:59am ${LA}`, '2026-10-31T14:00:00Z', '2026-11-01T14:59:00Z', '24 h 59 min away');
T('2:30pm (Asia/Kathmandu)', '2026-12-25T00:00:00Z', '2026-12-25T08:45:00Z'); T('2:30pm (Australia/Lord_Howe)', '2026-12-25T00:00:00Z', '2026-12-25T03:30:00Z');
// weekly limits carry a day
T(`Dec 28, 2pm ${LA}`, '2026-12-25T20:00:00Z', '2026-12-28T22:00:00Z', 'weekly'); T(`Mon Dec 28 14:00 Etc/GMT+8`, '2026-12-25T20:00:00Z', '2026-12-28T22:00:00Z', 'weekly'); T(`Jan 2, 9am ${LA}`, '2026-12-29T20:00:00Z', '2027-01-02T17:00:00Z', 'weekly, across the year'); T('Tuesday at 9am', '2026-12-25T20:00:00Z', null, 'a day of the week: unknown is better than wrong');
T('in 3 hr 12 min', '2026-12-25T20:00:00Z', '2026-12-25T23:12:00Z'); T('3h 12m', '2026-12-25T20:00:00Z', '2026-12-25T23:12:00Z'); T('45 minutes', '2026-12-25T20:00:00Z', '2026-12-25T20:45:00Z');
T(1798236000, '2026-12-25T20:00:00Z', new Date(1798236000000).toISOString()); T('2026-12-25T22:00:00', '2026-12-25T20:00:00Z', null, 'without a zone it is this computer\'s'); T('nonsense', '2026-12-25T20:00:00Z', null); T('25:99', '2026-12-25T20:00:00Z', null); T('17pm', '2026-12-25T20:00:00Z', null, '');
console.log(showTime(Date.parse('2026-12-25T22:30:00Z'), 'America/Los_Angeles'), '|', process.env.TZ);
fs.rmSync(d, { recursive: true });
