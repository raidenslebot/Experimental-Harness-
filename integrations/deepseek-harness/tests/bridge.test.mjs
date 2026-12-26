import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  BRIDGE_VERSION, addUsage, emptyUsage, findHarnessRoot, harnessBrief,
  invokeHarnessAction, readPanel, readProject, runHarness,
} from '../lib/harness.js';
import { apply } from '../index.js';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repository = path.resolve(packageDir, '..', '..');

class FakeContext {
  constructor() {
    this.handlers = new Map();
    this.effects = [];
    this.sections = [];
    this.routes = [];
    this.warnings = [];
    this.logger = { warn: (...args) => this.warnings.push(args) };
    this.workingDirectory = { get: (session) => session.cwd };
    this.agents = { list: () => [] };
    this.systemPrompt = { section: (definition) => { this.sections.push(definition); return () => { this.sections = this.sections.filter((s) => s !== definition); }; } };
    this.webServer = { register: (route) => { this.routes.push(route); return () => { this.routes = this.routes.filter((r) => r !== route); }; } };
  }
  on(name, fn) {
    const list = this.handlers.get(name) ?? [];
    list.push(fn);
    this.handlers.set(name, list);
    return () => this.handlers.set(name, (this.handlers.get(name) ?? []).filter((h) => h !== fn));
  }
  get(name) { return name === 'agents' ? this.agents : name === 'workingDirectory' ? this.workingDirectory : undefined; }
  effect(make, label) {
    const dispose = make();
    this.effects.push({ label, dispose });
    return dispose;
  }
  emit(name, ...args) { for (const fn of this.handlers.get(name) ?? []) fn(...args); }
  dispose() { for (const effect of this.effects.reverse()) { if (typeof effect.dispose === 'function') effect.dispose(); } }
}

function response() {
  return {
    status: 0, headers: {}, body: '',
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; return this; },
    end(body) { if (body !== undefined) this.body += String(body); return this; },
  };
}

function fixture(t, { hBody, panel } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-dsh-bridge-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.harness', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.harness', 'project.json'), JSON.stringify({ name: 'Fixture Project', harness: 'Fixture Harness', goals: 'Prove the bridge.' }));
  fs.writeFileSync(path.join(root, '.harness', 'h.mjs'), hBody ?? `console.log('stub ' + process.argv.slice(2).join(' '));\n`);
  fs.writeFileSync(path.join(root, '.harness', 'state', 'panel.json'), JSON.stringify(panel ?? {
    at: 123, name: 'Fixture Project', harness: 'Fixture Harness', on: true, score: 600,
    usage: { percent: 20, week: 30, target: 95 },
    tiers: { manager: { slots: 7, working: 1, primed: 2 }, worker: { slots: 28, working: 3, primed: 4 } },
    bank: { count: 5, places: 100 }, deepseek: { on: false, mode: 'auto' },
    minds: [{ task: 'must not leave the Host snapshot' }],
  }));
  return root;
}

function agent(id, cwd) {
  const tools = [];
  return {
    id, session: { id, cwd }, tools,
    ctx: { tools: { register(definition) { tools.push(definition); return () => { definition.removed = true; }; } } },
  };
}

test('the manifest is a complete installable DSH bundle with local resources', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  assert.equal(manifest.name, '@agnostic-harness/dsh-bridge');
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.5');
  assert.deepEqual(manifest.dsh.bundle, { patch: './cordis.patch.yml' });
  assert.equal(manifest.dsh.client.platform, 'web');
  for (const relative of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json', 'lib/harness.js']) {
    assert.equal(fs.existsSync(path.join(packageDir, relative)), true, relative);
  }
  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(fs.readFileSync(path.join(packageDir, 'locale', `${locale}.json`), 'utf8')).meta;
    assert.ok(meta.title && meta.description && meta.detail);
    assert.equal(fs.existsSync(path.join(packageDir, meta.detail)), true);
  }
  assert.match(fs.readFileSync(path.join(packageDir, 'icon.svg'), 'utf8'), /^<svg[\s\S]*<\/svg>\s*$/);
});

