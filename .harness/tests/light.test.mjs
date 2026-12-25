// The light mode inside the app, with a stand-in for the app that offers just what the hook asks of it. Nothing here starts the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const HOOK = path.resolve(import.meta.dirname, '../host/light/hooks/register.js');
// The hooks the hook registers, by event; a test calls one the way the app would.
// Each case gets a module of its own, so that what the hook remembers in one case does not reach the next.
let cases = 0;
async function hooks() {
  const { register } = await import(`${pathToFileURL(HOOK).href}?case=${cases += 1}`), H = {};
  register((ev, a, b) => { (H[ev] ??= []).push(b ?? a); });
  return H;
}
// A stand-in for the app: files in a temporary folder, minds, messages, the command line, the store and the clock.
function app({ minds = [], deliver = true, tokens = 0, values, id = 'session-1' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'light-'));
  if (values !== undefined) { fs.mkdirSync(path.join(root, '.harness/state'), { recursive: true }); fs.writeFileSync(path.join(root, '.harness/state/values.jsonl'), values); }
  const a = { root, list: minds, sent: [], commands: [], store: new Map() };
  a.$ = {
    session: { root: async () => root, id: async () => id, usage: async () => ({ context: { tokens: a.tokens ?? tokens } }), send: async (m) => { a.sent.push(m); return deliver ? { isDelivered: true } : { isDelivered: false, reason: 'gone' }; } },
    agent: { list: async () => a.list },
    fs: { read: async (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''), write: async (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); } },
    command: { run: async (c) => { a.commands.push(c); return { text: 'ok' }; } },
    prompt: { submit: async () => ({}) },
    store: { get: async (k) => a.store.get(k), set: async (k, v) => { a.store.set(k, v); } },
    clock: { sleep: async () => {} },
  };
  a.tokens = tokens;
  return a;
}
const A = (id, status, parentId, description = id) => ({ id, status, parentId, description });
// The hook writes its notes in the background, as the app would not wait for them.
const settle = () => new Promise((r) => setTimeout(r, 20));
// The report of a mind: what the app would show, and the messages the hook sent to the lead.
async function report(H, a, e) {
  a.sent = [];
  const r = await H['agent.report'][0](a.$, { subagentType: 'worker', status: 'completed', text: 'T', ...e }, async (y) => ({ text: y.text }));
  return { held: r.consumed ?? null, text: r.text, sent: a.sent.map((m) => m.to) };
}

test('a leader pauses while one of its people still works: its report is held back', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M', 'alpha: read'), A('w2', 'completed', 'M')] });
  const r = await report(H, a, { agentId: 'M' });
  assert.match(r.held, /rests until its people report: alpha: read/); assert.deepEqual(r.sent, []);
  await settle(); assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/rests.log'), 'utf8'), /M rests until these report/);
});
test('a leader that ends with nobody at work: its report goes out as it is', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w2', 'completed', 'M')] });
  const r = await report(H, a, { agentId: 'M' });
  assert.equal(r.held, null); assert.equal(r.text, 'T'); assert.deepEqual(r.sent, []);
});
test('a worker finishes while its leader rests: the report goes to the leader and is held here', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'completed'), A('w1', 'running', 'M', 'alpha: read'), A('w3', 'running', 'M', 'beta: build')] });
  const r = await report(H, a, { agentId: 'w1' });
  assert.match(r.held, /it went to M, who started it/); assert.deepEqual(r.sent, ['M']);
  assert.match(a.sent[0].text, /Still at work for you: beta: build/);
});
test('a worker whose leader is still at work is passed on to the app as it is', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M', 'alpha: read')] });
  const r = await report(H, a, { agentId: 'w1', parentAgentId: 'M' });
  assert.equal(r.held, null); assert.deepEqual(r.sent, []);
});
test('a worker whose leader is named by nobody but the list: the report still goes to the leader', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M', 'alpha: read')] });
  const r = await report(H, a, { agentId: 'w1' });
  assert.match(r.held, /it went to M/); assert.deepEqual(r.sent, ['M']);
});
test('a worker started by the lead, which the list does not know: passed on as it is', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'running')] });
  const r = await report(H, a, { agentId: 'w1' });
  assert.equal(r.held, null); assert.deepEqual(r.sent, []);
});
test('a leader that cannot be reached: the report is passed on to the app as it is', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'running', 'M', 'alpha: read')], deliver: false });
  const r = await report(H, a, { agentId: 'w1' });
  assert.equal(r.held, null); assert.deepEqual(r.sent, ['M']);
  await settle(); assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/rests.log'), 'utf8'), /could not reach M/);
});
test('a leader that failed itself: nothing is held, nothing is sent', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'failed'), A('w1', 'running', 'M')] });
  const r = await report(H, a, { agentId: 'M', status: 'failed' });
  assert.equal(r.held, null); assert.deepEqual(r.sent, []);
});
test('a mind started by the lead is known to the hook from the start: its report wakes the lead', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'completed')] });
  await H['agent.spawn'][0](a.$, { parentAgentId: 'M', background: false, description: 'x' }, async () => ({ agentId: 'w9' }));
  const r = await report(H, a, { agentId: 'w9' });
  assert.match(r.held, /it went to M/); assert.deepEqual(r.sent, ['M']);
});

