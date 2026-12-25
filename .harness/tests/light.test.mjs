// The light mode inside the app, with a stand-in for the app that offers just what the hook asks of it. Nothing here starts the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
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
const roots = [];
after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });
const valuesFile = (root) => path.join(root, '.harness/ledger/values.jsonl');
function app({ minds = [], deliver = true, tokens = 0, values, id = 'session-1' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'light-'));
  roots.push(root);
  if (values !== undefined) { fs.mkdirSync(path.dirname(valuesFile(root)), { recursive: true }); fs.writeFileSync(valuesFile(root), values); }
  const a = { root, list: minds, sent: [], commands: [], scheduled: [], store: new Map(), now: Date.now() };
  a.$ = {
    session: { root: async () => root, id: async () => id, usage: async () => ({ context: { tokens: a.tokens ?? tokens } }), send: async (m) => { a.sent.push(m); return typeof deliver === 'function' ? deliver(m) : { isDelivered: deliver }; } },
    agent: { list: async () => a.list },
    fs: { read: async (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''), write: async (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }, list: async (f) => fs.readdirSync(f, { withFileTypes: true }) },
    command: { run: async (c) => { a.commands.push(c); return { text: 'ok' }; } },
    prompt: { submit: async () => ({}) },
    store: { get: async (k) => a.store.get(k), set: async (k, v) => { a.store.set(k, v); } },
    clock: { now: async () => a.now, after: (delay, run) => a.scheduled.push({ delay, run }), sleep: async () => {} },
  };
  a.tokens = tokens;
  return a;
}
const A = (id, status, parentId, description = id) => ({ id, status, parentId, description });
// The hook writes its notes in the background, as the app would not wait for them.
const settle = () => new Promise((r) => setTimeout(r, 20));
// The report of a mind: what the app would show, and the messages the hook sent to the lead.
async function report(H, a, e, next = async (y) => ({ text: y.text }), flush = true) {
  a.sent = [];
  const r = await H['agent.report'][0](a.$, { subagentType: 'worker', status: 'completed', text: 'T', ...e }, next);
  if (flush) await runScheduled(a);
  return { held: r.consumed ?? null, text: r.text, sent: a.sent.map((m) => m.to) };
}
async function runScheduled(a) {
  for (const { run } of a.scheduled.splice(0)) await run();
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
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M']);
  assert.match(a.sent[0].text, /Still at work for you: beta: build/);
});
test('a worker whose starter is still at work also reports to its starter', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M', 'alpha: read')] });
  const r = await report(H, a, { agentId: 'w1', parentAgentId: 'M' });
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M']);
});
test('a worker whose leader is named by nobody but the list: the report still goes to the leader', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M', 'alpha: read')] });
  const r = await report(H, a, { agentId: 'w1' });
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M']);
});
test('a worker started by the lead, which the list does not know: passed on as it is', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'running')] });
  const r = await report(H, a, { agentId: 'w1' });
  assert.equal(r.held, null); assert.deepEqual(r.sent, []);
});
test('an unreachable starter leaves the letter and the lead receives only its location', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'running', 'M')], deliver: ({ to }) => ({ isDelivered: to === 'main' }) });
  const r = await report(H, a, { agentId: 'w1', text: 'private worker words' });
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M', 'M', 'main']);
  assert.match(a.sent[2].text, /could not be reached.*letters/);
  assert.doesNotMatch(a.sent[2].text, /private worker words/);
  assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/rests.log'), 'utf8'), /could not reach M/);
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
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M']);
});

test('each child wakes its starter after the report hook returns, and only the final leader report goes up', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'running'), A('w1', 'running', 'M'), A('w2', 'running', 'M')] });
  assert.match((await report(H, a, { agentId: 'M' })).held, /rests until/);
  for (const agentId of ['w1', 'w2']) {
    a.list.find((mind) => mind.id === agentId).status = 'completed';
    const r = await report(H, a, { agentId, parentAgentId: 'M' }, undefined, false);
    assert.match(r.held, /who started it/);
    assert.deepEqual(r.sent, []);
    assert.ok(a.scheduled[0].delay > 0);
    await runScheduled(a);
    assert.equal(a.sent.length, 1);
    assert.equal(a.sent[0].to, 'M');
    assert.deepEqual(Object.keys(a.sent[0]).sort(), ['text', 'to']);
    assert.match(a.sent[0].text, new RegExp(`Report of .*\\(${agentId}\\).*[Ww]orker`));
    if (agentId === 'w1') assert.match((await report(H, a, { agentId: 'M' })).held, /rests until/);
  }
  assert.deepEqual(await report(H, a, { agentId: 'M', text: 'whole report' }), { held: null, text: 'whole report', sent: [] });
});

