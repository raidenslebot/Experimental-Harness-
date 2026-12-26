// Production lake dispatcher: consumes durable leases and invokes each named
// owner's configured worker command as a real isolated child process. All
// owner/domain/command names come from policy data, never hardcoded here.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lock, ROOT, STATE } from '../core/util.mjs';
import { aggregateDshUsage, priceAttempt, priceDshSession, readAttempts } from './economy.mjs';
import { lake as defaultLake } from './lake.mjs';
import { prices } from './meter.mjs';

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * Resolve actual usage when a worker returns direct numbers or an existing
 * DSH/economy ledger reference. Missing or unpriced data stays null/unknown.
 */
export function resolveWorkerUsage(result, { stateDir = STATE, priceList = [] } = {}) {
  const usage = result && typeof result.usage === 'object' && result.usage ? result.usage : {};
  let usd = finite(result?.actualUsd ?? usage.actualUsd ?? usage.usd ?? usage.costUsd);
  let tokens = finite(result?.actualTokens ?? usage.actualTokens ?? usage.tokens ?? usage.totalTokens);
  let usdSource = usd === null ? null : 'worker-report', tokensSource = tokens === null ? null : 'worker-report';
  const attemptId = result?.dshAttemptId ?? usage.dshAttemptId ?? usage.attemptId;
  if (typeof attemptId === 'string' && attemptId) {
    const attempt = readAttempts(stateDir).find((row) => row.id === attemptId);
    if (attempt) {
      if (tokens === null) {
        const seats = Array.isArray(attempt.seats) ? attempt.seats : [];
        const fromSeats = seats.reduce((sum, s) => sum + (finite(s.totalTokens) ?? ((s.inputTokens ?? 0) + (s.cacheReadTokens ?? 0) + (s.cacheWriteTokens ?? 0) + (s.outputTokens ?? 0))), 0);
        tokens = finite(attempt.totalTokens) ?? (fromSeats || null);
        if (tokens !== null) tokensSource = 'economy:attempt';
      }
      if (usd === null) {
        const priced = priceAttempt(attempt, priceList);
        if (priced !== null && Number.isFinite(priced)) { usd = priced; usdSource = 'economy:attempt-price'; }
      }
    }
  }
  const sessionId = result?.dshSessionId ?? usage.dshSessionId ?? usage.sessionId;
  if (typeof sessionId === 'string' && sessionId) {
    const aggregate = aggregateDshUsage(sessionId, stateDir);
    if (aggregate) {
      if (tokens === null) { tokens = aggregate.totalTokens; tokensSource = 'dsh-bridge:usage'; }
      if (usd === null) {
        const priced = priceDshSession(sessionId, stateDir, priceList);
        if (priced !== null && Number.isFinite(priced)) { usd = priced; usdSource = 'dsh-bridge:price'; }
      }
    }
  }
  return { actualUsd: usd, actualTokens: tokens, usdSource, tokensSource, usdUnknown: usd === null, tokensUnknown: tokens === null };
}

function parseWorkerOutput({ code, stdout, stderr, timedOut, overflow, signal }) {
  const text = String(stdout || '').trim(), errText = String(stderr || '').trim();
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let parsed = null;
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 4; i -= 1) {
    try { const value = JSON.parse(lines[i]); if (value && typeof value === 'object' && !Array.isArray(value)) { parsed = value; break; } } catch { /* not the protocol line */ }
  }
  const failure = timedOut ? 'worker timed out' : overflow ? 'worker output exceeded limit' : code !== 0 ? (errText || `worker exited ${code ?? signal ?? 'abnormally'}`) : null;
  if (parsed) {
    const declaredFailed = parsed.outcome === 'failed' || parsed.ok === false || parsed.success === false;
    if (failure || declaredFailed) return { ok: false, error: parsed.error || failure || 'worker reported failure', usage: parsed.usage ?? parsed, quality: finite(parsed.quality), retryable: parsed.retryable };
    const evidence = typeof parsed.evidence === 'string' ? parsed.evidence.trim() : typeof parsed.result === 'string' ? parsed.result.trim() : '';
    if (!evidence) return { ok: false, error: 'worker returned no acceptance evidence', usage: parsed.usage ?? parsed, retryable: parsed.retryable };
    return { ok: true, evidence, usage: parsed.usage ?? {}, quality: finite(parsed.quality) };
  }
  if (failure) return { ok: false, error: failure, usage: {}, retryable: true };
  if (text) return { ok: true, evidence: text.slice(0, 4000), usage: {} };
  return { ok: false, error: 'worker exited 0 without acceptance evidence', usage: {}, retryable: true };
}