test('the Browser module registers one localized composer dock and nothing else', () => {
  const source = fs.readFileSync(path.join(packageDir, 'client.js'), 'utf8');
  let loaded;
  const sandbox = { window: { __ModuleLoader__: { load(definition) { loaded = definition; } } }, document: {}, fetch: () => {} };
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  assert.equal(loaded.id, '@agnostic-harness/dsh-bridge');
  const react = { createElement: () => null, useState: () => [null, () => {}], useEffect: () => {}, useCallback: (fn) => fn };
  const plugin = loaded.factory((id) => { assert.equal(id, 'react'); return react; });
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale']);
  const dictionaries = [];
  const registrations = [];
  plugin.apply({
    effect: (make) => make(),
    locale: {
      register: (namespace, value) => { dictionaries.push([namespace, value]); return () => {}; },
      bind: (namespace) => (key) => `${namespace}.${key}`,
    },
    slots: {
      inject: (slot, make) => make(),
      register: (options, component) => { registrations.push({ options, component }); return () => {}; },
    },
  });
  assert.equal(dictionaries.length, 1);
  const [namespace, values] = dictionaries[0];
  assert.equal(namespace, 'agnostic-harness');
  assert.deepEqual(Object.keys(values.en).sort(), Object.keys(values.zh).sort());
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.name, 'conversation.composer.dock');
  assert.equal(registrations[0].options.id, 'agnostic-harness');
  assert.equal(typeof registrations[0].options.inject().t, 'function');
});

test('project discovery finds the nearest installed Harness and ignores ordinary folders', (t) => {
  const root = fixture(t);
  const nested = path.join(root, 'src', 'deep', 'feature');
  fs.mkdirSync(nested, { recursive: true });
  assert.equal(findHarnessRoot(nested), root);
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-no-harness-'));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  assert.equal(findHarnessRoot(plain), null);
  assert.equal(findHarnessRoot(''), null);
  assert.equal(findHarnessRoot(null), null);
});

test('only attached Agents get the tool and compact prompt; snapshots and disposal follow them', (t) => {
  const root = fixture(t);
  const ctx = new FakeContext();
  apply(ctx, {});
  const a = agent('session-a', root);
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-dsh-unattached-'));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  const b = agent('session-b', plain);
  ctx.emit('agent/created', { agent: a, source: 'startup' });
  ctx.emit('agent/created', { agent: b, source: 'startup' });
  assert.equal(a.tools.length, 1);
  assert.equal(a.tools[0].name, 'harness_query');
  assert.equal(b.tools.length, 0);
  const section = ctx.sections[0];
  assert.equal(section.name, 'agnostic-harness:bridge');
  assert.equal(section.interpolate, false);
  assert.match(section.text({ agent: a }), /Fixture Project/);
  assert.match(section.text({ agent: a }), /harness_query/);
  assert.equal(section.text({ agent: b }), '');
  assert.equal(section.text({}), '');

  const route = ctx.routes[0];
  assert.equal(route.path, '/api/agnostic-harness/state');
  assert.equal(route.auth, 'required');
  let res = response();
  route.handler({ method: 'GET', url: '/api/agnostic-harness/state?sessionId=session-a' }, res);
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const payload = JSON.parse(res.body);
  assert.equal(payload.version, 1);
  assert.equal(payload.attached.length, 1);
  assert.equal(payload.attached[0].name, 'Fixture Project');
  assert.equal(payload.attached[0].sessionId, 'session-a');
  assert.equal(payload.attached[0].usage.calls, 0);
  assert.equal(payload.attached[0].panel.tiers.worker.working, 3);
  assert.equal(res.body.includes('must not leave'), false);
  res = response();
  route.handler({ method: 'POST', url: '/api/agnostic-harness/state' }, res);
  assert.equal(res.status, 405);

  ctx.emit('agent/disposed', { agent: a });
  assert.equal(a.tools[0].removed, true);
  res = response();
  route.handler({ method: 'GET', url: '/api/agnostic-harness/state' }, res);
  assert.deepEqual(JSON.parse(res.body).attached, []);
  ctx.dispose();
  assert.ok(ctx.sections.length === 0 && ctx.routes.length === 0);
});

test('allowedRoots is an exact project allowlist and existing Agents attach only on request', (t) => {
  const allowed = fixture(t);
  const other = fixture(t);
  const old = agent('old', allowed);
  const ctx = new FakeContext();
  ctx.agents.list = () => [old];
  apply(ctx, { allowedRoots: [allowed] });
  ctx.emit('agent/created', { agent: old, source: 'startup' });
  assert.equal(old.tools.length, 1);
  const late = agent('late', other);
  ctx.emit('agent/created', { agent: late, source: 'startup' });
  assert.equal(late.tools.length, 0);
  const earlier = agent('earlier', allowed);
  const ctx2 = new FakeContext();
  ctx2.agents.list = () => [earlier];
  apply(ctx2, { attachExisting: true, allowedRoots: [allowed] });
  assert.equal(earlier.tools.length, 1);
  assert.match(ctx2.sections[0].text({ agent: earlier }), /Fixture Project/);
});

