import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lake, decompose, DEFAULT_POLICY, DEFAULT_OWNERS } from '../lead/lake.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function tempLake(policy = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-lake-'));
  let clock = 1_800_000_000_000;
  const lake = new Lake({ stateDir: path.join(dir, 'state'), ledgerDir: path.join(dir, 'ledger'), now: () => clock, policy });
  return { lake, dir, advance(ms) { clock += ms; }, at() { return clock; } };
}

test('intake is atomic, raw, durable and idempotent across concurrent retries and restart', async () => {
  const t = tempLake();
  const same = '  Keep these words, exactly.\\n  Second line — with punctuation!  ';
  const results = await Promise.all(Array.from({ length: 24 }, () => Promise.resolve().then(() => t.lake.submit({ text: same, source: 'human', dedupeKey: 'message-42', at: '2026-12-26T12:00:00Z', context: { session: 's1' } }))));
  assert.equal(new Set(results.map((r) => r.submission.id)).size, 1);
  assert.equal(results.filter((r) => r.duplicate).length, 23);
  const raw = t.lake.submit({ text: 'First raw demand\\r\\nsecond line   ', source: 'cli', at: t.at() });
  const restarted = new Lake({ stateDir: path.join(t.dir, 'state'), ledgerDir: path.join(t.dir, 'ledger'), now: () => t.at() });
  const rows = restarted._inbox();
  assert.equal(rows.length, 2, 'retries never duplicate the inbox');
  const first = rows.find((r) => r.dedupeKey === 'message-42');
  assert.equal(first.text, same, 'raw words, whitespace and newlines are preserved');
  assert.equal(first.id.startsWith('S-'), true);
  assert.equal(first.source, 'human');
  assert.equal(first.status, 'recorded');
  assert.equal(first.at, '2026-12-26T12:00:00.000Z');
  assert.equal(typeof first.seq, 'number');
  const second = rows.find((r) => r.id === raw.submission.id);
  assert.equal(second.text, 'First raw demand\\r\\nsecond line   ');
  assert.equal(second.source, 'cli');
  // A torn temp file from a crash before rename is invisible and never counts as an item.
  fs.writeFileSync(path.join(t.dir, 'ledger', 'inbox', 'torn.json.123.tmp'), '{"v":1,"id":"broken"');
  const after = restarted.submit({ text: 'After restart', source: 'human', at: t.at() + 1000 });
  assert.equal(after.submission.seq, 3);
  assert.equal(new Lake({ stateDir: path.join(t.dir, 'state'), ledgerDir: path.join(t.dir, 'ledger') })._inbox().length, 3);
});

test('one message decomposes into linked work with priorities, dependencies, owners and acceptance evidence', () => {
  const raw = [
    'P0 Fix authority identity mismatch [workspace:experimental-harness] [domain:authority]. Evidence: authority tests pass.',
    'High priority: Add economy cost report [domain:economy] after #1. Evidence: report shows estimated and actual cost.',
    'Long-term objective: keep website ledger continuously synced [workspace:website] [domain:website] after #1. Done when: fresh workspace reconciles.',
    'Decide whether to choose between two owners for the website [workspace:website] [domain:website].',
  ].join('\n');
  const t = tempLake();
  const { submission } = t.lake.submit({ text: raw, source: 'human', at: '2026-12-26T12:00:00Z' });
  assert.equal(submission.text, raw);
  const state = t.lake.snapshot();
  assert.equal(state.submissions.length, 1);
  assert.equal(state.demands.length, 4);
  assert.equal(state.items.size, 4);
  const items = [...state.items.values()];
  assert.deepEqual(items.map((i) => i.priority), [0, 1, 2, 2]);
  assert.equal(items[0].domain, 'authority'); assert.equal(items[0].owner, 'authority-owner');
  assert.equal(items[0].workspace, 'experimental-harness');
  assert.equal(items[0].acceptance, 'authority tests pass.');
  assert.deepEqual(items[0].dependencies, []);
  assert.equal(items[1].domain, 'economy');
  assert.deepEqual(items[1].dependencies, [items[0].id], 'after #1 links the second demand to the first work item');
  assert.equal(items[1].acceptance, 'report shows estimated and actual cost.');
  assert.equal(items[2].kind, 'objective');
  assert.equal(items[2].workspace, 'website');
  assert.equal(items[2].owner, 'website-owner');
  assert.deepEqual(items[2].dependencies, [items[0].id]);
  assert.equal(items[2].acceptance, 'fresh workspace reconciles.');
  assert.equal(items[3].needsAuthority, true);
  assert.equal(items[3].status, 'needs-authority');
  for (const item of items) { assert.ok(item.id.startsWith('W-')); assert.ok(item.acceptance.length > 10); assert.equal(item.submissionId, submission.id); }
  assert.deepEqual(decompose({ text: 'Do A. Done when: A works. Then do B. Accept: B works.', context: { workspace: 'w' } }).map((d) => [d.index, d.work, d.dependencyRefs, d.acceptance]), [
    [0, 'Do A', [], 'A works.'],
    [1, 'do B', [0], 'B works.'],
  ]);
});