/** Spawn one configured owner command. Job/lease JSON is sent on stdin. */
export function invokeWorkerCommand(command, job, { env = process.env, cwd = ROOT, timeoutMs = 120000, maxOutputBytes = 1048576, onChild = null } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command.command, Array.isArray(command.args) ? command.args : [], {
        cwd: command.cwd ? path.resolve(command.cwd) : cwd,
        env: { ...env, ...(command.env || {}) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch (error) { reject(error); return; }
    if (typeof onChild === 'function') { try { onChild(child); } catch { /* observation only */ } }
    const out = [], err = []; let outBytes = 0, errBytes = 0, timedOut = false, overflow = false, settled = false;
    const limit = Math.max(1024, Number(command.maxOutputBytes ?? maxOutputBytes));
    const finish = (value) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const kill = () => { try { child.kill(); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; kill(); }, Math.max(100, Number(command.timeoutMs ?? timeoutMs)));
    child.on('error', (error) => { if (!settled) { settled = true; clearTimeout(timer); reject(error); } });
    child.stdout.on('data', (chunk) => { outBytes += chunk.length; if (outBytes > limit) { overflow = true; kill(); } else out.push(chunk); });
    child.stderr.on('data', (chunk) => { errBytes += chunk.length; if (errBytes <= limit) err.push(chunk); });
    child.on('close', (code, signal) => finish({ code, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), timedOut, overflow }));
    try { child.stdin.end(JSON.stringify(job)); } catch { /* child closed before reading */ }
  });
}