test('a prompt refused by the app is kept whole in a letter, with one line to its original recipient', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'completed', 'M')], deliver: ({ text }) => ({ isDelivered: !text.includes('refused words'), reason: 'guard refused' }) });
  const reportText = 'refused words\nsecond line';
  const r = await report(H, a, { agentId: 'w1', text: reportText }, async (e) => ({ text: e.text, warning: 'app warning' }));
  assert.match(r.held, /who started it/); assert.deepEqual(r.sent, ['M', 'M']);
  const notice = a.sent[1].text;
  assert.equal(notice.split('\n').length, 1);
  assert.doesNotMatch(notice, /refused words|app warning/);
  const letter = /waits whole in a file.*?: (.+?\.md)\./.exec(notice)?.[1];
  assert.equal(fs.readFileSync(letter, 'utf8'), a.sent[0].text);
  assert.match(a.sent[0].text, /app warning\n\nrefused words\nsecond line/);
  assert.deepEqual(Object.keys(a.sent[1]).sort(), ['text', 'to']);
  await report(H, a, { agentId: 'w1', text: 'more refused words' });
  assert.notEqual(a.sent[1].text, notice);
  assert.equal(fs.readFileSync(letter, 'utf8').includes(reportText), true);
});

test('a refused report is never submitted to another recipient if the letter cannot be written', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'completed', 'M')], deliver: ({ to }) => ({ isDelivered: to === 'main' }) });
  const write = a.$.fs.write;
  a.$.fs.write = async (file, text) => { if (file.includes('/letters/')) throw new Error('unavailable'); return write(file, text); };
  const r = await report(H, a, { agentId: 'w1', text: 'refused report words' });
  assert.deepEqual(r.sent, ['M', 'main']);
  assert.doesNotMatch(a.sent[1].text, /refused report words/);
  assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/rests.log'), 'utf8'), /refused report words/);
});

test('a guard that already consumed a report is respected, and the mod installs no message event', async () => {
  const H = await hooks(), a = app({ minds: [A('w1', 'completed', 'M')] });
  const r = await report(H, a, { agentId: 'w1' }, async () => ({ consumed: 'guard refused' }));
  assert.equal(r.held, 'guard refused'); assert.deepEqual(r.sent, []);
  assert.deepEqual(Object.keys(H).filter((name) => /message|session\.send/i.test(name)), []);
});

