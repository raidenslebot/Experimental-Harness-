// What a disk can do to the harness.
// A full one: files can still be made and renamed, but nothing can be written into them. The harness then says so, blocks
// neither Stop nor the way out, leaves every file whole, and catches up from the chat's own record afterwards.
// One that lost its power in the middle of a write: a file is cut off, empty, or full of zeros. Work goes on without what was
// only a memory, and where it can't, the human hears it.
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
const ways = (text) => ({ 'cut off': text.slice(0, Math.floor(text.length * 0.6)), empty: '', 'full of zeros': '\0'.repeat(text.length), 'nothing in it': 'null\n', 'something else in it': '[]\n' });
test('a damaged file of the state costs a memory and never a message', (t) => {
  const p = project(t); p.h(['repair']); p.pipe('UserPromptSubmit', { prompt: 'Make the door open.' }); p.pipe('Stop', { last_assistant_message: 'Done.' });
  let n = 0;
  for (const f of ['human-around.json', 'human-pending.json', 'voice.json', 'open.json', 'journal.json', 'leader.json']) for (const [what, text] of Object.entries(ways('{"at": "2026-01-01T00:00:00Z", "answer": "Done."}'))) {
    p.put(`.harness/state/${f}`, text); n += 1; const r = p.pipe('UserPromptSubmit', { prompt: `Message ${n}.` });
    assert.doesNotMatch(r?.systemMessage || '', /error|failed/, `${f}, ${what}`); assert.match(p.read('.harness/ledger/human/messages.jsonl'), new RegExp(`"Message ${n}\\.`), `${f}, ${what}`);
    assert.doesNotMatch(JSON.stringify(p.pipe('Stop', { last_assistant_message: 'Done.', stop_hook_active: true }) || ''), /error|failed/, `${f}, ${what}`);
  }
  assert.doesNotMatch(p.errors().split('\n').filter((l) => l && !/It is set aside as/.test(l)).join('\n'), /./);
});
test('where the harness can look at nothing, the human hears it, and the message goes through', (t) => {
  const p = project(t), was = p.read('.harness/project.json'); p.h(['repair']);
  for (const [what, text] of Object.entries(ways(was))) { p.put('.harness/project.json', text); const r = p.pipe('UserPromptSubmit', { prompt: 'Make the door open.' }); assert.match(r?.systemMessage || '', /The harness failed: .*project\.json[^]*harness off/, what); }
  p.put('.harness/project.json', was); assert.equal(p.pipe('UserPromptSubmit', { prompt: 'Make the door open.' })?.systemMessage, undefined); assert.match(p.read('.harness/ledger/human/messages.jsonl'), /Make the door open/);
});
