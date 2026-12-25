// Faults found in lead/*, one test for each. Every one of them fails today. To run them: copy this file into .harness/tests
// and call node --test on it.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project } from './helper.mjs';

const H = 36e5, ZONE = '(America/Los_Angeles)';
const parsed = (p, list) => { const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { parseReset } = await import(${JSON.stringify(pathToFileURL(p.at('.harness/lead/usage.mjs')).href)}); process.stdout.write(JSON.stringify(${JSON.stringify(list)}.map(([v, b]) => { const r = parseReset(v, Date.parse(b)); return r ? new Date(r).toISOString().slice(0, 16) : null; })));`], { cwd: p.dir, env: { ...process.env, ...p.env }, encoding: 'utf8' }); return JSON.parse(r.stdout); };
test('a weekly reset has a day, and it is that day', (t) => {
  const p = project(t); assert.deepEqual(parsed(p, [[`Dec 28, 2pm ${ZONE}`, '2026-12-25T20:00:00Z'], ['Mon Dec 28 14:00 Etc/GMT+8', '2026-12-25T20:00:00Z'], [`Jan 2, 9am ${ZONE}`, '2026-12-29T20:00:00Z'], [`Tuesday at 9am ${ZONE}`, '2026-12-25T20:00:00Z']]), ['2026-12-28T22:00', '2026-12-28T22:00', '2027-01-02T17:00', '2026-12-29T17:00']);
});
test('a reset that is given as the time until then is understood', (t) => {
  const p = project(t); assert.deepEqual(parsed(p, [['in 3 hr 12 min', '2026-12-25T20:00:00Z'], ['3h 12m', '2026-12-25T20:00:00Z'], ['45 minutes', '2026-12-25T20:00:00Z']]), ['2026-12-25T23:12', '2026-12-25T23:12', '2026-12-25T20:45']);
});
test('what is no time of day is no reset time', (t) => { const p = project(t); assert.deepEqual(parsed(p, [['25:99', '2026-12-25T20:00:00Z'], ['17pm', '2026-12-25T20:00:00Z']]), [null, null]); });
test('the day on which the clocks go back has 25 hours', (t) => { const p = project(t); assert.deepEqual(parsed(p, [[`11:59pm ${ZONE}`, '2026-11-01T07:30:00Z']]), ['2026-11-02T07:59']); });
test('once the computer\'s clock is put right, the old correction counts no more, and later readings are taken in', (t) => {
  const p = project(t), resets = Date.now() + 3 * H, limits = (used) => p.put('.harness/state/limits.json', JSON.stringify({ at: Date.now(), limits: [{ kind: 'five_hour', percentUsed: used, resetsAt: resets }] })), used = () => /(\d+)% used/.exec(`${p.pipe('UserPromptSubmit', { prompt: 'go on' })?.hookSpecificOutput?.additionalContext}`)?.[1];
  // The clock was 8 hours behind when a server was asked last. Since then somebody has put it right, and nobody has asked again.
  p.put('.harness/state/clock.json', JSON.stringify({ at: new Date(Date.now() - 8 * H - 6e4).toISOString(), host: 'x', offMs: 8 * H })); limits(40); used();
  p.put('.harness/state/clock.json', JSON.stringify({ at: new Date().toISOString(), host: 'x', offMs: 0 })); limits(60); assert.equal(used(), '60');
});
test('of two chats that write their first message at the same moment, one leads and the other one hears it', async (t) => {
  const p = project(t, {}, { own: { oneLeader: true } }), said = (s) => new Promise((done) => { const c = spawn(process.execPath, ['.harness/h.mjs', 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env }, stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('exit', () => done(out)); c.stdin.end(JSON.stringify({ session_id: s, transcript_path: p.chat(s).transcript, cwd: p.dir, hook_event_name: 'UserPromptSubmit', prompt: `hello from ${s}` })); });
  const rm = await import('node:fs'); let both = 0;
  for (let i = 0; i < 12; i += 1) { rm.rmSync(p.at('.harness/state/leader.json'), { force: true }); const r = await Promise.all([said(`a${i}`), said(`b${i}`)]); if (r.filter((x) => /Another chat of this project leads/.test(x)).length !== 1) both += 1; }
  assert.equal(both, 0, `${both} of 12 times both took the lead`);
});