test('harness_query validates inputs, stays bounded, and defaults learn to project-local scope', async (t) => {
  const root = fixture(t);
  const calls = [];
  const runner = async (cwd, argv, options) => {
    calls.push({ cwd, argv, input: options.input });
    return { ok: true, text: argv[0] === 'show' ? 'x'.repeat(200) : 'result from fixture', code: 0 };
  };
  const ctx = new FakeContext();
  apply(ctx, { runner, maxOutputChars: 80 });
  const a = agent('session-tool', root);
  ctx.emit('agent/created', { agent: a, source: 'startup' });
  const tool = a.tools[0];
  assert.equal(tool.output.schema.required[0], 'text');
  assert.equal((await tool.execute({ action: 'pack', task: 'where is login parsed' }, {})).text, 'result from fixture');
  assert.deepEqual(calls.at(-1), { cwd: root, argv: ['pack', 'where is login parsed'], input: '' });
  await tool.execute({ action: 'check', text: 'src/a.ts:12 exists' }, {});
  assert.deepEqual(calls.at(-1).argv, ['check', '-']);
  assert.equal(calls.at(-1).input, 'src/a.ts:12 exists');
  await tool.execute({ action: 'learn', rule: 'Validate at the boundary.', id: 'boundary-check', when: 'Adding an input.', proof: 'tests/a.test.ts:10' }, {});
  assert.deepEqual(calls.at(-1).argv, ['learn', 'Validate at the boundary.', '--id', 'boundary-check', '--when', 'Adding an input.', '--proof', 'tests/a.test.ts:10', '--scope', 'user']);
  assert.deepEqual(tool.output.render({}, { text: 'ok' }), [{ type: 'text', text: 'ok' }]);
  await assert.rejects(() => tool.execute({ action: 'delete' }, {}), /action must be one of/);
  await assert.rejects(() => tool.execute({ action: 'learn', rule: 'x', id: 'BAD ID', when: 'w', proof: 'p' }, {}), /lowercase/);
  const long = await invokeHarnessAction(root, { action: 'now' }, {}, async () => ({ ok: true, text: 'x'.repeat(200), code: 0 }));
  const bounded = await tool.execute({ action: 'show', target: 'long-result' }, {});
  assert.equal(long.text.length, 200);
  assert.equal(bounded.text.length <= 80 + 80, true);
  assert.match(bounded.text, /truncated by Agnostic Harness bridge/);
  const telemetryFile = path.join(root, '.harness', 'state', 'dsh-bridge', 'tools.jsonl');
  const events = fs.readFileSync(telemetryFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.map((e) => e.action), ['pack', 'check', 'learn', 'invalid', 'learn', 'show']);
  assert.deepEqual(events.map((e) => e.ok), [true, true, true, false, false, true]);
  assert.equal(events[0].outputChars, 'result from fixture'.length);
  assert.equal(events[1].outputChars, 'result from fixture'.length);
  assert.equal(events[5].outputChars, bounded.text.length);
  for (const e of events) {
    assert.equal(e.sessionId, 'session-tool');
    assert.equal(e.durationMs >= 0, true);
    assert.deepEqual(Object.keys(e).sort(), ['action', 'at', 'durationMs', 'ok', 'outputChars', 'sessionId', 'version']);
  }
  const rawTelemetry = fs.readFileSync(telemetryFile, 'utf8');
  for (const privateText of ['where is login parsed', 'src/a.ts', 'Validate at the boundary', 'boundary-check', 'long-result', 'x'.repeat(30)]) assert.equal(rawTelemetry.includes(privateText), false, privateText);
  let snapshot = response();
  ctx.routes[0].handler({ method: 'GET', url: '/api/agnostic-harness/state?sessionId=session-tool' }, snapshot);
  const toolStats = JSON.parse(snapshot.body).attached[0].tools;
  assert.equal(toolStats.calls, 6);
  assert.equal(toolStats.failed, 2);
  assert.equal(toolStats.outputChars, events.reduce((n, e) => n + e.outputChars, 0));
  assert.deepEqual(toolStats.byAction.learn, { calls: 2, failed: 1, outputChars: 'result from fixture'.length });
  assert.deepEqual(toolStats.byAction.invalid, { calls: 1, failed: 1, outputChars: 0 });
});

