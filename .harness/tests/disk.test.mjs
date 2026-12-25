// A full disk: files can still be made and renamed, but nothing can be written into them. The harness then says so, blocks
// neither Stop nor the way out, leaves every file whole, and catches up from the chat's own record afterwards.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { asked, project } from './helper.mjs';

const FULL = `import fs from 'node:fs';
const no = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
const { writeFileSync: write, appendFileSync: append } = fs, half = (fn) => (f, text, o) => { if (typeof f !== 'number') fn(f, String(text).slice(0, 0), o); no(); };
Object.assign(fs, { writeFileSync: half(write), appendFileSync: half(append), writeSync: no, copyFileSync: no });`;

test('on a full disk the harness says that it can write nothing down, and it can still be switched off', (t) => {
  const p = project(t, { 'full.mjs': FULL }), says = (text) => p.lines(p.transcript, [asked(text)]), full = (args, input) => { const r = spawnSync(process.execPath, ['--import', pathToFileURL(p.at('full.mjs')).href, ...args], { cwd: p.dir, env: { ...process.env, ...p.env }, input: JSON.stringify(input), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout) : {}; };
  p.h(['repair']); says('The first wish.'); p.pipe('UserPromptSubmit', { prompt: 'The first wish.' });
  const files = () => fs.readdirSync(p.at('.harness'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`), log = p.read('.harness/ledger/human/messages.jsonl'), settings = p.read('.claude/settings.json');
  says('A wish on a full disk.');
  const about = (event, more) => ({ session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name: event, ...more });
  assert.match(full(['.harness/h.mjs', 'hook'], about('UserPromptSubmit', { prompt: 'A wish on a full disk.' })).systemMessage || '', /disk is full/);
  assert.equal(full(['.harness/h.mjs', 'hook'], about('UserPromptSubmit', { prompt: 'A wish on a full disk.' })).systemMessage, undefined, 'it is not said with every step');
  for (const e of ['Stop', 'SubagentStop', 'SessionEnd']) assert.notEqual(full(['.harness/h.mjs', 'hook'], about(e, {})).decision, 'block', e);
  assert.equal(p.read('.harness/ledger/human/messages.jsonl'), log); assert.deepEqual(files().filter((f) => /\.tmp$|\.new$/.test(f)), [], 'nothing half written is left behind');
  // Out of here nothing may be in the way, whatever can't be written.
  assert.match(full(['.harness/off.mjs', 'said'], about('UserPromptSubmit', { prompt: 'harness off' })).reason, /is off.*settings\.json/s);
  assert.equal(p.read('.claude/settings.json'), settings, 'and the settings stay whole'); assert.deepEqual(fs.readdirSync(p.at('.claude')).filter((f) => /\.new$/.test(f)), []);
  assert.deepEqual(full(['.harness/h.mjs', 'hook'], about('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm big.log' } })), {}, 'the step that frees room is let through');
  // With room again.
  p.run('node', ['.harness/off.mjs', 'on']); says('And another one.'); p.pipe('UserPromptSubmit', { prompt: 'And another one.' }); p.pipe('Stop', { last_assistant_message: 'Done.' });
  assert.deepEqual(p.read('.harness/ledger/human/messages.jsonl').trim().split('\n').map((l) => JSON.parse(l)).map((m) => m.text).sort(), ['A wish on a full disk.', 'And another one.', 'The first wish.'], 'nothing is lost and nothing is there twice');
});