test('ownership is a configurable lineage: original root Tier 1 stays cross-domain while workspace leads/managers remain distinct', () => {
  const owners = {
    'core': { name: 'core-owner', role: 'tier2-manager', workspace: 'root' },
    'alpha-content': { name: 'alpha-modpack-manager', role: 'tier2-manager', workspace: 'workspace-alpha' },
    'beta-web': { name: 'beta-web-lead', role: 'tier1.5-lead', workspace: 'workspace-beta' },
    'beta-tailored': { name: 'beta-harness-manager', role: 'tier2-manager', workspace: 'workspace-beta' },
  };
  const t = tempLake({ rootTier1: 'original-human-facing-tier1', owners });
  t.lake.submit({ text: 'P1 Alpha content task [domain:alpha-content]\nP2 Beta web task [domain:beta-web]\nP3 Beta tailored harness task [domain:beta-tailored]\nCore work [domain:core]', at: t.at() });
  const items = [...t.lake.snapshot().items.values()];
  assert.deepEqual(items.map((i) => [i.workspace, i.owner, i.ownerRole, i.lineageActor]), [
    ['workspace-alpha', 'alpha-modpack-manager', 'tier2-manager', 'original-human-facing-tier1'],
    ['workspace-beta', 'beta-web-lead', 'tier1.5-lead', 'original-human-facing-tier1'],
    ['workspace-beta', 'beta-harness-manager', 'tier2-manager', 'original-human-facing-tier1'],
    ['root', 'core-owner', 'tier2-manager', 'original-human-facing-tier1'],
  ]);
  assert.equal(new Set(items.map((i) => i.workspace)).size, 3, 'workspaces are not collapsed');
  assert.equal(items.every((i) => i.lineageActor === 'original-human-facing-tier1'), true, 'root Tier 1 remains the cross-domain accountable lineage');
  assert.notEqual(items[1].ownerRole, 'tier1-root', 'a delegated workspace lead is not promoted to the original root');
  assert.equal(items[2].ownerRole, 'tier2-manager');
  assert.equal(JSON.stringify(DEFAULT_OWNERS).match(/rimworld|website|modpack/i), null, 'shared default catalog stays project-agnostic');
  assert.equal(JSON.stringify(DEFAULT_POLICY.owners).match(/rimworld|website|modpack/i), null);
  assert.equal(items.every((i) => i.status === 'queued' || i.status === 'needs-authority'), true, 'labels never grant authority by themselves');
});

test('identical demands merge, expanded scope stays as a linked new item, and duplicate delivery is idempotent', () => {
  const t = tempLake();
  const a = t.lake.submit({ text: 'Fix login bug', source: 'chat', dedupeKey: 'm1' }).submission;
  const b = t.lake.submit({ text: '  please FIX LOGIN bug!! ', source: 'email', dedupeKey: 'm2' }).submission;
  const dup = t.lake.submit({ text: 'Fix login bug', source: 'chat', dedupeKey: 'm1' });
  assert.equal(dup.duplicate, true);
  const c = t.lake.submit({ text: 'Fix login bug and add audit log', source: 'chat', dedupeKey: 'm3' }).submission;
  const state = t.lake.snapshot();
  assert.equal(state.submissions.length, 3);
  assert.equal(state.demands.length, 3);
  assert.equal(state.items.size, 2);
  assert.equal(state.merged, 1);
  assert.equal(state.expanded, 1);
  const [root, expansion] = [...state.items.values()];
  assert.equal(root.demands.length, 2);
  assert.equal(root.mergeCount, 1);
  assert.deepEqual(root.sources, [a.id, b.id]);
  assert.equal(expansion.expansionOf, root.id);
  assert.equal(expansion.rootOriginId, root.id);
  assert.equal(expansion.rootKey, root.rootKey);
  assert.notEqual(expansion.canonical, root.canonical);
  assert.equal(c.text.includes('audit log'), true);
  assert.equal(state.demands.filter((d) => d.merged).length, 1);
  assert.equal(state.demands.find((d) => d.merged).itemId, root.id);
  assert.deepEqual(t.lake.report().conservation, { rawSubmissions: 3, demands: 3, demandLinks: 3, mergedDuplicates: 1, workItems: 2, expansions: 1 });
});

