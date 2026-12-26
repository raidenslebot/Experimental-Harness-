// Per-worker seat budget from REAL DSH usage. A bloated session is sealed at a
// turn boundary and replaced by a fresh bounded worker carrying only compact
// role/task/durable-artifact handoff. No transcript text enters seat state.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE } from '../core/util.mjs';
import { readDshSession, scanDshSessions, localDayStart } from './economy-sessions.mjs';
import { costOf, prices } from './meter.mjs';

export const DEFAULT_POLICY = Object.freeze({ maxSessionTokens: 25_000_000, maxCacheReadTokens: 20_000_000, maxInputTokens: 2_000_000, maxOutputTokens: 1_500_000, maxTurns: null, maxSpendUsd: null, nextTurnEstimateTokens: 100_000, nextTurnEstimateUsd: null, allowLongTaskCheckpoints: true, maxCheckpoints: 2 });
export const seatsFile = (state = STATE) => path.join(state, 'worker-budget', 'state.json');
export const defaultPolicyFile = path.resolve('.harness/ledger/worker-budget/policy.json');
export const loadPolicy = (file = defaultPolicyFile) => ({ ...DEFAULT_POLICY, ...(file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : {}) });
const emptyState = () => ({ version: 1, seats: {}, seals: [] });
const loadState = (state) => { const file = seatsFile(state); if (!fs.existsSync(file)) return emptyState(); const data = JSON.parse(fs.readFileSync(file, 'utf8')); return { version: 1, seats: data.seats || {}, seals: Array.isArray(data.seals) ? data.seals : [] }; };
const saveState = (state, data) => { const file = seatsFile(state); fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8'); fs.renameSync(tmp, file); };
const zero = () => ({ calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 });
const safeUsage = (u) => ({ calls: u?.calls ?? 0, inputTokens: u?.inputTokens ?? 0, cacheReadTokens: u?.cacheReadTokens ?? 0, cacheWriteTokens: u?.cacheWriteTokens ?? 0, outputTokens: u?.outputTokens ?? 0, totalTokens: u?.totalTokens ?? 0 });
const artifacts = (list) => [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).filter((x) => !/[\r\n]/.test(x) && x.length <= 240))].slice(0, 32);

/** Actual threshold crossings for a seat's own session usage. */
export function budgetReasons(usage, policy, { beforeWork = false } = {}) {
  const reasons = [], u = usage || zero();
  if (Number.isFinite(policy.maxSessionTokens) && u.totalTokens > policy.maxSessionTokens) reasons.push(`session-tokens:${u.totalTokens}>${policy.maxSessionTokens}`);
  if (Number.isFinite(policy.maxCacheReadTokens) && u.cacheReadTokens > policy.maxCacheReadTokens) reasons.push(`cache-read:${u.cacheReadTokens}>${policy.maxCacheReadTokens}`);
  if (Number.isFinite(policy.maxInputTokens) && u.inputTokens > policy.maxInputTokens) reasons.push(`input:${u.inputTokens}>${policy.maxInputTokens}`);
  if (Number.isFinite(policy.maxOutputTokens) && u.outputTokens > policy.maxOutputTokens) reasons.push(`output:${u.outputTokens}>${policy.maxOutputTokens}`);
  if (Number.isFinite(policy.maxTurns) && u.calls > policy.maxTurns) reasons.push(`turns:${u.calls}>${policy.maxTurns}`);
  if (beforeWork) {
    const estimate = Number(policy.nextTurnEstimateTokens ?? 0);
    if (Number.isFinite(policy.maxSessionTokens) && u.totalTokens + estimate > policy.maxSessionTokens) reasons.push(`projected-session-tokens:${u.totalTokens + estimate}>${policy.maxSessionTokens}`);
    if (Number.isFinite(policy.maxSpendUsd)) {
      const spend = usage?.spendUsd;
      const est = policy.nextTurnEstimateUsd;
      if (typeof spend !== 'number' || !Number.isFinite(spend)) reasons.push('spend-unpriced:unknown USD cannot satisfy a hard spend guard');
      else if (typeof est !== 'number' || !Number.isFinite(est) || est < 0) reasons.push('spend-estimate-missing');
      else if (spend + est > policy.maxSpendUsd) reasons.push(`projected-spend-usd:${spend}+${est}>${policy.maxSpendUsd}`);
    }
  }
  return reasons;
}
export function sessionFile(home, sessionId) {
  const base = path.join(home, 'sessions');
  for (const workspace of fs.existsSync(base) ? fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()) : []) {
    const file = path.join(base, workspace.name, sessionId, 'session.v4.jsonl.zstd'); if (fs.existsSync(file)) return file;
  }
  return null;
}