export class LakeRunner {
  constructor({ lake = defaultLake(), workers = null, env = process.env, timeoutMs = 120000, maxOutputBytes = 1048576, economyStateDir = null, priceList = null } = {}) {
    this.lake = lake;
    this.explicitWorkers = workers;
    this.env = env;
    this.timeoutMs = timeoutMs;
    this.maxOutputBytes = maxOutputBytes;
    this.economyStateDir = economyStateDir ?? path.dirname(lake.stateDir);
    this.priceList = priceList ?? prices();
    this.spawned = 0;
    this.children = new Map();
    this.cancelPolls = new Map();
    this.cancelledLeases = new Set();
    this.researchTail = Promise.resolve();
  }
  workers(policy = {}) { return policy.workers ?? this.explicitWorkers ?? this.lake.basePolicy.workers ?? {}; }
  researchConfigured(policy = {}) { const r = policy.research; return Boolean(r && r.enabled === true && typeof r.adapter === 'string' && r.adapter.trim()); }
  resolve(lease, policy) {
    const table = this.workers(policy), worker = table[lease.owner];
    if (!worker || typeof worker.command !== 'string' || !worker.command) throw new Error(`No configured worker command for owner "${lease.owner}".`);
    return worker;
  }
  async execute(lease, item, policy) {
    if (this.researchConfigured(policy)) {
      // Research waves share an evidence/cache ledger: serialize them so two
      // simultaneously leased items cannot both pay for the same unknown fact.
      await this.researchTail;
      let releaseResearch; this.researchTail = new Promise((resolve) => { releaseResearch = resolve; });
      try {
      const { triageResearch, ResearchController, EvidenceCache } = await import('./research.mjs');
      const cfg = policy.research, controllerPolicy = cfg.policy || {}, cacheFile = cfg.cacheFile ? path.resolve(ROOT, cfg.cacheFile) : path.join(path.dirname(this.lake.stateDir), 'research', 'cache.json');
      const cache = new EvidenceCache({ file: cacheFile });
      const task = { id: item.id, text: item.text || item.rawDemand, asOf: cfg.asOf || new Date(this.lake.nowMs ? this.lake.nowMs() : Date.now()).toISOString() };
      const triage = triageResearch({ task, localEvidence: Array.isArray(cfg.localEvidence) ? cfg.localEvidence : [], cache, policy: controllerPolicy, now: this.lake.nowMs ? this.lake.nowMs() : Date.now() });
      if (triage.needInternet) {
        const adapterFile = path.isAbsolute(cfg.adapter) ? cfg.adapter : path.resolve(ROOT, cfg.adapter);
        const mod = await import(pathToFileURL(adapterFile).href), adapter = mod.default ?? mod;
        if (typeof adapter.collector !== 'function' || typeof adapter.verifier !== 'function') throw new Error('Configured research adapter must export collector and verifier functions.');
        const pack = await new ResearchController({ task, collector: adapter.collector, verifier: adapter.verifier, policy: controllerPolicy, cache, localEvidence: Array.isArray(cfg.localEvidence) ? cfg.localEvidence : [], stateDir: this.economyStateDir, priceList: this.priceList }).run();
        const actualUsd = pack.spend.usdUnknownCalls ? null : pack.spend.actualUsdKnown;
        const actualTokens = pack.spend.tokensUnknownCalls ? null : pack.spend.actualTokensKnown;
        if (!pack.sufficient) return { ok: false, error: `Research ${pack.status}: ${pack.stopReason}${pack.stopDetail ? ` (${pack.stopDetail})` : ''}; unresolved gaps: ${pack.gaps.map((g) => `${g.claimId}: ${g.reason}`).join(' | ')}`, actualUsd, actualTokens, retryable: false, research: pack };
        const citations = pack.evidence.map((e) => `${e.publisher || e.url}: ${e.quote} [${e.url} ${e.locator} published ${e.publishedAt || 'unknown'}]`).join(' | ');
        return { ok: true, evidence: `Research verified ${pack.materialCoverage.covered}/${pack.materialCoverage.total} material claims via ${pack.rounds} round(s). ${citations}`, actualUsd, actualTokens, quality: pack.materialCoverage.percent / 100, research: pack };
      }
      // No external research signal: fall through to the normal configured owner worker.
      } finally { releaseResearch(); }
    }
    const worker = this.resolve(lease, policy);
    // Objective work receipts for this real child-process attempt. Instruction
    // and lease alone remain QUEUED; only the spawned PID can make it RUNNING.
    const { WorkLedger } = await import('./work.mjs');
    const workLedger = new WorkLedger({ dir: path.join(path.dirname(this.lake.stateDir), 'work') });
    const workId = `lake:${lease.itemId}:attempt-${lease.attempt}`;
    const workTitle = `Lake ${lease.owner} work ${lease.itemId} attempt ${lease.attempt}`;
    workLedger.dispatch({ workId, owner: lease.owner, title: workTitle, by: workerName(lease, worker), source: 'lake-lease' });
    let childPid = null;
    this.spawned += 1;
    const job = { protocol: 1, runnerPid: process.pid, lease, item };
    const raw = await invokeWorkerCommand(worker, job, {
      env: this.env, cwd: ROOT, timeoutMs: this.timeoutMs, maxOutputBytes: this.maxOutputBytes,
      onChild: (child) => {
        childPid = child.pid;
        workLedger.spawned({ workId, pid: child.pid, startedAt: Date.now(), runDir: worker.runDir || worker.env?.HARNESS_RUN_DIR || null, owner: lease.owner, title: workTitle });
        this.children.set(lease.leaseId, child);
        // Only while a worker is active: notice durable cancellation from another process and kill it.
        const timer = setInterval(() => {
          try {
            if (this.cancelledLeases.has(lease.leaseId) || this.lake.snapshot({ policy }).items.get(lease.itemId)?.status === 'cancelled') {
              this.cancelledLeases.add(lease.leaseId);
              try { child.kill(); } catch { /* already gone */ }
            }
          } catch { /* transient state read */ }
        }, 40);
        this.cancelPolls.set(lease.leaseId, timer);
      },
    });
    const timer = this.cancelPolls.get(lease.leaseId); if (timer) clearInterval(timer); this.cancelPolls.delete(lease.leaseId); this.children.delete(lease.leaseId);
    if (this.cancelledLeases.has(lease.leaseId) || this.lake.snapshot({ policy }).items.get(lease.itemId)?.status === 'cancelled') {
      this.cancelledLeases.delete(lease.leaseId);
      workLedger.recordResult({ workId, ok: false, kind: 'cancelled', evidence: 'durable lake cancellation' });
      if (childPid) workLedger.recordExit({ workId, pid: childPid, exitCode: raw.code ?? null, signal: raw.signal ?? null });
      return { cancelled: true, ok: false, error: 'cancelled' };
    }
    const parsed = parseWorkerOutput(raw);
    const usage = resolveWorkerUsage(parsed.usage, { stateDir: this.economyStateDir, priceList: this.priceList });
    workLedger.recordResult({ workId, ok: parsed.ok === true, kind: 'lake-worker-result', evidence: parsed.ok ? (parsed.quality == null ? 'worker accepted result' : `worker accepted result quality ${parsed.quality}`) : 'worker result reported failure' });
    if (childPid) workLedger.recordExit({ workId, pid: childPid, exitCode: raw.code ?? null, signal: raw.signal ?? null });
    return parsed.ok
      ? { ok: true, evidence: parsed.evidence, actualUsd: usage.actualUsd, actualTokens: usage.actualTokens, quality: parsed.quality, usageResolution: usage }
      : { ok: false, error: parsed.error, actualUsd: usage.actualUsd, actualTokens: usage.actualTokens, retryable: parsed.retryable, usageResolution: usage };
  }
  /** Cancel durable work and, if this runner owns its child process, terminate it immediately. */
  cancel(target, { by = 'human', reason = '' } = {}) {
    const state = this.lake.snapshot();
    let leaseId = state.active.has(target) ? target : (state.items.get(target)?.activeLease ?? null);
    const result = this.lake.cancel(target, { by, reason });
    if (leaseId) {
      this.cancelledLeases.add(leaseId);
      try { this.children.get(leaseId)?.kill(); } catch { /* already gone */ }
    }
    return result;
  }
  /** One bounded event-driven pass over currently ready work. Each lease spawns at most one child process. */
  async runOnce({ policy = {}, worker = 'lake-runner', onSpawn = null } = {}) {
    const configured = this.workers(policy);
    if ((!configured || typeof configured !== 'object' || Object.keys(configured).length === 0) && !this.researchConfigured(policy)) {
      return { handled: [], waiting: 'no-configured-workers', spawned: 0, report: this.lake.report({ policy }) };
    }
    const before = this.spawned;
    const result = await this.lake.drain({
      worker, policy,
      executor: async (lease, item) => {
        if (typeof onSpawn === 'function') onSpawn(lease, item);
        return this.execute(lease, item, policy);
      },
    });
    return { handled: result.handled, waiting: result.waiting, spawned: this.spawned - before, report: result.report };
  }
}

