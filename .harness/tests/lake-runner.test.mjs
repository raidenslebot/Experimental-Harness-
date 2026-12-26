import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lake } from '../lead/lake.mjs';
import { LakeRunner, resolveWorkerUsage } from '../lead/lake-runner.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixture = path.join(repository, '.harness', 'tests', 'lake-worker-fixture.mjs');
const PRICE = [{ model: 'proof-model', in: 1, read: 0.1, write: 1, out: 2 }];

function setup(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-lake-runner-'));
  const stateRoot = path.join(dir, 'state'), lakeState = path.join(stateRoot, 'lake');
  const ledgerRoot = path.join(dir, 'ledger'), lakeLedger = path.join(ledgerRoot, 'lake');
  const log = path.join(dir, 'worker-log.jsonl'), artifact = path.join(dir, 'artifact.txt');
  fs.mkdirSync(lakeLedger, { recursive: true });
  const workerEnv = { LAKE_PROOF_LOG: log, LAKE_PROOF_ARTIFACT: artifact, ...(extra.workerEnv || {}) };
  const policy = {
    version: 1, rootTier1: 'original-root-tier1',
    owners: { core: { name: 'core-worker', role: 'tier2-manager', workspace: 'root' } },
    workers: { 'core-worker': { command: process.execPath, args: [fixture], timeoutMs: extra.timeoutMs ?? 10000, env: workerEnv } },
    ...(extra.policy || {}),
  };
  fs.writeFileSync(path.join(lakeLedger, 'policy.json'), JSON.stringify(policy, null, 2));
  let clock = 1_800_000_000_000;
  const makeLake = () => new Lake({ stateDir: lakeState, ledgerDir: lakeLedger, now: () => clock });
  return { dir, stateRoot, lakeState, ledgerRoot, lakeLedger, log, artifact, policy, lake: makeLake(), makeLake, advance(ms) { clock += ms; }, env: { ...process.env, HARNESS_HOME: path.join(repository, '.harness'), HARNESS_STATE: stateRoot, HARNESS_LEDGER: ledgerRoot, HARNESS_LIVE: 'work', HARNESS_QUIET: '1', HARNESS_LAKE_AUTOSTART: '0' } };
}
function writeUsageLedgers(stateRoot) {
  fs.mkdirSync(path.join(stateRoot, 'dsh-bridge'), { recursive: true });
  fs.appendFileSync(path.join(stateRoot, 'dsh-bridge', 'usage.jsonl'), JSON.stringify({ version: 1, at: 1800000000000, durationMs: 10, sessionId: 'proof-session', provider: 'deepseek-account', model: 'proof-model', usage: { inputTokens: 1000, cacheReadTokens: 2000, cacheWriteTokens: 500, outputTokens: 200, totalTokens: 3700, reasoningTokens: 20 }, error: false }) + '\n');
  fs.mkdirSync(path.join(stateRoot, 'economy'), { recursive: true });
  fs.appendFileSync(path.join(stateRoot, 'economy', 'attempts.jsonl'), JSON.stringify({ version: 1, id: 'A-proof', at: 1800000000000, sessionId: 'proof-session', provider: 'deepseek-account', model: 'proof-model', calls: 1, totalTokens: 1500, seats: [{ provider: 'deepseek-account', model: 'proof-model', calls: 1, inputTokens: 500, cacheReadTokens: 900, cacheWriteTokens: 0, outputTokens: 100, totalTokens: 1500 }] }) + '\n');
}
const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function waitFor(check, timeout = 5000) {
  const until = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > until) throw new Error('timed out waiting for condition');
    await sleep(20);
  }
}