test('priority and dependency order, preferred route at low load, bounded retry escalation with stronger route', () => {
  const t = tempLake({ maxActive: 2, maxUsd: 10, highLoadThreshold: 5, maxAttempts: 3, minQuality: 0.9, escalationStep: 0.05, softRatio: 0.99, leaseMs: 100000 });
  t.lake.submit({ text: 'P1 First task [domain:economy]\nP0 Second task [domain:authority]\nNormal task depends on first [domain:verification] after #1\n[decision] Decide whether to ship option A or option B [domain:ui]', at: t.at() });
  const state = t.lake.snapshot();
  const [first, second, dependent, decision] = [...state.items.values()];
  assert.deepEqual([second.priority, first.priority, dependent.priority], [0, 1, 2]);
  const start = (policy = {}) => t.lake.tick({ worker: 'tester', policy });
  let step = start(); assert.equal(step.started, true); assert.equal(step.lease.itemId, second.id); assert.equal(step.lease.route, 'standard'); assert.equal(step.lease.attempt, 1); assert.equal(step.lease.estimate.usd, 0.05);
  step = start(); assert.equal(step.started, true); assert.equal(step.lease.itemId, first.id);
  step = start(); assert.equal(step.started, false); assert.equal(step.waiting, 'capacity'); // capacity full (2 active)
  t.lake.recordResult({ leaseId: `L-${second.id}-1`, outcome: 'accepted', evidence: 'authority tests passed', actualUsd: 0.06, actualTokens: 1300, quality: 0.95, at: t.at() + 1 });
  step = start(); assert.equal(step.started, false); assert.equal(step.waiting, 'dependencies'); // first still active, dependent waits for it
  t.lake.recordResult({ leaseId: `L-${first.id}-1`, outcome: 'accepted', evidence: 'first proof', actualUsd: 0.05, actualTokens: 1200, at: t.at() + 2 });
  step = start(); assert.equal(step.started, true); assert.equal(step.lease.itemId, first.id === step.lease.itemId ? dependent.id : dependent.id, 'dependent leased next');
  const depLease = step.lease;
  assert.equal(depLease.route, 'standard');
  t.lake.fail(depLease.leaseId, 'weak draft failed verification', { actualUsd: 0.04, actualTokens: 1100, at: t.at() + 3 });
  step = start(); assert.equal(step.started, true); assert.equal(step.lease.itemId, dependent.id); assert.equal(step.lease.attempt, 2); assert.equal(step.lease.route, 'strong'); assert.equal(step.lease.estimate.usd, 0.2);
  t.lake.recordResult({ leaseId: step.lease.leaseId, outcome: 'accepted', evidence: 'strong verification passed', actualUsd: 0.21, actualTokens: 1900, at: t.at() + 4 });
  step = start(); assert.equal(step.started, false); assert.equal(step.waiting, 'authority');
  assert.equal(t.lake.snapshot().items.get(decision.id).status, 'needs-authority');
  t.lake.decide(decision.id, 'Use option A; authority accepts the scope.', { by: 'human', at: t.at() + 5 });
  step = start(); assert.equal(step.started, true); assert.equal(step.lease.itemId, decision.id); assert.equal(step.lease.owner, 'ui-owner');
  t.lake.recordResult({ leaseId: step.lease.leaseId, outcome: 'accepted', evidence: 'option A implemented', actualUsd: 0.04, actualTokens: 1150, at: t.at() + 6 });
  assert.equal(start().waiting, 'idle');
  const report = t.lake.report();
  assert.equal(report.items.completed, 4);
  assert.equal(report.items.failed, 0);
  assert.equal(report.retries, 1);
  assert.equal(report.submissions, 1);
  assert.equal(report.items.needsAuthority, 0);
  assert.equal(report.spend.usdKnownResults, 5);
  assert.equal(report.spend.usdUnknownResults, 0);
  assert.equal(report.spend.estimatedUsd, 0.4);
  assert.equal(report.spend.actualUsdKnown, 0.4);
  assert.equal(report.routes.strong.attempts, 1);
  assert.equal(report.routes.strong.completed, 1);
  assert.equal(report.routes.strong.estimateUsd, 0.2);
  assert.equal(report.routes.economy, undefined);
});

