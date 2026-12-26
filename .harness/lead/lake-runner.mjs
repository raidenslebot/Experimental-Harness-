// Production lake dispatcher: consumes durable leases and invokes each named
// owner's configured worker command as a real isolated child process. All
// owner/domain/command names come from policy data, never hardcoded here.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, STATE } from '../core/util.mjs';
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
export function invokeWorkerCommand(command, job, { env = process.env, cwd = ROOT, timeoutMs = 120000, maxOutputBytes = 1048576 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command.command, Array.isArray(command.args) ? command.args : [], {
        cwd: command.cwd ? path.resolve(command.cwd) : cwd,
        env: { ...env, ...(command.env || {}) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch (error) { reject(error); return; }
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
  }
  workers(policy = {}) { return policy.workers ?? this.explicitWorkers ?? this.lake.basePolicy.workers ?? {}; }
  resolve(lease, policy) {
    const table = this.workers(policy), worker = table[lease.owner];
    if (!worker || typeof worker.command !== 'string' || !worker.command) throw new Error(`No configured worker command for owner "${lease.owner}".`);
    return worker;
  }
  async execute(lease, item, policy) {
    const worker = this.resolve(lease, policy);
    this.spawned += 1;
    const job = { protocol: 1, runnerPid: process.pid, lease, item };
    const raw = await invokeWorkerCommand(worker, job, { env: this.env, cwd: ROOT, timeoutMs: this.timeoutMs, maxOutputBytes: this.maxOutputBytes });
    const parsed = parseWorkerOutput(raw);
    const usage = resolveWorkerUsage(parsed.usage, { stateDir: this.economyStateDir, priceList: this.priceList });
    return parsed.ok
      ? { ok: true, evidence: parsed.evidence, actualUsd: usage.actualUsd, actualTokens: usage.actualTokens, quality: parsed.quality, usageResolution: usage }
      : { ok: false, error: parsed.error, actualUsd: usage.actualUsd, actualTokens: usage.actualTokens, retryable: parsed.retryable, usageResolution: usage };
  }
  /** One bounded event-driven pass over currently ready work. Each lease spawns at most one child process. */
  async runOnce({ policy = {}, worker = 'lake-runner', onSpawn = null } = {}) {
    const configured = this.workers(policy);
    if (!configured || typeof configured !== 'object' || Object.keys(configured).length === 0) {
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

let sharedRunner = null;
export const runOnce = (options) => (sharedRunner ??= new LakeRunner()).runOnce(options);