function workerName(lease, worker) { return worker?.name || worker?.id || lease.owner || 'lake-worker'; }

let sharedRunner = null;
export const runOnce = (options) => (sharedRunner ??= new LakeRunner()).runOnce(options);

/** Start the detached single-instance resident when runtime policy actually has worker commands. */
export function ensureRunner({ lake = defaultLake(), env = process.env, cwd = ROOT } = {}) {
  if (env.HARNESS_LAKE_AUTOSTART === '0') return { started: false, reason: 'autostart-disabled' };
  const workers = lake.basePolicy?.workers;
  const r = lake.basePolicy?.research;
  if ((!workers || typeof workers !== 'object' || Object.keys(workers).length === 0) && !(r && r.enabled === true && typeof r.adapter === 'string' && r.adapter.trim())) return { started: false, reason: 'no-configured-workers' };
  const lockFile = path.join(lake.stateDir, 'lake-runner.lock');
  try { if (fs.existsSync(lockFile) && Date.now() - fs.statSync(lockFile).mtimeMs < 5000) return { started: false, reason: 'already-running-or-starting' }; } catch { /* spawn and let lock arbitrate */ }
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], { cwd, env, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return { started: true, pid: child.pid };
}

export function stopResident({ lake = defaultLake() } = {}) {
  fs.mkdirSync(lake.stateDir, { recursive: true });
  const file = path.join(lake.stateDir, 'lake-runner.stop');
  fs.writeFileSync(file, new Date().toISOString() + '\n');
  return { ok: true, file };
}

