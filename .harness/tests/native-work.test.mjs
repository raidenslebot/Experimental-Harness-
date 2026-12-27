import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createNativeWork, nativeWorkBrief, nativeWorkStatus } from '../../integrations/deepseek-harness/lib/native-work.mjs';
import { WorkLedger } from '../lead/work.mjs';

class FakeContext {
  constructor() {
    this.handlers = new Map(); this.toolGuards = []; this.live = [];
    this.tools = { guard: (fn) => { this.toolGuards.push(fn); return () => { this.toolGuards = this.toolGuards.filter((item) => item !== fn); }; } };
    this.workingDirectory = { get: (session) => session?.cwd };
    this.agents = { list: () => this.live };
    this.effects = []; this.logger = { warn: () => {} };
  }
  on(name, fn) { const list = this.handlers.get(name) || []; list.push(fn); this.handlers.set(name, list); return () => this.handlers.set(name, list.filter((item) => item !== fn)); }
  get(name) { return name === 'tools' ? this.tools : name === 'agents' ? this.agents : undefined; }
  effect(make) { const dispose = make(); this.effects.push(dispose); return dispose; }
  emit(name, payload) { for (const fn of this.handlers.get(name) || []) fn(payload); }
  dispose() { for (const dispose of this.effects.reverse()) if (typeof dispose === 'function') dispose(); }
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-native-work-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.harness', 'state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.harness', 'project.json'), JSON.stringify({ id: 'native-fixture', name: 'Native fixture', harness: 'Fixture', goals: 'Prove receipts.' }));
  return root;
}
function agentObject(id, root, parent = null, depth = 0, status = 'running') {
  return { id, status, session: { id, cwd: root, header: { parentSession: parent, delegationDepth: depth, origin: depth ? 'subagent' : null } }, ctx: { tools: { register() {} } } };
}
function subagentCall(agent, callId, name = 'worker-a') { return { agent, tool: { name: 'subagent' }, callId, args: { name, description: 'Check the integration', prompt: 'Do the bounded task.' } }; }

test('native subagent dispatch is QUEUED, then RUNNING only from the child session; idle is not completion', (t) => {
  const root = fixture(t), ctx = new FakeContext(), clock = { t: 1000 }, rootAgent = agentObject('root-1', root);
  ctx.live.push(rootAgent);
  const admitted = [], registered = [];
  const budget = {
    admit(_root, input) { admitted.push(input); return { available: true, admitted: true, blocked: false, reasons: [], events: [], seat: { owner: input.owner, sessionId: input.sessionId || null } }; },
    register(_root, input) { registered.push(input); return { available: true, ok: true }; },
  };
  const control = createNativeWork(ctx, { allowedRoots: [root], nativeWorkBudget: budget, now: () => clock.t });
  assert.equal(ctx.toolGuards.length, 1);
  assert.equal(control.guard(subagentCall(rootAgent, 'call-1')), undefined);
  assert.equal(admitted.length, 1); assert.equal(admitted[0].role, 'worker'); assert.match(admitted[0].owner, /^dsh-worker-a-/);
  assert.equal(admitted[0].taskId.startsWith('dsh:subagent:'), true);
  let status = new WorkLedger({ dir: path.join(root, '.harness', 'state', 'work') }).status({ now: 1100 });
  assert.equal(status.counts.queued, 1); assert.equal(status.works[0].running, false); assert.equal(status.works[0].verified, false);
  assert.equal(status.works[0].display, 'QUEUED — not started'); assert.equal(status.truth, 'QUEUED_ONLY');
  const before = nativeWorkBrief(root, { now: 1100 });
  assert.match(before, /HARNESS NATIVE EXECUTION TRUTH/); assert.match(before, /QUEUED — not started/); assert.match(before, /Never call queued work active/);
  assert.equal(/· RUNNING —|· COMPLETED —|· FAILED —/.test(before), false);
  const child = agentObject('child-1', root, 'root-1', 1); ctx.live.push(child); clock.t = 2000;
  ctx.emit('agent/created', { agent: child, source: 'subagent' });
  assert.equal(registered.length, 1); assert.equal(registered[0].owner, admitted[0].owner); assert.equal(registered[0].sessionId, 'child-1');
  status = new WorkLedger({ dir: path.join(root, '.harness', 'state', 'work') }).status({ now: 2100 });
  assert.equal(status.works[0].state, 'running'); assert.equal(status.works[0].running, true); assert.equal(status.works[0].verified, false); assert.equal(status.works[0].pid, null);
  assert.equal(status.works[0].display, 'RUNNING — DSH session child-1');
  assert.equal(nativeWorkStatus(root, { now: 2100 }).works[0].state, 'running');
  clock.t = 3000; child.status = 'idle'; ctx.emit('agent/status', { agent: child, status: 'idle' });
  status = new WorkLedger({ dir: path.join(root, '.harness', 'state', 'work') }).status({ now: 3100 });
  assert.equal(status.works[0].state, 'unverified'); assert.equal(status.works[0].completed, false); assert.equal(status.works[0].verified, false);
  assert.match(status.works[0].reason, /idle after running; no verified task result/); assert.match(nativeWorkBrief(root, { now: 3100 }), /UNVERIFIED — not proven/);
  ctx.dispose();
});

