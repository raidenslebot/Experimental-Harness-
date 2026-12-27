// Who asks through the tool: known from the event, from the hooks' record of the running conversation, and never from merely the newest chat.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { project, step } from './helper.mjs';

const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';
const log = '.harness/ledger/minds/minds.jsonl';
const lived = (p, name, id) => {
  const r = p.ask(`summon ${name} --tier manager --field plans`, WHO.replace('weighs', `weighs as ${name}`));
  assert.equal(r.code, 0, `${r}`);
  assert.equal(p.birth(id, 'manager', `${name}: work`).refused, '');
  p.lines(p.agentFile(id), [{ ...step(`k-${id}`, { output_tokens: 5 }, [{ type: 'text', text: `${name} knows that the key lies under ${id}` }]), agentId: id }]);
  p.report(id, 'manager', `DONE ${name} knows that the key lies under ${id}`);
  assert.equal(p.ask(`bank ${name}`).code, 0);
};
function line(t, p) {
  const c = spawn(process.execPath, ['.harness/h.mjs', 'serve'], { cwd: p.dir, env: { ...process.env, ...p.env } }), open = new Map(); let n = 0, rest = '';
  c.stdout.on('data', (d) => { rest += d; const all = rest.split('\n'); rest = all.pop(); for (const l of all) { const m = JSON.parse(l); open.get(m.id)(m.result ?? m.error); open.delete(m.id); } });
  const ended = new Promise((done) => { c.on('exit', (code) => done(code)); });
  p.ends.push(async () => { c.stdin.end(); await ended; });
  const send = (method, params) => new Promise((done) => { n += 1; open.set(n, done); c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
  const event = (chat, hook_event_name, input) => send('tools/call', { name: 'event', arguments: { session_id: chat.session, transcript_path: chat.transcript, cwd: p.dir, hook_event_name, ...input } });
  const call = async (q, id) => { const r = await send('tools/call', { name: 'h', arguments: { q }, _meta: { 'claudecode/toolUseId': id } }); return Object.assign(new String(r.content[0].text), { bad: !!r.isError }); };
  const stop = async () => { c.stdin.end(); await ended; };
  return { event, call, stop };
}
const note = (p, chat, id, q) => { fs.mkdirSync(chat.transcript.replace(/\.jsonl$/, ''), { recursive: true }); p.lines(chat.transcript, [step(`s-${id}`, { output_tokens: 1 }, [{ type: 'tool_use', id, name: 'mcp__h__h', input: { q } }])]); };
const last = (p) => JSON.parse(p.read(log).trim().split('\n').at(-1));

test('the caller is known when the event tool named them', async (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); p.pipe('SessionStart', { source: 'startup' });
  const l = line(t, p), id = 'toolu_event';
  await l.event(p, 'PreToolUse', { tool_name: 'mcp__h__h', tool_use_id: id, tool_input: JSON.stringify({ q: 'arm Athena' }) });
  const said = await l.call('arm Athena', id);
  assert.match(String(said), /awake with everything they knew/, String(said));
  assert.equal(last(p).session, 's1');
});
test('the caller is known from the hooks\' record after a condensing and a restart, without the event tool', async (t) => {
  const p = project(t); lived(p, 'Athena', 'n1');
  p.pipe('SessionStart', { source: 'startup' }); p.pipe('SessionStart', { source: 'compact' });
  const id = 'toolu_record'; note(p, p, id, 'arm Athena');
  let l = line(t, p); await l.stop();
  l = line(t, p);
  const said = await l.call('arm Athena', id);
  assert.match(String(said), /awake with everything they knew/, String(said));
  assert.equal(last(p).session, 's1');
  assert.ok(fs.existsSync(p.agentFile('n1')), 'the record is planted in the conversation that asked');
});
test('with two chats in one folder the caller is the one whose record holds the step, never merely the newest', async (t) => {
  const p = project(t); lived(p, 'Athena', 'n1');
  const q = p.chat('s2');
  p.pipe('SessionStart', { source: 'startup' }); q.pipe('SessionStart', { source: 'startup' });
  const id = 'toolu_s1'; note(p, p, id, 'arm Athena');
  const l = line(t, p), said = await l.call('arm Athena', id);
  assert.match(String(said), /awake with everything they knew/, String(said));
  assert.equal(last(p).session, 's1', 'the older chat asked, not the newest');
  assert.ok(fs.existsSync(p.agentFile('n1')));
  assert.ok(!fs.existsSync(q.agentFile('n1')), 'nobody is planted in the newer chat');
});
test('when nobody can be named, the answer says so and names the shell', async (t) => {
  const p = project(t); lived(p, 'Athena', 'n1');
  const l = line(t, p), said = await l.call('arm Athena', 'toolu_nobody');
  assert.match(String(said), /nobody can say which conversation/i, String(said));
  assert.match(String(said), /node \.harness\/h\.mjs arm/, String(said));
  assert.equal(said.bad, true);
});