test('human record hook -> durable item -> leased real child process -> economy usage -> completion -> compact brief; idle spends nothing', async () => {
  const t = setup({ workerEnv: { LAKE_PROOF_USAGE: JSON.stringify({ dshAttemptId: 'A-proof' }) } });
  writeUsageLedgers(t.stateRoot);
  const message = 'P2 Produce the live delivery artifact [domain:core]';
  const code = `import('./.harness/human/record.mjs').then((m) => { const r = m.record(${JSON.stringify(message)}, { source: 'live' }); console.log('MSG=' + r.message.id); })`;
  const hooked = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: repository, env: t.env, encoding: 'utf8', timeout: 30000 });
  assert.equal(hooked.status, 0, hooked.stderr || hooked.stdout);
  assert.match(hooked.stdout, /MSG=M-/);
  assert.equal(t.lake._inbox().length, 1);
  assert.equal(t.lake._inbox()[0].text, message);
  const item = [...t.lake.snapshot().items.values()][0];
  assert.equal(item.owner, 'core-worker'); assert.equal(item.ownerRole, 'tier2-manager'); assert.equal(item.workspace, 'root'); assert.equal(item.lineageActor, 'original-root-tier1'); assert.equal(item.status, 'queued');
  const runner = new LakeRunner({ lake: t.lake, priceList: PRICE });
  const result = await runner.runOnce();
  assert.equal(result.spawned, 1); assert.equal(result.handled.length, 1); assert.equal(result.handled[0].status, 'completed'); assert.equal(result.waiting, 'idle');
  const workers = lines(t.log);
  assert.equal(workers.length, 1);
  assert.notEqual(workers[0].pid, process.pid, 'real separate worker OS process');
  assert.equal(workers[0].runnerPid, process.pid);
  assert.equal(workers[0].owner, 'core-worker'); assert.equal(workers[0].ownerRole, 'tier2-manager'); assert.equal(workers[0].lineageActor, 'original-root-tier1'); assert.equal(workers[0].itemId, item.id); assert.equal(workers[0].attempt, 1); assert.equal(workers[0].route, 'standard');
  assert.match(fs.readFileSync(t.artifact, 'utf8'), new RegExp(`completed ${item.id} by core-worker in pid ${workers[0].pid}`));
  const report = t.lake.report();
  assert.equal(report.items.completed, 1); assert.equal(report.items.running, 0); assert.equal(report.items.queued, 0);
  assert.equal(report.spend.estimatedUsd, 0.05);
  assert.ok(Math.abs(report.spend.actualUsdKnown - 0.00079) < 1e-12, 'ingested actual USD from economy attempts + existing price table formula');
  assert.equal(report.spend.actualTokensKnown, 1500, 'ingested actual tokens from captured attempt');
  assert.equal(report.spend.usdKnownResults, 1); assert.equal(report.spend.usdUnknownResults, 0);
  const brief = t.lake.brief();
  assert.match(brief, /Accepted:/); assert.match(brief, new RegExp(`${item.id}|${item.owner}`)); assert.match(brief, new RegExp(`pid ${workers[0].pid}`));
  assert.match(brief, /spend est \$0\.05 \/ actual known \$0\.00079/);
  const events = report.events;
  const idle = await runner.runOnce();
  assert.equal(idle.spawned, 0); assert.equal(idle.handled.length, 0); assert.equal(idle.waiting, 'idle');
  assert.equal(lines(t.log).length, 1, 'idle runner spawns zero processes'); assert.equal(t.lake.report().events, events, 'idle runner writes zero leases/results');
  // Budget refusal: still no spawn, no event, durable waiting.
  t.lake.submit({ text: 'P1 Budget held task [domain:core]', source: 'human' });
  const blocked = await runner.runOnce({ policy: { maxUsd: 0.0001 } });
  assert.equal(blocked.spawned, 0); assert.equal(blocked.handled.length, 0); assert.equal(blocked.waiting, 'budget');
  assert.equal(lines(t.log).length, 1, 'budget-held task spawns no worker process');
  const after = t.lake.report();
  assert.equal(after.items.queued, 1); assert.equal(after.items.completed, 1); assert.equal(after.events, events, 'budget block writes no lease/result');
});