export class WorkerBudget {
  constructor({ state = STATE, home = process.env.DSH_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '', '.dsh'), policy = DEFAULT_POLICY, now = () => Date.now(), priceList = prices() } = {}) {
    this.state = state; this.home = home; this.policy = { ...DEFAULT_POLICY, ...policy }; this.now = now; this.priceList = priceList;
  }
  read() { return loadState(this.state); }
  _refresh(seat) {
    if (!seat.sessionId) return seat;
    const file = sessionFile(this.home, seat.sessionId); if (!file) return seat;
    const observed = readDshSession(file, { since: 0 }), u = safeUsage(observed.usage);
    const spend = observed.model ? costOf(observed.model, { input: u.inputTokens, read: u.cacheReadTokens, write: u.cacheWriteTokens, output: u.outputTokens }, this.priceList) : null;
    seat.usage = { ...u, spendUsd: typeof spend === 'number' && Number.isFinite(spend) ? spend : null, model: observed.model, provider: observed.provider };
    seat.usageByTurn = (observed.usageByTurn || []).map((t) => ({ ...t }));
    seat.observedAt = this.now();
    return seat;
  }
  _fresh(owner, role, generation, carry = null) {
    return { owner, role: role || carry?.role || 'worker', generation, status: 'active', sessionId: null, createdAt: this.now(), usage: { ...zero(), spendUsd: null, model: null, provider: null }, usageByTurn: [], task: carry?.task ?? null, handoff: carry?.handoff ?? null };
  }
  _sealAndRotate(data, seat, reasons, now, { completedTask = false } = {}) {
    const activeTask = seat.task && seat.task.status === 'active' ? seat.task : null;
    seat.status = 'sealed'; seat.sealedAt = now; seat.sealReasons = reasons; seat.sealVerdict = activeTask ? 'checkpoint' : 'incomplete';
    data.seals.push({ version: 1, at: now, owner: seat.owner, generation: seat.generation, sessionId: seat.sessionId, reasons, verdict: seat.sealVerdict, usage: seat.usage, artifacts: seat.task?.artifacts ?? [] });
    const checkpoints = seat.task?.checkpointCount ?? seat.checkpointCount ?? 0;
    if (activeTask && !this.policy.allowLongTaskCheckpoints) return { rotated: false, blocked: true, reasons: [...reasons, 'checkpoints-disabled'] };
    if (activeTask && checkpoints >= this.policy.maxCheckpoints) return { rotated: false, blocked: true, reasons: [...reasons, `checkpoint-ceiling:${checkpoints}/${this.policy.maxCheckpoints}`] };
    const task = activeTask ? { ...activeTask, artifacts: artifacts(activeTask.artifacts), summary: activeTask.summary ?? '' } : null;
    // Compact handoff only: role, owed task, durable artifact refs and summary.
    // Never copy messages, prompts, raw transcript or runtime credentials.
    const handoff = { role: seat.role, previousSeat: { owner: seat.owner, generation: seat.generation, sessionId: seat.sessionId }, reason: 'budget-exhausted', sealedAt: now, task: task ? { id: task.id, title: task.title, mode: task.mode, summary: String(task.summary ?? '').slice(0, 1200), checkpointCount: checkpoints + 1 } : null, artifacts: artifacts([...(task?.artifacts ?? []), ...(seat.handoff?.artifacts ?? [])]) };
    const fresh = this._fresh(seat.owner, seat.role, seat.generation + 1, { task: task ? { ...task, checkpointCount: checkpoints + 1, status: 'active', handoffFrom: handoff.previousSeat } : null, handoff });
    data.seats[seat.owner] = fresh;
    return { rotated: true, blocked: false, fresh, sealed: { owner: seat.owner, generation: seat.generation, sessionId: seat.sessionId, reasons, verdict: seat.sealVerdict } };
  }
  /** Register or rebind a worker seat to its real DSH session. */
  register({ owner, sessionId = null, role = 'worker', taskId = null, title = '', mode = 'single', summary = '', artifact = [] }) {
    const data = this.read(), now = this.now(); let seat = data.seats[owner];
    if (!seat) { seat = this._fresh(owner, role, 1); data.seats[owner] = seat; }
    if (seat.status !== 'active') throw new Error(`Seat ${owner} is sealed; call admit for a fresh bounded seat.`);
    if (sessionId) { if (seat.sessionId && seat.sessionId !== sessionId) throw new Error('Bind a fresh seat before changing sessionId.'); seat.sessionId = sessionId; this._refresh(seat); }
    if (taskId) seat.task = { id: taskId, title: String(title || taskId), mode: mode === 'long-running' ? 'long-running' : 'single', summary: String(summary).slice(0, 1200), artifacts: artifacts(artifact), checkpointCount: seat.task?.id === taskId ? seat.task.checkpointCount ?? 0 : 0, status: 'active' };
    saveState(this.state, data); return seat;
  }
  /** Refresh all bound active seats and seal/rotate any that crossed its own thresholds. */
  sync() {
    const data = this.read(), events = [];
    for (const seat of Object.values(data.seats)) {
      if (seat.status !== 'active') continue; this._refresh(seat); const reasons = budgetReasons(seat.usage, this.policy);
      if (reasons.length) events.push(this._sealAndRotate(data, seat, reasons, this.now()));
    }
    saveState(this.state, data); return { events, seats: Object.values(data.seats), seals: data.seals };
  }
  /** Hard pre-work guard. Refreshes actual usage first, rotates a bloated seat, then projects the next turn. */
  admit({ owner, role = null, taskId = null, title = '', mode = 'single', summary = '', artifact = [] }) {
    const data = this.read(), now = this.now(); let events = [];
    let seat = data.seats[owner];
    if (!seat) { seat = this._fresh(owner, role, 1); data.seats[owner] = seat; }
    if (seat.status === 'active' && seat.sessionId) {
      this._refresh(seat); const reasons = budgetReasons(seat.usage, this.policy);
      if (reasons.length) { const rotated = this._sealAndRotate(data, seat, reasons, now); events.push(rotated); if (rotated.blocked) { saveState(this.state, data); return { admitted: false, blocked: true, reasons: rotated.reasons, events, seat: data.seats[owner] }; } seat = rotated.fresh; }
    }
    if (seat.status === 'sealed') { const rotated = this._sealAndRotate(data, seat, ['explicit-reseal'], now); events.push(rotated); if (rotated.blocked) { saveState(this.state, data); return { admitted: false, blocked: true, reasons: rotated.reasons, events, seat }; } seat = rotated.fresh; }
    // Before spending the next turn, rotate an under-cap-but-too-full seat
    // rather than stranding work at the projected threshold.
    const projectedNow = budgetReasons(seat.usage, this.policy, { beforeWork: true });
    if (seat.sessionId && projectedNow.some((reason) => reason.startsWith('projected-session-tokens:') || reason.startsWith('projected-spend-usd:'))) {
      const rotated = this._sealAndRotate(data, seat, projectedNow, now); events.push(rotated);
      if (rotated.blocked) { saveState(this.state, data); return { admitted: false, blocked: true, reasons: rotated.reasons, events, seat: data.seats[owner] }; } seat = rotated.fresh;
    }
    // Actual mid-task work is never silently replaced by a different task.
    if (seat.task?.status === 'active' && taskId && seat.task.id !== taskId) { saveState(this.state, data); return { admitted: false, blocked: true, reasons: [`unfinished-handoff:${seat.task.id}`], events, seat }; }
    if (taskId && (!seat.task || seat.task.status !== 'active')) {
      seat.task = { id: taskId, title: String(title || taskId), mode: mode === 'long-running' ? 'long-running' : 'single', summary: String(summary).slice(0, 1200), artifacts: artifacts(artifact), checkpointCount: seat.task?.checkpointCount ?? 0, status: 'active' };
      seat.role = role || seat.role;
    }
    const projected = { ...seat.usage }; const reasons = budgetReasons(projected, this.policy, { beforeWork: true });
    if (reasons.length) { seat.task && (seat.task.status = seat.task.status ?? 'active'); saveState(this.state, data); return { admitted: false, blocked: true, reasons, events, seat }; }
    saveState(this.state, data); return { admitted: true, blocked: false, reasons: [], events, seat };
  }
  complete({ owner, verdict, artifact = [] }) {
    if (!['accepted', 'rejected', 'checkpoint', 'incomplete'].includes(verdict)) throw new Error('verdict must be accepted, rejected, checkpoint or incomplete.');
    const data = this.read(), seat = data.seats[owner]; if (!seat || seat.status !== 'active' || seat.task?.status !== 'active') throw new Error('No active seat task to complete.');
    this._refresh(seat); seat.task.status = verdict === 'accepted' || verdict === 'rejected' ? 'done' : 'active'; seat.task.verdict = verdict; seat.task.artifacts = artifacts([...(seat.task.artifacts ?? []), ...artifact]);
    saveState(this.state, data); return seat;
  }
}