test('terminal DSH agent status is correlated to COMPLETED or FAILED; a successful dispatch return is not terminal proof', (t) => {
  const root = fixture(t), ctx = new FakeContext(), clock = { t: 1000 }, rootAgent = agentObject('root-1', root); ctx.live.push(rootAgent);
  const budget = { admit: () => ({ available: true, admitted: true, blocked: false, reasons: [], events: [] }), register: () => ({ available: true, ok: true }) };
  const control = createNativeWork(ctx, { allowedRoots: [root], nativeWorkBudget: budget, now: () => clock.t });
  assert.equal(control.guard(subagentCall(rootAgent, 'ok-call')), undefined);
  const okChild = agentObject('ok-child', root, 'root-1', 1); clock.t = 2000; ctx.live.push(okChild); ctx.emit('agent/created', { agent: okChild, source: 'subagent' });
  clock.t = 3000; ctx.emit('agent/status', { agent: okChild, status: 'completed' });
  let status = new WorkLedger({ dir: path.join(root, '.harness', 'state', 'work') }).status({ now: 3100 });
  assert.equal(status.works[0].state, 'completed'); assert.equal(status.works[0].verified, true); assert.equal(status.works[0].display, 'COMPLETED — verified');
  assert.equal(nativeWorkStatus(root, { now: 3100 }).works[0].state, 'completed');
  assert.equal(control.guard(subagentCall(rootAgent, 'bad-call', 'worker-b')), undefined);
  const badChild = agentObject('bad-child', root, 'root-1', 1); clock.t = 4000; ctx.live.push(badChild); ctx.emit('agent/created', { agent: badChild, source: 'subagent' });
  clock.t = 5000; ctx.emit('agent/status', { agent: badChild, status: 'failed' });
  status = new WorkLedger({ dir: path.join(root, '.harness', 'state', 'work') }).status({ now: 5100 });
  const failed = status.works.find((item) => item.sessionId === 'bad-child');
  assert.equal(failed.state, 'failed'); assert.equal(failed.failed, true); assert.equal(failed.verified, false); assert.match(failed.display, /^FAILED/);
  assert.equal(status.counts.completed, 1); assert.equal(nativeWorkStatus(root, { now: 5100 }).counts.failed, 1);
  ctx.dispose();
});

test('over-budget send_message and rotated seats are denied at the native guard with no queued dispatch', (t) => {
  const root = fixture(t), ctx = new FakeContext(), clock = { t: 1000 }, rootAgent = agentObject('root-1', root); ctx.live.push(rootAgent);
  const calls = []; let mode = 'allow';
  const budget = {
    admit(_root, input) {
      calls.push(input);
      if (input.taskId !== undefined) return { available: true, admitted: true, blocked: false, reasons: [], events: [] };
      if (mode === 'blocked') return { available: true, admitted: false, blocked: true, reasons: ['session-tokens:30000001>25000000'], events: [] };
      if (mode === 'rotated') return { available: true, admitted: true, blocked: false, reasons: [], events: [{ rotated: true, sealed: { reasons: ['cache-read:20000001>20000000'] } }], seat: { owner: input.owner, sessionId: null } };
      return { available: true, admitted: true, blocked: false, reasons: [], events: [], seat: { owner: input.owner, sessionId: 'child-1' } };
    },
    register: () => ({ available: true, ok: true }),
  };
  const control = createNativeWork(ctx, { allowedRoots: [root], nativeWorkBudget: budget, now: () => clock.t });
  assert.equal(control.guard(subagentCall(rootAgent, 'spawn-call')), undefined);
  const child = agentObject('child-1', root, 'root-1', 1); ctx.live.push(child); clock.t = 2000; ctx.emit('agent/created', { agent: child, source: 'subagent' });
  const workFile = path.join(root, '.harness', 'state', 'work', 'events.jsonl'), before = fs.readFileSync(workFile, 'utf8');
  const message = (callId) => ({ agent: rootAgent, tool: { name: 'send_message' }, callId, args: { agent: 'child-1', message: 'Continue the task.' } });
  mode = 'blocked'; const blocked = control.guard(message('msg-blocked'));
  assert.equal(blocked?.info?.code, 'HARNESS_BUDGET'); assert.match(blocked.reason, /session-tokens:30000001>25000000/); assert.match(blocked.reason, /fresh bounded subagent/i);
  assert.equal(fs.readFileSync(workFile, 'utf8'), before);
  assert.equal(calls.at(-1).taskId, undefined); assert.equal(calls.at(-1).owner, calls[0].owner);
  mode = 'rotated'; const rotated = control.guard(message('msg-rotated'));
  assert.equal(rotated?.info?.code, 'HARNESS_BUDGET'); assert.match(rotated.reason, /cache-read:20000001>20000000/); assert.equal(fs.readFileSync(workFile, 'utf8'), before);
  mode = 'allow'; const secondSpawn = control.guard(subagentCall(rootAgent, 'spawn-fresh', 'worker-fresh'));
  assert.equal(secondSpawn, undefined); assert.notEqual(calls.at(-1).owner, calls[0].owner); assert.equal(calls.at(-1).taskId.startsWith('dsh:subagent:'), true);
  assert.equal(fs.readFileSync(workFile, 'utf8').trim().split(/\r?\n/).length, 4);
  ctx.dispose();
});