const SPAWN = [
  ['by a manager', { parentAgentId: 'm1', background: false, description: 'alpha: read' }, true],
  ['by the lead', { parentAgentId: undefined, background: false, description: 'x' }, false],
  ['a fork', { parentAgentId: 'm1', background: false, fork: true }, false],
  ['of a workflow', { parentAgentId: 'm1', background: false, workflow: { runId: 'w' } }, false],
  ['resumed', { parentAgentId: 'm1', background: false, resume: {} }, false],
];
for (const [name, e, background] of SPAWN) {
  test(`a start ${name} is ${background ? 'sent into the background' : 'left as it is'}`, async () => {
    const H = await hooks(), a = app(); let got;
    const r = await H['agent.spawn'][0](a.$, e, async (x) => { got = x; return { ok: 1, agentId: 'w1' }; });
    assert.equal(got.background, background); assert.equal(r.ok, 1);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(e).sort());
  });
}

test('a window that asks for leave is declined at once, and written down', async () => {
  const H = await hooks(), a = app();
  const r = await H['classic.PermissionRequest'][0](a.$, { agent_id: 'w1', tool_name: 'Bash', tool_input: { command: 'rm x' } }, async () => ({}));
  assert.equal(r.decision.behavior, 'deny'); assert.match(r.decision.message, /Nobody sits at this computer/);
  await settle(); assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/windows.log'), 'utf8'), /mind w1 Bash/);
});
test('a window the app already answers is passed on as it is', async () => {
  const H = await hooks(), a = app(), answer = { decision: { behavior: 'allow' } };
  const r = await H['classic.PermissionRequest'][0](a.$, { tool_name: 'Read' }, async () => answer);
  assert.equal(r, answer); assert.equal(fs.existsSync(path.join(a.root, '.harness/state/light/windows.log')), false);
});

// Condensing: the lead's conversation is condensed once it is at or past compact.main, at the end of a turn, not again within 15 minutes.
const turn = async (H, a) => { H['turn.complete'][0](a.$, {}, async () => ({})); await settle(); };
test('below the configured size the conversation is not condensed', async () => {
  const H = await hooks(), a = app({ tokens: 119999, values: '{"name":"compact.main","value":120000}\n' });
  await turn(H, a); assert.deepEqual(a.commands, []);
});
test('at the configured size the conversation is condensed once, with what must be kept', async () => {
  const H = await hooks(), a = app({ tokens: 120000, values: '{"name":"compact.main","value":120000}\n' });
  await turn(H, a); assert.equal(a.commands.length, 1); assert.equal(a.commands[0].command, 'compact');
  assert.match(a.commands[0].args, /Keep word for word/);
});
test('the size is read from the values file each time', async () => {
  const H = await hooks(), a = app({ tokens: 120000, values: '{"name":"compact.main","value":150000}\n' });
  await turn(H, a); assert.deepEqual(a.commands, []);
  fs.writeFileSync(path.join(a.root, '.harness/state/values.jsonl'), '{"name":"compact.main","value":120000}\n');
  await turn(H, a); assert.equal(a.commands.length, 1);
});
test('without a values file the default size applies', async () => {
  const H = await hooks(), low = app({ tokens: 149999 }), high = app({ tokens: 150000 });
  await turn(H, low); await turn(H, high); assert.deepEqual(low.commands, []); assert.equal(high.commands.length, 1);
});
test('a condensing that was asked for is not asked again within 15 minutes', async () => {
  const H = await hooks(), a = app({ tokens: 150000 });
  await turn(H, a); await turn(H, a); assert.equal(a.commands.length, 1);
});
