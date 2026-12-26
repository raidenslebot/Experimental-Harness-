import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { WorkerBudget, budgetReasons } from '../lead/worker-budget.mjs';

const usage = (input, cache, output) => ({ inputTokens: input, cacheReadTokens: cache, cacheWriteTokens: 0, outputTokens: output, totalTokens: input + cache + output });
function logs(home) {
  const write = (id, rec) => { const file = path.join(home, 'sessions', '--test--', id, 'session.v4.jsonl.zstd'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, zlib.zstdCompressSync(Buffer.from(JSON.stringify(rec) + '\n'))); return file; };
  const start = (id) => { write(id, { type: 'session', id, delegationDepth: 1, origin: 'subagent', createdAt: 1 }); write(id, { type: 'model/selection', data: { provider: 'p', model: 'm' } }); };
  const turn = (id, n, u) => write(id, { type: 'assistant/message', seq: n, time: 100 + n, data: { turn: n, message: { role: 'assistant', content: [{ type: 'text', text: 'private transcript text must never enter handoff' }] }, usage: u } });
  return { start, turn, write };
}

test('bloated worker seat seals at turn boundary and rotates to fresh bounded worker with compact durable handoff', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-budget-')), home = path.join(dir, 'home'), state = path.join(dir, 'state');
  try {
    const log = logs(home); log.start('s-old'); log.turn('s-old', 1, usage(80, 150, 20));
    const policy = { maxSessionTokens: 1000, maxCacheReadTokens: null, maxInputTokens: null, maxOutputTokens: null, nextTurnEstimateTokens: 100, maxCheckpoints: 1, allowLongTaskCheckpoints: true };
    const budget = new WorkerBudget({ state, home, policy, now: () => 5000, priceList: [] });
    const registered = budget.register({ owner: 'rj-worker', sessionId: 's-old', role: 'tier3-worker', taskId: 'fix-widget', title: 'Fix widget', mode: 'long-running', summary: 'Finish bounded widget repair; tests pending.', artifact: ['repo/a.mjs@commit:abc1234'] });
    assert.equal(registered.generation, 1); assert.equal(registered.usageByTurn.length, 1); assert.equal(registered.usage.totalTokens, 250);
    assert.equal(budget.sync().events.length, 0);
    assert.equal(budget.admit({ owner: 'rj-worker', taskId: 'fix-widget' }).admitted, true);
    log.turn('s-old', 2, usage(200, 900, 50));
    const result = budget.admit({ owner: 'rj-worker', taskId: 'fix-widget' });
    assert.equal(result.admitted, true); assert.equal(result.events.length, 1); assert.equal(result.events[0].rotated, true);
    const fresh = result.seat; assert.equal(fresh.generation, 2); assert.equal(fresh.sessionId, null); assert.equal(fresh.status, 'active'); assert.equal(fresh.task.id, 'fix-widget'); assert.equal(fresh.task.checkpointCount, 1); assert.equal(fresh.handoff.role, 'tier3-worker'); assert.equal(fresh.handoff.task.summary, 'Finish bounded widget repair; tests pending.');
    assert.deepEqual(fresh.handoff.artifacts, ['repo/a.mjs@commit:abc1234']); assert.equal(JSON.stringify(fresh.handoff).includes('private transcript'), false);
    assert.equal(result.events[0].sealed.verdict, 'checkpoint'); assert.equal(result.events[0].sealed.reasons[0], 'session-tokens:1400>1000');
    log.start('s-new'); log.turn('s-new', 1, usage(5, 30, 5));
    budget.register({ owner: 'rj-worker', sessionId: 's-new' });
    const cheap = budget.admit({ owner: 'rj-worker', taskId: 'fix-widget' }); assert.equal(cheap.admitted, true); assert.equal(cheap.seat.generation, 2); assert.equal(cheap.seat.usage.totalTokens, 40); assert.equal(cheap.seat.usageByTurn.length, 1);
    assert.equal(budget.read().seals.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('long-running single task may checkpoint only up to ceiling, then blocks without losing handoff or starting new work', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-budget-ceil-')), home = path.join(dir, 'home'), state = path.join(dir, 'state');
  try {
    const log = logs(home); log.start('s1'); log.turn('s1', 1, usage(100, 950, 50));
    const policy = { maxSessionTokens: 1000, maxCacheReadTokens: null, maxInputTokens: null, maxOutputTokens: null, nextTurnEstimateTokens: 20, maxCheckpoints: 1, allowLongTaskCheckpoints: true };
    const budget = new WorkerBudget({ state, home, policy, now: () => 5000, priceList: [] });
    budget.register({ owner: 'w', sessionId: 's1', role: 'worker', taskId: 'long', mode: 'long-running', summary: 'remaining step', artifact: ['artifact:1'] });
    const first = budget.admit({ owner: 'w', taskId: 'long' }); assert.equal(first.admitted, true); assert.equal(first.seat.generation, 2); assert.equal(first.seat.task.checkpointCount, 1);
    assert.equal(budget.admit({ owner: 'w', taskId: 'other-task' }).blocked, true);
    log.start('s2'); log.turn('s2', 1, usage(100, 1500, 100)); budget.register({ owner: 'w', sessionId: 's2' });
    const second = budget.admit({ owner: 'w', taskId: 'long' }); assert.equal(second.admitted, false); assert.equal(second.blocked, true); assert.ok(second.reasons.some((r) => r.startsWith('checkpoint-ceiling:1/1')));
    const stored = budget.read(); assert.equal(stored.seals.length, 2); assert.equal(stored.seats.w.status, 'sealed'); assert.deepEqual(stored.seals[1].artifacts, ['artifact:1']); assert.match(stored.seats.w.task.summary, /remaining step/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('hard guards reject work before projected token or unknown-USD spend crossing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-budget-guard-')), state = path.join(dir, 'state');
  try {
    const tokenGuard = new WorkerBudget({ state, home: path.join(dir, 'none'), policy: { maxSessionTokens: 50, maxCacheReadTokens: null, maxInputTokens: null, maxOutputTokens: null, nextTurnEstimateTokens: 100 }, now: () => 1, priceList: [] });
    const tokenBlocked = tokenGuard.admit({ owner: 'fresh', taskId: 't', mode: 'single' }); assert.equal(tokenBlocked.admitted, false); assert.ok(tokenBlocked.reasons.some((r) => r.startsWith('projected-session-tokens:100>50'))); assert.equal(tokenGuard.read().seats.fresh.task.id, 't');
    const spendGuard = new WorkerBudget({ state, home: path.join(dir, 'none'), policy: { maxSessionTokens: null, maxCacheReadTokens: null, maxInputTokens: null, maxOutputTokens: null, maxSpendUsd: 0.05, nextTurnEstimateUsd: 0.01 }, now: () => 2, priceList: [] });
    const spendBlocked = spendGuard.admit({ owner: 'unpriced', taskId: 't2', mode: 'single' }); assert.equal(spendBlocked.admitted, false); assert.ok(spendBlocked.reasons.includes('spend-unpriced:unknown USD cannot satisfy a hard spend guard'));
    assert.ok(budgetReasons({ totalTokens: 101 }, { maxSessionTokens: 100 }).some((r) => r.startsWith('session-tokens:')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