test('a false resting line wakes its own mind once within ten minutes', async () => {
  const H = await hooks(), a = app({ minds: [A('M', 'completed')] });
  const event = { agentId: 'M', text: 'PARTIAL: resting until they report' };
  const first = await report(H, a, event, undefined, false);
  assert.match(first.held, /nobody works for it/);
  assert.deepEqual(first.sent, []);
  await runScheduled(a);
  assert.equal(a.sent[0].to, 'M'); assert.match(a.sent[0].text, /nobody works for you/i);
  assert.deepEqual(await report(H, a, event), { held: null, text: event.text, sent: [] });
  a.now += 600000;
  assert.deepEqual((await report(H, a, event)).sent, ['M']);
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

test('an already-background start still records its starter, and a denied start stays denied', async () => {
  const H = await hooks(), a = app();
  const start = H['agent.spawn'][0], event = { parentAgentId: 'M', background: true };
  const denial = { deny: 'guard refused' };
  assert.equal(await start(a.$, event, async (e) => { assert.equal(e, event); return denial; }), denial);
  assert.deepEqual(await start(a.$, event, async (e) => { assert.equal(e, event); return { agentId: 'w1' }; }), { agentId: 'w1' });
  assert.deepEqual((await report(H, a, { agentId: 'w1' })).sent, ['M']);
});

test('a window that asks for leave is declined at once, and written down', async () => {
  const H = await hooks(), a = app();
  const r = await H['classic.PermissionRequest'][0](a.$, { agent_id: 'w1', tool_name: 'Bash', tool_input: { command: 'rm x' } }, async () => ({}));
  assert.equal(r.decision.behavior, 'deny'); assert.match(r.decision.message, /requires an interactive answer/);
  await settle(); assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/windows.log'), 'utf8'), /mind w1 Bash/);
});
test('a decision another mod has made stands, and the hook never allows a request itself', async () => {
  const H = await hooks(), a = app(), deny = { decision: { behavior: 'deny', message: 'guard refused' } };
  const permission = H['classic.PermissionRequest'][0];
  const allow = { decision: { behavior: 'allow', updatedInput: { ignored: true } }, marker: true };
  assert.equal(await permission(a.$, { agent_id: 'w1' }, async () => deny), deny);
  assert.equal(await permission(a.$, { agent_id: 'w1' }, async () => allow), allow);
  assert.equal(await permission(a.$, { tool_name: 'Read' }, async () => allow), allow);
  assert.equal((await permission(a.$, { tool_name: 'Read' }, async () => ({}))).decision.behavior, 'deny');
});

test('an undecided window of the lead is declined too, and written down as the lead', async () => {
  const H = await hooks(), a = app();
  const r = await H['classic.PermissionRequest'][0](a.$, { tool_name: 'Read', background: false }, async () => ({}));
  assert.equal(r.decision.behavior, 'deny');
  await settle(); assert.match(fs.readFileSync(path.join(a.root, '.harness/state/light/windows.log'), 'utf8'), /the lead Read/);
});

const attachment = (H, a, index, event, text) => H['prompt.attachment'][index](a.$, event, async () => ({ text }));
const toolList = 'mcp__sample__read: a description\nmcp__sample__write: another description';
const serverList = `# Instructions\n## sample-a\n${'first '.repeat(500)}\n## sample-b\n${'second '.repeat(500)}`;
test('a new main conversation starts with light lists and keeps the full text available', async () => {
  const H = await hooks(), a = app();
  const own = '- local-skill: Project instructions';
  const skillList = ['Skills', own, ...Array.from({ length: 22 }, (_, i) => `- skill-${i}: Description ${i}`)].join('\n');
  fs.mkdirSync(path.join(a.root, '.claude/skills/local-skill'), { recursive: true });
  await H['session.start'][0](a.$, { source: 'startup' }, async (e) => e);
  const listed = (await attachment(H, a, 0, {}, skillList)).text;
  assert.ok(listed.includes(own)); assert.match(listed, /skill-21/); assert.doesNotMatch(listed, /Description 21/);
  assert.equal(fs.readFileSync(path.join(a.root, '.harness/state/light/skills.md'), 'utf8'), skillList);
  const servers = (await attachment(H, a, 2, {}, serverList)).text;
  assert.match(servers, /sample-a, sample-b/); assert.ok(servers.length < serverList.length);
  assert.equal(fs.readFileSync(path.join(a.root, '.harness/state/light/servers.md'), 'utf8'), serverList);
  assert.match((await attachment(H, a, 3, {}, toolList)).text, /mcp__sample__\{read, write\}/);
});

test('a resumed session keeps existing lists until compaction, and worker compaction is per mind', async () => {
  const H = await hooks(), a = app(), compact = H['session.compact'][0];
  await H['session.start'][0](a.$, { source: 'resume' }, async (e) => e);
  assert.equal((await attachment(H, a, 3, {}, toolList)).text, toolList);
  const skipped = { skip: 'guard refused' };
  assert.equal(await compact(a.$, { agentId: 'w1' }, async () => skipped), skipped);
  assert.equal((await attachment(H, a, 3, { agentId: 'w1' }, toolList)).text, toolList);
  await compact(a.$, { agentId: 'w1' }, async (e) => e);
  assert.match((await attachment(H, a, 3, { agentId: 'w1' }, toolList)).text, /\{read, write\}/);
  assert.match((await attachment(H, a, 2, { agentId: 'w1' }, serverList)).text, /sample-a, sample-b/);
  assert.equal((await attachment(H, a, 3, { agentId: 'w2' }, toolList)).text, toolList);
  assert.equal((await attachment(H, a, 3, {}, toolList)).text, toolList);
  assert.equal((await compact(a.$, { instructions: 'custom instructions' }, async (e) => e)).instructions, 'custom instructions');
  assert.match((await attachment(H, a, 3, {}, toolList)).text, /\{read, write\}/);
});

test('a failed listing write leaves the original text in the attachment', async () => {
  const H = await hooks(), a = app();
  await H['session.compact'][0](a.$, {}, async (e) => e);
  a.$.fs.write = async () => { throw new Error('unavailable'); };
  assert.equal((await attachment(H, a, 2, {}, serverList)).text, serverList);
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
  fs.writeFileSync(valuesFile(a.root), '{"name":"compact.main","value":120000}\n');
  await turn(H, a); assert.equal(a.commands.length, 1);
});
test('only the latest valid compact.main decision in the ledger counts', async () => {
  const H = await hooks(), a = app({ tokens: 100000, values: [
    '{"name":"compact.main","value":170000}',
    '{"name":"compact.main","value":100000}',
    '{"name":"unrelated","value":200000,"why":"compact.main"}',
    '{"name":"compact.main","value":-1}',
    '{"name":"compact.main","value":',
  ].join('\n') });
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