test('the real h CLI runs as a child without a shell, receives stdin, and reports failure honestly', async (t) => {
  const root = fixture(t, { hBody: [
    "let input = '';",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', (c) => { input += c; });",
    "process.stdin.on('end', () => {",
    "  const a = process.argv.slice(2);",
    "  console.log(JSON.stringify({ argv: a, input, cwd: process.cwd(), bridge: process.env.HARNESS_BRIDGE }));",
    "  if (a[0] === 'fail') process.exitCode = 3;",
    "});",
  ].join('\n') + '\n' });
  const ok = await runHarness(root, ['check', '-'], { input: 'draft text', timeoutMs: 5000 });
  assert.equal(ok.ok, true);
  const value = JSON.parse(ok.stdout);
  assert.equal(value.input, 'draft text');
  assert.equal(value.argv[0], 'check');
  assert.equal(value.bridge, 'dsh');
  assert.equal(path.resolve(value.cwd).toLowerCase(), path.resolve(root).toLowerCase());
  const failed = await runHarness(root, ['fail'], { timeoutMs: 5000 });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 3);
  assert.match(failed.text, /exited with code 3/);
  const real = await runHarness(repository, ['now'], { timeoutMs: 15000 });
  assert.equal(real.ok, true, real.text);
  assert.match(real.stdout, /STATE\b/);
});

test('every attached model call is observed without changing a chunk and only numeric usage is recorded', async (t) => {
  const root = fixture(t);
  const ctx = new FakeContext();
  apply(ctx, {});
  const a = agent('session-usage', root);
  ctx.emit('agent/created', { agent: a, source: 'resume' });
  const observe = ctx.handlers.get('llm/stream')[0];
  const chunks = [
    { type: 'text-delta', index: 0, text: 'private answer body' },
    { type: 'usage', usage: { inputTokens: 1000, outputTokens: 120, totalTokens: 1120, cacheReadTokens: 600, cacheWriteTokens: 50, reasoningTokens: 20 } },
    { type: 'finish', reason: 'stop' },
  ];
  async function* source() { yield* chunks; }
  const seen = [];
  for await (const chunk of observe({ sessionId: 'session-usage', provider: 'deepseek', model: 'deepseek-chat', messages: [{ text: 'must not be stored' }] }, source)) seen.push(chunk);
  assert.deepEqual(seen, chunks);
  let res = response();
  ctx.routes[0].handler({ method: 'GET', url: '/api/agnostic-harness/state?sessionId=session-usage' }, res);
  const entry = JSON.parse(res.body).attached[0];
  assert.equal(entry.usage.calls, 1);
  assert.equal(entry.usage.inputTokens, 1000);
  assert.equal(entry.usage.outputTokens, 120);
  assert.equal(entry.usage.cacheReadTokens, 600);
  assert.equal(entry.usage.reasoningTokens, 20);
  assert.equal(entry.usage.cacheHitPercent, 36.4);
  const logFile = path.join(root, '.harness', 'state', 'dsh-bridge', 'usage.jsonl');
  const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].provider, 'deepseek');
  assert.equal(lines[0].model, 'deepseek-chat');
  assert.equal(lines[0].usage.inputTokens, 1000);
  assert.equal(JSON.stringify(lines[0]).includes('private answer'), false);
  assert.equal(JSON.stringify(lines[0]).includes('must not be stored'), false);

  async function* broken() { yield { type: 'text-delta', index: 0, text: 'x' }; throw new Error('provider failed'); }
  await assert.rejects(async () => { for await (const _ of observe({ sessionId: 'session-usage', provider: 'deepseek', model: 'deepseek-chat' }, broken)) { /* drain */ } }, /provider failed/);
  res = response();
  ctx.routes[0].handler({ method: 'GET', url: '/api/agnostic-harness/state?sessionId=session-usage' }, res);
  assert.equal(JSON.parse(res.body).attached[0].usage.calls, 2);
  assert.equal(JSON.parse(res.body).attached[0].usage.errors, 1);

  // An ordinary DSH session without an attached Harness passes through without a trace.
  async function* ordinary() { yield { type: 'finish', reason: 'stop' }; }
  const out = [];
  for await (const chunk of observe({ sessionId: 'not-attached', provider: 'deepseek', model: 'deepseek-chat' }, ordinary)) out.push(chunk);
  assert.equal(out.length, 1);
  assert.equal(fs.readFileSync(logFile, 'utf8').trim().split('\n').length, 2);

  // Closing the attached turn turns the observed calls into one attributable attempt.
  const lookup = await a.tools[0].execute({ action: 'now' }, {});
  assert.equal(lookup.text.trim(), 'stub now');
  const attemptFile = path.join(root, '.harness', 'state', 'economy', 'attempts.jsonl');
  assert.equal(fs.existsSync(attemptFile), false, 'nothing is captured before a turn boundary');
  ctx.emit('agent/turn-stopping', { agent: a, turn: 2 });
  const attempts = fs.readFileSync(attemptFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(attempts.length, 1);
  const attempt = attempts[0];
  assert.equal(attempt.sessionId, 'session-usage');
  assert.equal(attempt.turn, 2);
  assert.equal(attempt.source, 'dsh-agent-turn');
  assert.equal(attempt.provider, 'deepseek');
  assert.equal(attempt.model, 'deepseek-chat');
  assert.equal(attempt.calls, 2);
  assert.equal(attempt.errors, 1);
  assert.equal(attempt.inputTokens, 1000);
  assert.equal(attempt.outputTokens, 120);
  assert.equal(attempt.cacheReadTokens, 600);
  assert.equal(attempt.totalTokens, 1120);
  assert.equal(attempt.seats.length, 1);
  assert.equal(attempt.seats[0].durationMs >= 0, true);
  assert.equal(attempt.tools.calls, 1);
  assert.equal(attempt.tools.failed, 0);
  assert.equal(attempt.tools.outputChars, lookup.text.length);
  assert.deepEqual(attempt.tools.byAction.now, { calls: 1, failed: 0, outputChars: lookup.text.length });
  assert.equal(JSON.stringify(attempt).includes('private answer'), false);
  res = response();
  ctx.routes[0].handler({ method: 'GET', url: '/api/agnostic-harness/state?sessionId=session-usage' }, res);
  const afterFirst = JSON.parse(res.body).attached[0];
  assert.equal(afterFirst.lastAttemptId, attempt.id);
  assert.equal(afterFirst.tools.calls, 1);

  // A second turn starts its own delta rather than carrying the first turn's totals.
  async function* nextTurn() { yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }; yield { type: 'finish', reason: 'stop' }; }
  for await (const _ of observe({ sessionId: 'session-usage', provider: 'deepseek', model: 'deepseek-chat' }, nextTurn)) { /* drain */ }
  ctx.emit('agent/turn-stopping', { agent: a, turn: 3 });
  const two = fs.readFileSync(attemptFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(two.length, 2);
  assert.equal(two[1].calls, 1);
  assert.equal(two[1].totalTokens, 15);
  assert.equal(two[1].turn, 3);
  assert.equal(two[1].tools.calls, 0, 'a later turn does not inherit the previous turn lookup count');
  assert.notEqual(two[1].id, two[0].id);
  // An empty turn boundary, a disposed Agent, and an unattached session write nothing.
  ctx.emit('agent/turn-stopping', { agent: a, turn: 4 });
  ctx.emit('agent/disposed', { agent: a });
  ctx.emit('agent/turn-stopping', { agent: a, turn: 5 });
  ctx.emit('agent/turn-stopping', { agent: { id: 'not-attached' }, turn: 1 });
  assert.equal(fs.readFileSync(attemptFile, 'utf8').trim().split('\n').length, 2);
});