test('real worker crash is recorded against the item, unknown usage stays unknown, bounded retry succeeds in fresh child with DSH session usage', async () => {
  const marker = path.join(os.tmpdir(), `ah-lake-crash-${process.pid}-${Date.now()}`);
  const t = setup({ workerEnv: { LAKE_PROOF_USAGE: JSON.stringify({ dshSessionId: 'proof-session' }), LAKE_PROOF_CRASH_MARKER: marker }, policy: { maxAttempts: 2 } });
  t.lake.submit({ text: 'P1 Crash once then recover through the runner [domain:core]', source: 'human' });
  const runner = new LakeRunner({ lake: t.lake, priceList: PRICE });
  writeUsageLedgers(t.stateRoot);
  const result = await runner.runOnce();
  assert.equal(result.spawned, 2); assert.equal(result.waiting, 'idle');
  const workers = lines(t.log);
  assert.equal(workers.length, 2); assert.deepEqual(workers.map((w) => w.attempt), [1, 2]); assert.deepEqual(workers.map((w) => w.route), ['standard', 'strong']);
  assert.notEqual(workers[0].pid, workers[1].pid, 'retry runs a new real worker process');
  const item = [...t.lake.snapshot().items.values()][0];
  assert.equal(item.failures, 1); assert.equal(item.status, 'completed'); assert.equal(item.evidence[0].text.includes(`pid ${workers[1].pid}`), true);
  const report = t.lake.report();
  assert.equal(report.items.completed, 1); assert.equal(report.items.failed, 0); assert.equal(report.retries, 1);
  assert.equal(report.spend.usdUnknownResults, 1, 'crashed attempt usage unknown, not invented');
  assert.equal(report.spend.usdKnownResults, 1);
  assert.ok(Math.abs(report.spend.actualUsdKnown - 0.0021) < 1e-12, 'priced actual DSH session usage from existing ledger');
  assert.equal(report.spend.actualTokensKnown, 3700);
  assert.equal(report.spend.tokensUnknownResults, 1);
  assert.equal(report.spend.estimatedUsd, 0.25);
  assert.ok(Math.abs(report.spend.chargedUsd - 0.0521) < 1e-12, 'failed unknown attempt keeps estimate; successful attempt uses actual');
  assert.equal(report.routes.standard.failed, 1); assert.equal(report.routes.strong.completed, 1);
  fs.rmSync(marker, { force: true });
});

test('unknown ledger references stay unknown; priced session tokens known while USD unknown when no price exists', async () => {
  const t = setup({ workerEnv: { LAKE_PROOF_USAGE: JSON.stringify({ dshSessionId: 'missing-session' }) } });
  t.lake.submit({ text: 'P1 Produce result with unknown usage [domain:core]', source: 'human' });
  await new LakeRunner({ lake: t.lake, priceList: PRICE }).runOnce();
  let r = t.lake.report();
  assert.equal(r.items.completed, 1); assert.equal(r.spend.usdKnownResults, 0); assert.equal(r.spend.usdUnknownResults, 1); assert.equal(r.spend.tokensKnownResults, 0); assert.equal(r.spend.tokensUnknownResults, 1);
  assert.equal(r.spend.actualUsdKnown, 0); assert.equal(r.spend.actualTokensKnown, 0); assert.equal(r.spend.chargedUsd, 0.05);
  const usage = resolveWorkerUsage({ usage: { dshSessionId: 'proof-session' } }, { stateDir: t.stateRoot, priceList: [] });
  writeUsageLedgers(t.stateRoot);
  const knownTokensUnpriced = resolveWorkerUsage({ usage: { dshSessionId: 'proof-session' } }, { stateDir: t.stateRoot, priceList: [] });
  assert.equal(knownTokensUnpriced.actualTokens, 3700); assert.equal(knownTokensUnpriced.tokensUnknown, false);
  assert.equal(knownTokensUnpriced.actualUsd, null); assert.equal(knownTokensUnpriced.usdUnknown, true);
  const priced = resolveWorkerUsage({ usage: { dshSessionId: 'proof-session' } }, { stateDir: t.stateRoot, priceList: PRICE });
  assert.ok(Math.abs(priced.actualUsd - 0.0021) < 1e-12); assert.equal(priced.actualTokens, 3700);
  assert.equal(usage.actualUsd, null); assert.equal(usage.actualTokens, null);
  const absent = resolveWorkerUsage({ usage: {} }, { stateDir: t.stateRoot, priceList: PRICE });
  assert.equal(absent.actualUsd, null); assert.equal(absent.actualTokens, null);
});