test('flood: concurrent varied/duplicate submissions survive restart and failures, conserve exactly once, saturate bounded, cost-aware', async () => {
  const t = tempLake({ maxActive: 3, maxUsd: 50, highLoadThreshold: 5, maxAttempts: 2, minQuality: 0.9, escalationStep: 0.05, softRatio: 0.6, leaseMs: 100000 });
  const domains = ['authority', 'economy', 'verification', 'ui', 'docs', 'core'];
  const workspaces = ['root', 'workspace-a', 'workspace-b'];
  const pri = ['P2', 'P0', 'P3', 'P1'];
  const raw = [];
  for (let i = 0; i < 32; i += 1) {
    const d = domains[i % domains.length], w = workspaces[i % workspaces.length];
    raw.push(`${pri[i % 4]} Flood item ${i} working on ${d}${i === 3 || i === 14 ? ' flaky' : ''} [domain:${d}] [workspace:${w}]`);
  }
  await Promise.all(raw.map((text, i) => Promise.resolve().then(() => t.lake.submit({ text, source: i % 2 ? 'chat' : 'cli', dedupeKey: `flood-a-${i}`, at: t.at() }))));
  // Same demand delivered under several transport keys and varying case/spacing.
  const d7 = domains[7 % domains.length], w7 = workspaces[7 % workspaces.length];
  const duplicateBodies = [`  flood item 7 working on ${d7}   [domain:${d7}] [workspace:${w7}]`, `Flood item 7 working on ${d7} [domain:${d7}] [workspace:${w7}]`];
  for (const [i, text] of duplicateBodies.entries()) t.lake.submit({ text, source: 'email', dedupeKey: `dup-a-${i}` });
  const before = t.lake.snapshot();
  assert.equal(before.submissions.length, 34);
  assert.ok(before.demands.length >= 34);
  assert.ok(before.items.size < before.demands.length, 'some duplicate demands were merged');

  let active = 0, maxObserved = 0, executorCalls = 0, crashed = new Set(), failed = new Set();
  const firstAttemptOrder = [];
  const executor = async (lease, item) => {
    executorCalls += 1; active += 1; maxObserved = Math.max(maxObserved, active);
    if (lease.attempt === 1) firstAttemptOrder.push({ id: item.id, priority: item.priority });
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    if (item.text.includes('flaky') && !crashed.has(item.id)) { crashed.add(item.id); throw new Error('worker crashed with context lost'); }
    const usd = lease.route === 'economy' ? 0.018 : lease.route === 'standard' ? 0.048 : 0.19;
    const tokens = lease.route === 'economy' ? 950 : lease.route === 'standard' ? 1180 : 1900;
    return { ok: true, evidence: `verified:${item.id}`, actualUsd: usd, actualTokens: tokens, quality: 0.95 };
  };
  const firstDrain = await t.lake.drain({ executor, policy: {} });
  assert.equal(firstDrain.waiting, 'idle');
  assert.equal(active, 0);
  assert.ok(maxObserved <= 3, `active workers bounded: ${maxObserved}`);
  assert.ok(maxObserved >= 2, 'flood actually used bounded concurrency');
  assert.equal(crashed.size, 2);
  const prioritiesInFirstStartOrder = firstAttemptOrder.map((x) => x.priority);
  assert.deepEqual(prioritiesInFirstStartOrder, [...prioritiesInFirstStartOrder].sort((a, b) => a - b), 'first attempts drain in priority order');
  const mid = t.lake.report();
  assert.equal(mid.items.completed, mid.items.total, 'bounded retry recovered every flood item');
  assert.equal(mid.items.failed, 0);
  assert.equal(mid.retries, 2);
  assert.ok(mid.spend.usdUnknownResults >= 2, 'crashed attempts actual usage is unknown, not invented');
  assert.ok(mid.spend.actualUsdKnown > 0 && mid.spend.actualUsdKnown < 50, 'actual spend bounded');
  assert.ok(mid.spend.estimatedUsd > 0);
  assert.ok(mid.routes.economy.attempts > 0, 'saturated load prefers the quality-equivalent cheaper route');
  assert.ok(mid.routes.strong.completed >= 2, 'crashed attempts escalate to the stronger route');
  assert.ok(mid.routes.standard.attempts > 0, 'low-load tail/preferred route still used');
  // Real second Lake instance: restart, new arrivals and redelivery of an old idempotency key.
  const restarted = new Lake({ stateDir: path.join(t.dir, 'state'), ledgerDir: path.join(t.dir, 'ledger'), now: () => t.at() });
  const redelivered = restarted.submit({ text: raw[0], source: 'chat', dedupeKey: 'flood-a-0' });
  assert.equal(redelivered.duplicate, true);
  for (let i = 0; i < 12; i += 1) restarted.submit({ text: `${pri[i % 4]} Post-restart item ${i} for ${domains[i % domains.length]} [domain:${domains[i % domains.length]}] [workspace:workspace-a]`, source: 'human', dedupeKey: `flood-b-${i}`, at: t.at() + i });
  let calls2 = 0;
  const result2 = await restarted.drain({ executor: async (lease, item) => { calls2 += 1; await Promise.resolve(); return { ok: true, evidence: `verified:${item.id}`, actualUsd: lease.route === 'economy' ? 0.018 : 0.048, actualTokens: 1000 }; }, policy: {} });
  assert.equal(result2.waiting, 'idle');
  assert.equal(calls2, 12);
  const final = restarted.report();
  assert.equal(final.submissions, 46);
  assert.equal(final.demands, before.demands.length + 12);
  assert.equal(final.items.completed, final.items.total);
  assert.equal(final.conservation.demandLinks, final.demands, 'every decomposed demand is linked exactly once');
  assert.equal(final.conservation.workItems, final.items.total);
  assert.ok(final.spend.actualUsdKnown < 50);
  // Idle drain: no model calls and no spend change.
  const eventsBefore = final.events, spendBefore = final.spend.actualUsdKnown, callsBefore = calls2;
  const idle = await restarted.drain({ executor: async () => { calls2 += 1; return { ok: true, evidence: 'should not run', actualUsd: 1 }; }, policy: {} });
  assert.equal(idle.handled.length, 0);
  assert.equal(idle.waiting, 'idle');
  assert.equal(calls2, callsBefore, 'idle queued/completed system spends zero model tokens');
  assert.equal(restarted.report().events, eventsBefore);
  assert.equal(restarted.report().spend.actualUsdKnown, spendBefore);
});