test('pure projections handle missing or hostile values without inventing numbers', (t) => {
  const root = fixture(t, { panel: { on: false, usage: { percent: 'wrong', week: null }, tiers: { worker: { working: -4 } }, deepseek: { on: 'yes' } } });
  const panel = readPanel(root);
  assert.equal(panel.on, false);
  assert.equal(panel.usage.percent, null);
  assert.equal(panel.usage.week, null);
  assert.equal(panel.tiers.worker.working, 0);
  assert.equal(panel.deepseek.on, false);
  assert.equal(JSON.stringify(panel).includes('wrong'), false);
  assert.deepEqual(readProject(root), { name: 'Fixture Project', harness: 'Fixture Harness', goal: 'Prove the bridge.' });
  assert.match(harnessBrief(readProject(root)), /^Agnostic Harness is attached/);
  const stats = emptyUsage();
  addUsage(stats, { inputTokens: -9, outputTokens: 3.9, cacheReadTokens: 700, cacheWriteTokens: 20, reasoningTokens: 2 }, { at: 5 });
  assert.deepEqual(stats, { calls: 1, inputTokens: 0, outputTokens: 3, totalTokens: 723, cacheReadTokens: 700, cacheWriteTokens: 20, reasoningTokens: 2, errors: 0, lastAt: 5 });
  fs.rmSync(path.join(root, '.harness', 'state', 'panel.json'));
  assert.equal(readPanel(root), null);
  assert.equal(BRIDGE_VERSION, '0.1.0');
});