test('crashed runner lease expires on restart and a new runner process completes the task through a real worker', async () => {
  const t = setup({ policy: { leaseMs: 1000, maxAttempts: 2 } });
  t.lake.submit({ text: 'P1 Survive dispatcher crash [domain:core]', source: 'human' });
  const stale = t.lake.tick({ worker: 'crashed-runner-process' });
  assert.equal(stale.started, true); assert.equal(stale.lease.attempt, 1); assert.equal(fs.existsSync(t.log), false, 'crashed runner spawned nothing durable');
  t.advance(5000);
  const fresh = t.makeLake();
  const runner = new LakeRunner({ lake: fresh, priceList: PRICE });
  const result = await runner.runOnce();
  assert.equal(result.spawned, 1); assert.equal(result.handled.length, 1); assert.equal(result.handled[0].status, 'completed');
  const workers = lines(t.log);
  assert.equal(workers.length, 1); assert.equal(workers[0].attempt, 2); assert.equal(workers[0].route, 'strong'); assert.equal(workers[0].owner, 'core-worker');
  const report = fresh.report();
  assert.equal(report.items.completed, 1); assert.equal(report.items.running, 0); assert.equal(report.retries, 1); assert.equal(report.spend.usdUnknownResults, 2); assert.equal(report.spend.usdKnownResults, 0);
  assert.equal(report.spend.estimatedUsd, 0.25);
  assert.equal(fresh.tick({ worker: 'later-idle-pass' }).waiting, 'idle');
});

test('h lake run is a real CLI dispatcher entrypoint over the same durable lake and configured owner command', () => {
  const t = setup();
  const h = (...args) => spawnSync(process.execPath, [path.join(repository, '.harness', 'h.mjs'), ...args], { cwd: repository, env: t.env, encoding: 'utf8', timeout: 30000 });
  let run = h('lake', 'submit', 'P1 CLI-dispatched task for the configured owner [domain:core]', '--key', 'cli-run-1');
  assert.equal(run.status, 0, run.stderr || run.stdout); assert.match(run.stdout, /Lake recorded S-/);
  run = h('lake', 'run', '--json');
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const result = JSON.parse(run.stdout.trim());
  assert.equal(result.spawned, 1); assert.equal(result.handled.length, 1); assert.equal(result.handled[0].status, 'completed'); assert.equal(result.waiting, 'idle');
  assert.equal(result.report.items.completed, 1); assert.equal(result.report.items.running, 0);
  const workers = lines(t.log);
  assert.equal(workers.length, 1); assert.equal(workers[0].owner, 'core-worker'); assert.notEqual(workers[0].pid, process.pid);
  assert.match(fs.readFileSync(t.artifact, 'utf8'), /by core-worker in pid/);
  assert.match(t.lake.brief(), /Accepted:/);
  run = h('lake', 'run', '--json');
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const idle = JSON.parse(run.stdout.trim());
  assert.equal(idle.spawned, 0); assert.equal(idle.handled.length, 0); assert.equal(lines(t.log).length, 1, 'second CLI drain is idle and spawns no process');
});