/** Read-only capacity report over real sessions; shows which would be sealed by current thresholds. */
export function workerBudgetReport({ home, since = localDayStart(), policy = loadPolicy() } = {}) {
  const sessions = scanDshSessions({ home, since }), rows = sessions.map((s) => ({ sessionId: s.sessionId, label: s.label ?? 'root lead', depth: s.depth, usage: safeUsage(s.usage), reasons: budgetReasons({ ...s.usage, spendUsd: null }, policy) })).sort((a, b) => b.usage.totalTokens - a.usage.totalTokens);
  return { version: 1, generatedAt: new Date().toISOString(), policy, observedSessions: rows.length, overBudgetSessions: rows.filter((r) => r.reasons.length).length, overBudgetTokens: rows.filter((r) => r.reasons.length).reduce((sum, r) => sum + r.usage.totalTokens, 0), rows };
}
export function parseBudgetArgs(args) {
  const positionals = [], flags = {}; for (let i = 0; i < args.length; i += 1) { if (args[i].startsWith('--')) { const key = args[i].slice(2), next = args[i + 1]; if (next === undefined || next.startsWith('--')) flags[key] = []; else { (flags[key] ??= []).push(next); i += 1; } } else positionals.push(args[i]); } return { positionals, flags };
}
export function workerBudgetMain(argv = process.argv.slice(2)) {
  const { positionals, flags } = parseBudgetArgs(argv), action = positionals[0] ?? 'report';
  if (action === 'report') {
    const report = workerBudgetReport({ policy: loadPolicy(flags.policy?.[0]) }), file = path.join(STATE, 'economy', 'worker-budget-report.json'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', 'utf8');
    return { ok: true, file, policy: report.policy, observedSessions: report.observedSessions, overBudgetSessions: report.overBudgetSessions, overBudgetTokens: report.overBudgetTokens, top: report.rows.slice(0, 8).map((r) => ({ label: r.label, sessionId: r.sessionId, tokens: r.usage.totalTokens, cacheRead: r.usage.cacheReadTokens, calls: r.usage.calls, reasons: r.reasons })) };
  }
  const budget = new WorkerBudget({ policy: loadPolicy(flags.policy?.[0]) }), one = (name) => flags[name]?.[0];
  if (action === 'register') return { ok: true, seat: budget.register({ owner: one('owner'), sessionId: one('session'), role: one('role') ?? 'worker', taskId: one('task'), title: one('title') ?? '', mode: one('mode') ?? 'single', summary: one('summary') ?? '', artifact: flags.artifact ?? [] }) };
  if (action === 'sync') return { ok: true, ...budget.sync() };
  if (action === 'admit') return { ok: true, ...budget.admit({ owner: one('owner'), role: one('role'), taskId: one('task'), title: one('title') ?? '', mode: one('mode') ?? 'single', summary: one('summary') ?? '', artifact: flags.artifact ?? [] }) };
  if (action === 'complete') return { ok: true, seat: budget.complete({ owner: one('owner'), verdict: one('verdict'), artifact: flags.artifact ?? [] }) };
  return { ok: false, error: 'Usage: node .harness/lead/worker-budget.mjs report | register --owner X --session ID --role ... --task ID [--title ...] [--mode long-running] [--artifact ref] | sync | admit --owner X --task ID ... | complete --owner X --verdict accepted|rejected [--artifact ref]' };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const result = workerBudgetMain(); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1; }