test('budget admission queues at zero spend, reports estimated versus actual, and raises throughput only when ceiling allows', async () => {
  const policy = { maxActive: 2, maxUsd: 0.07, highLoadThreshold: 10, softRatio: 0.99, maxAttempts: 2, leaseMs: 100000 };
  const t = tempLake(policy);
  for (let i = 0; i < 5; i += 1) t.lake.submit({ text: `P${i} Budget task ${i} [domain:authority]`, source: 'human', at: t.at() });
  let calls = 0;
  const result = await t.lake.drain({ executor: async (lease, item) => { calls += 1; return { ok: true, evidence: `proof:${item.id}`, actualUsd: 0.048, actualTokens: 1180 }; }, policy });
  assert.equal(calls, 1, 'only work fitting the ceiling is admitted');
  assert.equal(result.waiting, 'budget');
  const blocked = t.lake.report();
  assert.equal(blocked.items.completed, 1);
  assert.equal(blocked.items.queued, 4);
  assert.equal(blocked.items.failed, 0, 'budget waiting is not failure or omission');
  assert.equal(blocked.spend.estimatedUsd, 0.05);
  assert.equal(blocked.spend.actualUsdKnown, 0.048);
  assert.equal(blocked.spend.chargedUsd, 0.048);
  const waiting = t.lake.tick({ policy });
  assert.equal(waiting.started, false);
  assert.equal(waiting.waiting, 'budget');
  assert.equal(waiting.estimateUsd, 0.05);
  assert.equal(t.lake.report().events, blocked.events, 'refused admission writes no lease and spends nothing');
  // Raising the ceiling admits more without changing work or inventing usage.
  const raised = await t.lake.drain({ executor: async (lease, item) => { calls += 1; return { ok: true, evidence: `proof:${item.id}`, actualUsd: 0.045, actualTokens: 1150 }; }, policy: { ...policy, maxUsd: 1 } });
  assert.equal(calls, 5);
  assert.equal(raised.waiting, 'idle');
  assert.equal(t.lake.report().items.completed, 5);
});