test('resident auto-starts from the human record hook, drains arrivals, idles with zero spawn/events/spend, stops cleanly and restarts on next arrival', async () => {
  const t = setup({ policy: { runner: { pollMs: 20, idleMs: 250 } } });
  const env = { ...t.env, HARNESS_LAKE_AUTOSTART: '1' };
  const recordChild = (message) => {
    const code = `import('./.harness/human/record.mjs').then((m) => { const r = m.record(${JSON.stringify(message)}, { source: 'live' }); console.log('PID=' + process.pid + ';MSG=' + r.message.id); })`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: repository, env, encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const match = /PID=(\d+);MSG=(M-\S+)/.exec(r.stdout.trim()); assert.ok(match, r.stdout);
    return { pid: Number(match[1]), messageId: match[2] };
  };
  const runnerLog = path.join(t.lakeState, 'runner.log');
  const lockFile = path.join(t.lakeState, 'lake-runner.lock');
  const first = recordChild('P0 Resident auto dispatched artifact [domain:core]');
  const worker1 = await waitFor(() => lines(t.log)[0]);
  await waitFor(() => t.lake.report().items.completed === 1);
  assert.notEqual(worker1.pid, first.pid, 'worker is not the record-hook process');
  assert.notEqual(worker1.runnerPid, first.pid, 'resident consumer is a separate background process');
  assert.equal(worker1.owner, 'core-worker');
  assert.match(fs.readFileSync(t.artifact, 'utf8'), /by core-worker in pid/);
  const stopped = await waitFor(() => lines(runnerLog).find((e) => e.event === 'stop' && e.pid === worker1.runnerPid));
  assert.equal(stopped.reason, 'idle-timeout'); assert.equal(stopped.handled, 1);
  assert.equal(lines(runnerLog).filter((e) => e.event === 'start' && e.pid === worker1.runnerPid).length, 1, 'single runner instance for the burst');
  assert.equal(fs.existsSync(lockFile), false, 'lock released on clean stop');
  const idleReport = t.lake.report();
  await sleep(350);
  assert.equal(lines(t.log).length, 1, 'resident idle period spawned no worker');
  assert.equal(t.lake.report().events, idleReport.events, 'idle resident wrote no leases/results');
  assert.deepEqual(t.lake.report().spend, idleReport.spend, 'idle resident spends zero tokens/USD');
  assert.equal(lines(runnerLog).filter((e) => e.event === 'start').length, 1);
  const second = recordChild('P1 Second human arrival after idle stop [domain:core]');
  const worker2 = await waitFor(() => lines(t.log)[1]);
  await waitFor(() => t.lake.report().items.completed === 2);
  assert.notEqual(worker2.pid, worker1.pid); assert.notEqual(worker2.runnerPid, first.pid); assert.notEqual(worker2.runnerPid, second.pid);
  await waitFor(() => lines(runnerLog).filter((e) => e.event === 'stop').length === 2);
  assert.equal(lines(runnerLog).filter((e) => e.event === 'start').length, 2);
  assert.equal(lines(t.log).length, 2);
  assert.equal(fs.existsSync(lockFile), false);
});

test('runner timeout kills the real child, records failure against item and does not spin retries past bound', async () => {
  const t = setup({ timeoutMs: 120, workerEnv: { LAKE_PROOF_SLEEP_MS: '5000' }, policy: { maxAttempts: 1 } });
  t.lake.submit({ text: 'P1 Timed-out mechanical task [domain:core]', source: 'human' });
  const started = Date.now();
  const runner = new LakeRunner({ lake: t.lake, priceList: PRICE });
  const result = await runner.runOnce();
  assert.ok(Date.now() - started < 3000, 'timeout is enforced promptly');
  assert.equal(result.spawned, 1); assert.equal(result.handled.length, 1); assert.equal(result.handled[0].status, 'failed'); assert.equal(result.waiting, 'idle');
  const workers = lines(t.log); assert.equal(workers.length, 1); assert.equal(isAlive(workers[0].pid), false, 'timed-out child process is dead');
  const report = t.lake.report();
  const item = [...t.lake.snapshot().items.values()][0];
  assert.equal(item.status, 'failed'); assert.equal(item.failures, 1); assert.match(item.lastError, /timed out/);
  assert.equal(report.items.failed, 1); assert.equal(report.items.running, 0); assert.equal(report.items.queued, 0); assert.equal(report.spend.usdUnknownResults, 1); assert.equal(report.spend.actualUsdKnown, 0); assert.equal(report.spend.estimatedUsd, 0.05);
});

