// Faults found in human/* and run/systems/human.mjs, one test for each. Every one of them fails today. To run them: copy this
// file into .harness/tests and call node --test on it.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { asked, context, project, refusal, step } from './helper.mjs';

const LOG = '.harness/ledger/human/messages.jsonl', said = (p) => p.read(LOG).trim().split('\n').flatMap((l) => { try { return [JSON.parse(l).text]; } catch { return []; } });
const event = (p, name, input = {}, env = {}) => new Promise((done) => { const c = spawn(process.execPath, ['.harness/h.mjs', 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('exit', () => done(out ? JSON.parse(out) : null)); c.stdin.end(JSON.stringify({ session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name: name, ...input })); });

test('stops at the same moment are all noted', async (t) => {
  const p = project(t); await Promise.all(Array.from({ length: 12 }, (_, i) => event(p, 'Interrupt', { source: 'user', reason: `stop ${i}` })));
  assert.equal(JSON.parse(p.read('.harness/state/human-around.json')).interrupts.length, 12);
});
test('a message whose line a power cut destroyed comes back from the chat\'s own record', (t) => {
  const p = project(t), says = (text) => { p.lines(p.transcript, [{ ...asked(text), uuid: `u-${text}` }]); p.hook('UserPromptSubmit', { prompt: text }); p.hook('Stop', { last_assistant_message: 'Done.' }); };
  for (const text of ['one', 'two', 'three']) says(text);
  const all = fs.readFileSync(p.at(LOG)), at = all.subarray(0, -1).lastIndexOf(10) + 1; fs.writeFileSync(p.at(LOG), Buffer.concat([all.subarray(0, at), Buffer.alloc(all.length - at)]));
  says('four'); assert.deepEqual(said(p).sort(), ['four', 'one', 'three', 'two']);
});
for (const [name, copy] of Object.entries({ 'under the same ids': (x) => x, 'under new ids': (x) => ({ ...x, uuid: `new-${x.uuid}` }) })) test(`a chat that was split off from another one, ${name}, brings no message twice and is not taken for one from before the harness`, (t) => {
  const p = project(t), rows = []; p.hook('SessionStart', { source: 'startup' });
  for (const [i, text] of ['one', 'two', 'three'].entries()) { const u = { ...asked(text), uuid: `u-${i}` }, a = { ...step(`m${i}`, { output_tokens: 5 }, [{ type: 'text', text: 'ok' }]), uuid: `a-${i}` }; rows.push(u, a); p.lines(p.transcript, [u, a]); p.hook('UserPromptSubmit', { prompt: text }); p.hook('Stop', { last_assistant_message: 'ok' }); }
  const c = p.chat('s2'); p.lines(c.transcript, rows.map(copy)); const told = context(c.hook('SessionStart', { source: 'resume' }));
  assert.deepEqual(said(p), ['one', 'two', 'three']); assert.doesNotMatch(told, /older than the harness/);
});
test('on a full disk no review can be stored, so the step that makes room does not wait for one', (t) => {
  const p = project(t, { 'full.mjs': 'import fs from \'node:fs\';\nconst no = () => { throw Object.assign(new Error(\'ENOSPC: no space left on device, write\'), { code: \'ENOSPC\' }); };\nObject.assign(fs, { writeFileSync: no, appendFileSync: no, writeSync: no, copyFileSync: no });' });
  p.pipe('UserPromptSubmit', { prompt: 'Make the door open.' });
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(p.at('full.mjs')).href, '.harness/h.mjs', 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env }, encoding: 'utf8', input: JSON.stringify({ session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm big.log' } }) });
  assert.equal(r.stdout ? refusal(JSON.parse(r.stdout)) : '', '');
});
test('an error in the log lets only that work pass which it held up, not everything from then on', (t) => {
  const p = project(t); p.hook('UserPromptSubmit', { prompt: 'Make the door open.' });
  // Something small went wrong somewhere else, or an error was logged while the clock was ahead.
  p.put('.harness/state/errors.log', `${new Date(Date.now() + 864e5).toISOString().slice(0, 19)}Z background panel: Error: EBUSY\n`);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm x' } })), /not reviewed yet/);
});