test('restart mid-flight expires the stale lease, retries bounded once on a stronger route, and never double-completes', () => {
  const t = tempLake({ maxActive: 2, maxUsd: 10, maxAttempts: 2, minQuality: 0.9, escalationStep: 0.05, leaseMs: 1000 });
  t.lake.submit({ text: 'Long objective that outlives its worker [domain:harness-core]', at: t.at() });
  const first = t.lake.tick({ worker: 'old-host', policy: {} });
  assert.equal(first.started, true); assert.equal(first.lease.attempt, 1);
  const oldLease = first.lease.leaseId;
  t.advance(5000);
  const fresh = new Lake({ stateDir: path.join(t.dir, 'state'), ledgerDir: path.join(t.dir, 'ledger'), now: () => t.at() });
  assert.equal(fresh.report().items.running, 1, 'durable lease visible to the restarted process');
  const second = fresh.tick({ worker: 'new-host', policy: {} });
  assert.equal(second.started, true);
  assert.equal(second.expired, 1);
  assert.equal(second.lease.attempt, 2);
  assert.equal(second.lease.route, 'strong');
  assert.equal(second.lease.worker, 'new-host');
  assert.throws(() => fresh.recordResult({ leaseId: oldLease, outcome: 'accepted', evidence: 'stale impossible' }), /No active lease/);
  fresh.recordResult({ leaseId: second.lease.leaseId, outcome: 'accepted', evidence: 'resumed proof', actualUsd: 0.21, actualTokens: 1900 });
  const done = fresh.report();
  assert.equal(done.items.completed, 1);
  assert.equal(done.retries, 1);
  assert.equal(done.spend.usdUnknownResults, 1, 'expired attempt actual usage unknown; estimate remains charged');
  assert.equal(done.spend.estimatedUsd, 0.25);
  assert.equal(done.spend.actualUsdKnown, 0.21);
  assert.equal(done.spend.chargedUsd, 0.26);
  assert.equal(fresh.tick({ policy: {} }).waiting, 'idle');
  assert.equal(fresh.report().events, done.events);
});

test('root-facing brief is compact: only authority decisions, accepted evidence and trends; no worker noise', async () => {
  const t = tempLake({ maxActive: 2, maxUsd: 10, maxAttempts: 1 });
  t.lake.submit({ text: 'Decide whether to pick route A or B [domain:ui]\nFix a failed report [domain:verification]\nFinish a good thing [domain:docs]', at: t.at() });
  const state = t.lake.snapshot();
  const [decision, failing, good] = [...state.items.values()];
  for (let i = 0; i < 2; i += 1) {
    const step = t.lake.tick({ policy: {} });
    assert.equal(step.started, true);
    if (step.lease.itemId === good.id) t.lake.recordResult({ leaseId: step.lease.leaseId, outcome: 'accepted', evidence: 'docs published and checked', actualUsd: 0.048 });
    else if (step.lease.itemId === failing.id) t.lake.recordResult({ leaseId: step.lease.leaseId, outcome: 'failed', error: 'SECRET noisy stack trace from worker', actualUsd: 0.048 });
  }
  const brief = t.lake.brief({ limit: 5 });
  assert.match(brief, /^LAKE · queued \d+ · running 0 · accepted 1 · failed 1 · decisions 1/);
  assert.match(brief, /Needs authority:/);
  assert.match(brief, new RegExp(decision.id));
  assert.match(brief, /Accepted:/);
  assert.match(brief, /docs published and checked/);
  assert.match(brief, /Trends:/);
  assert.equal(brief.includes('SECRET'), false, 'worker failure chatter is not pushed to the root brief');
  assert.equal(brief.includes(good.id + ' ' + 'docs-owner'), true);
  assert.ok(brief.split('\n').length <= 3 + 5 + 5);
  t.lake.decide(decision.id, 'Pick A', { by: 'human', at: t.at() + 1 });
  assert.equal(t.lake.brief({ limit: 5 }).includes('Needs authority:'), false);
});