test('cancellation of running work kills the real child, releases the lease, records cancelled and never retries', async () => {
  const t = setup({ workerEnv: { LAKE_PROOF_SLEEP_MS: '5000' }, policy: { maxAttempts: 2 } });
  t.lake.submit({ text: 'P1 Cancel this running mechanical task [domain:core]', source: 'human' });
  const runner = new LakeRunner({ lake: t.lake, priceList: PRICE });
  const run = runner.runOnce();
  const worker = await waitFor(() => lines(t.log)[0]);
  const cancelled = runner.cancel(worker.itemId, { reason: 'test cancellation while running' });
  assert.equal(cancelled.status, 'cancelled');
  const result = await run;
  assert.equal(result.handled.length, 1); assert.equal(result.handled[0].status, 'cancelled');
  assert.equal(result.spawned, 1); assert.equal(result.waiting, 'idle');
  await waitFor(() => !isAlive(worker.pid));
  assert.equal(lines(t.log).length, 1, 'cancelled work is not retried or respawned');
  const report = t.lake.report();
  assert.equal(report.items.cancelled, 1); assert.equal(report.items.failed, 0); assert.equal(report.items.completed, 0); assert.equal(report.items.running, 0); assert.equal(report.items.queued, 0);
  assert.equal(report.retries, 0); assert.equal(report.spend.estimatedUsd, 0.05); assert.equal(report.spend.actualUsdKnown, 0); assert.equal(report.spend.usdUnknownResults, 1); assert.equal(report.spend.chargedUsd, 0.05);
  const events = fs.readFileSync(path.join(t.lakeState, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter((e) => e.type === 'cancel').length, 1);
  assert.equal(events.filter((e) => e.type === 'result').length, 0, 'cancel releases lease without fabricating a worker result');
  assert.match(t.lake.brief(), /cancelled 1/);
});

test('production generic core sources contain no project names; runtime catalog supplies real owners as data', (ctx) => {
  const source = fs.readFileSync(path.join(repository, '.harness', 'lead', 'lake.mjs'), 'utf8') + fs.readFileSync(path.join(repository, '.harness', 'lead', 'lake-runner.mjs'), 'utf8');
  assert.equal(source.match(/rimworld|website|modpack|rj-modpack|rj-harness|agnostic-lead|website-lead|rj-quest|rj-chunk/gi), null, 'generic core has no project-specific literals');
  const file = path.join(repository, '.harness', 'ledger', 'lake', 'policy.json');
  if (!fs.existsSync(file)) { ctx.skip('local runtime catalog not installed in this checkout'); return; }
  const p = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(p.rootTier1, 'original-root-tier1');
  const expected = {
    'root-enhancement': ['original-root-tier1', 'tier1', 'root'],
    'agnostic-core': ['agnostic-lead', 'tier1.5-lead', 'experimental-harness'],
    website: ['website-lead', 'tier1.5-lead', 'website'],
    modpack: ['rj-modpack-manager', 'tier2-manager', 'rimworld'],
    'rimworld-harness': ['rj-harness-manager', 'tier2-manager', 'rimworld'],
  };
  for (const [domain, [name, role, workspace]] of Object.entries(expected)) {
    assert.deepEqual([p.owners[domain].name, p.owners[domain].role, p.owners[domain].workspace], [name, role, workspace], domain);
  }
  assert.equal(Object.values(p.owners).some((o) => o.role === 'tier1.5-lead' && o.workspace === 'root'), false, 'delegated leads are not collapsed into root workspace');
  assert.equal(JSON.stringify(p).includes('rj-harness-manager'), true);
});