/** Event/paced resident consumer. Safe single instance via existing lock; idle sleeps, never spawns or writes events. */
export async function serve({ lake = defaultLake(), pollMs: pollOverride = null, idleGraceMs: idleOverride = null, env = process.env, signal = null, logFile = null } = {}) {
  fs.mkdirSync(lake.stateDir, { recursive: true });
  let release;
  try { release = lock('lake-runner', { wait: false, dir: lake.stateDir }); } catch { return { started: false, reason: 'already-running' }; }
  const cfg = lake.basePolicy?.runner || {};
  const pollMs = Math.max(10, Number(pollOverride ?? cfg.pollMs ?? 250));
  const idleGraceMs = Math.max(0, Number(idleOverride ?? cfg.idleMs ?? 5000));
  const log = logFile || path.join(lake.stateDir, 'runner.log');
  const logEvent = (event) => { try { fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), pid: process.pid, ...event }) + '\n'); } catch { /* logging is observational */ } };
  const stopFile = path.join(lake.stateDir, 'lake-runner.stop');
  let stopping = false; const stop = () => { stopping = true; };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  if (signal) signal.addEventListener('abort', stop, { once: true });
  // clear a stale stop request only if no request arrived after the runner started
  try { if (fs.existsSync(stopFile) && Date.now() - fs.statSync(stopFile).mtimeMs > 10000) fs.rmSync(stopFile, { force: true }); } catch { /* ignore */ }
  const runner = new LakeRunner({ lake, env });
  let handled = 0, reason = 'idle-timeout', idleSince = Date.now();
  logEvent({ event: 'start', pollMs, idleGraceMs });
  try {
    for (;;) {
      if (stopping || fs.existsSync(stopFile)) { reason = 'stop-request'; break; }
      try { lake.reloadPolicy(); } catch { /* keep last valid policy */ }
      const workers = runner.workers(lake.basePolicy);
      if ((!workers || Object.keys(workers).length === 0) && !runner.researchConfigured(lake.basePolicy)) { reason = 'no-configured-workers'; break; }
      const before = runner.spawned;
      const result = await runner.runOnce({ worker: 'lake-resident' });
      const spawned = runner.spawned - before;
      if (spawned > 0 || result.handled.length > 0) {
        handled += result.handled.length; idleSince = Date.now();
        logEvent({ event: 'work', handled: result.handled, spawned, waiting: result.waiting });
        continue;
      }
      if (Date.now() - idleSince >= idleGraceMs) { reason = 'idle-timeout'; break; }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, pollMs);
        if (signal) signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
  } finally {
    try { fs.rmSync(stopFile, { force: true }); } catch { /* already gone */ }
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    if (signal) signal.removeEventListener('abort', stop);
    release();
    logEvent({ event: 'stop', reason, handled });
  }
  return { started: true, pid: process.pid, reason, handled };
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly && process.argv.includes('--serve')) {
  serve().then((result) => { process.exitCode = result.started || result.reason === 'already-running' ? 0 : 1; }).catch(() => { process.exitCode = 1; });
}