test('safe live path: isolated h lake CLI and automatic human record intake share durable state without profile changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-lake-cli-'));
  const env = { ...process.env, HARNESS_HOME: path.join(repository, '.harness'), HARNESS_STATE: path.join(dir, 'state'), HARNESS_LEDGER: path.join(dir, 'ledger'), HARNESS_LIVE: 'work', HARNESS_QUIET: '1' };
  delete env.DSH_PROFILE_DIR; delete env.DSH_SESSION_ID;
  const h = (...args) => spawnSync(process.execPath, [path.join(repository, '.harness', 'h.mjs'), ...args], { cwd: repository, env, encoding: 'utf8', timeout: 30000 });
  let run = h('lake', 'submit', 'P0 CLI raw task [domain:authority]', '--key', 'cli-1', '--source', 'cli');
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /Lake recorded S-/);
  run = h('lake', 'submit', 'P0 CLI raw task [domain:authority]', '--key', 'cli-1', '--source', 'cli');
  assert.equal(run.status, 0); assert.match(run.stdout, /Lake already holds S-/);
  const inbox = path.join(dir, 'ledger', 'lake', 'inbox');
  assert.equal(fs.readdirSync(inbox).filter((n) => n.endsWith('.json')).length, 1);
  const first = JSON.parse(fs.readFileSync(path.join(inbox, fs.readdirSync(inbox).find((n) => n.endsWith('.json'))), 'utf8'));
  assert.equal(first.text, 'P0 CLI raw task [domain:authority]'); assert.equal(first.source, 'cli'); assert.equal(first.status, 'recorded');
  run = h('lake', 'tick', '--worker', 'cli-proof-worker', '--json');
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const step = JSON.parse(run.stdout.trim());
  assert.equal(step.started, true); assert.equal(step.lease.owner, 'authority-owner'); assert.equal(step.lease.route, 'standard');
  run = h('lake', 'complete', step.lease.leaseId, '--evidence', 'verified by cli test', '--usd', '0.048', '--tokens', '1180', '--quality', '0.95');
  assert.equal(run.status, 0, run.stderr || run.stdout); assert.match(run.stdout, /accepted recorded against W-/);
  run = h('lake', 'report', '--json'); assert.equal(run.status, 0); const report = JSON.parse(run.stdout.trim());
  assert.equal(report.items.completed, 1); assert.equal(report.spend.estimatedUsd, 0.05); assert.equal(report.spend.actualUsdKnown, 0.048);
  run = h('lake', 'brief'); assert.match(run.stdout, /Accepted:/); assert.match(run.stdout, /verified by cli test/);
  // Existing human record() now stores the raw message and durably queues it before returning.
  const code = `import('./.harness/human/record.mjs').then((m) => { const r = m.record(${JSON.stringify('P1 Human hooked raw with second line [domain:docs]')}, { source: 'live', at: '2026-12-26T13:00:00Z' }); console.log('MSG=' + r.message.id); })`;
  const firstHuman = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: repository, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(firstHuman.status, 0, firstHuman.stderr || firstHuman.stdout);
  const messageId = /MSG=(M-[a-z0-9]+)/.exec(firstHuman.stdout)?.[1]; assert.ok(messageId);
  const replay = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: repository, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(replay.status, 0, replay.stderr || replay.stdout); assert.equal(replay.stdout.trim(), firstHuman.stdout.trim(), 'same message id on replay');
  const records = fs.readdirSync(inbox).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(path.join(inbox, n), 'utf8')));
  assert.equal(records.length, 2, 'replayed human message is not duplicated in the lake');
  const hooked = records.find((r) => r.dedupeKey === `human:${messageId}`);
  assert.equal(hooked.text, 'P1 Human hooked raw with second line [domain:docs]');
  assert.equal(hooked.source, 'human'); assert.equal(hooked.at, '2026-12-26T13:00:00.000Z'); assert.equal(hooked.context.humanMessageId, messageId);
  run = h('lake', 'report', '--json'); const after = JSON.parse(run.stdout.trim());
  assert.equal(after.submissions, 2); assert.equal(after.items.completed, 1); assert.equal(after.items.queued, 1);
  assert.equal(after.workspaces.root.items, 2, 'routed by configurable generic ownership, not hardcoded project names');
});
