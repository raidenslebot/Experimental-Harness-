// Real DSH usage attribution. Reads numeric buckets only from the installed
// Host's append-only session logs; never exports message text or credentials.
// Terminal, unambiguous worker sessions become economy rows, once per session.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { STATE } from '../core/util.mjs';
import { outcomesFile, readOutcomes, recordOutcome } from './economy.mjs';
import { prices } from './meter.mjs';

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const FIELDS = { inputTokens: 'input', cacheReadTokens: 'cacheRead', cacheWriteTokens: 'cacheWrite', outputTokens: 'output' };
const NUMBER_FIELDS = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens', 'totalTokens'];
const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 0);

/** DSH appends independent zstd frames. Node's one-shot decoder handles one; merge at frame boundaries. */
export function decodeZstdFrames(buffer) {
  const starts = [];
  for (let at = 0; (at = buffer.indexOf(MAGIC, at)) >= 0; at += MAGIC.length) starts.push(at);
  if (!starts.length) throw new Error('Not a zstd session log: no frame magic.');
  let text = '', frames = 0;
  for (let k = 0; k < starts.length;) {
    let decoded = false;
    for (let end = k + 1; end <= starts.length && !decoded; end += 1) {
      try {
        text += zlib.zstdDecompressSync(buffer.subarray(starts[k], end < starts.length ? starts[end] : buffer.length)).toString('utf8');
        decoded = true; frames += 1; k = end;
      } catch { /* a magic-like byte inside a frame: extend to the true boundary */ }
    }
    if (!decoded) { if (frames > 0) break; throw new Error('Damaged zstd session log frame.'); }
  }
  return { text, frames };
}

const messageText = (content) => Array.isArray(content) ? content.filter((part) => part?.type === 'text').map((part) => String(part.text ?? '')).join('\n') : typeof content === 'string' ? content : '';
const slug = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
const dayInDenver = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
export const localDayStart = (period = dayInDenver(Date.now())) => new Date(`${period}T00:00:00`).getTime();

/** Extract only hierarchy, model seat, tool names/counts and numeric usage from one real DSH log. */
export function readDshSession(file, { since = 0 } = {}) {
  const { text, frames } = decodeZstdFrames(fs.readFileSync(file));
  let header = null, label = null, lastType = '', lastTime = null, lastAssistantText = '', lastTurnEnd = false, calls = 0, commitCalls = 0;
  const providers = new Set(), models = new Set(), types = {}, usageKeys = new Set(), tools = {}, turnUsage = new Map();
  const usage = { calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record; try { record = JSON.parse(line); } catch { continue; }
    if (!record || typeof record !== 'object') continue;
    const type = String(record.type ?? ''); types[type] = (types[type] || 0) + 1; lastType = type;
    if (Number.isFinite(record.time)) lastTime = record.time;
    if (type === 'session') header = record;
    if (type === 'subagent/descriptor' && typeof record.data?.label === 'string') label = record.data.label;
    if (type === 'model/selection') { if (record.data?.provider) providers.add(String(record.data.provider)); if (record.data?.model) models.add(String(record.data.model)); }
    if (type === 'request/header') { const cfg = record.data?.header?.config; if (cfg?.provider) providers.add(String(cfg.provider)); if (cfg?.model) models.add(String(cfg.model)); }
    if (type === 'turn/end') lastTurnEnd = true;
    if (type === 'tool/call') {
      const name = record.data?.name ?? record.data?.call?.name ?? 'unknown'; tools[name] = (tools[name] || 0) + 1;
      const args = typeof record.data?.arguments === 'string' ? record.data.arguments : JSON.stringify(record.data?.arguments ?? record.data?.call ?? {});
      if (/git\s+commit\b/i.test(args)) commitCalls += 1;
    }
    if (type === 'assistant/message') {
      lastAssistantText = messageText(record.data?.message?.content ?? record.data?.content ?? '');
    }
    const u = record.data?.usage;
    if (u && typeof u === 'object' && NUMBER_FIELDS.some((key) => typeof u[key] === 'number')) {
      if (!Number.isFinite(record.time) || record.time < since) continue;
      const key = `${type}:${record.seq ?? usageKeys.size}`;
      if (usageKeys.has(key)) continue; usageKeys.add(key);
      for (const keyName of ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens']) usage[keyName] += n(u[keyName]);
      const computed = n(u.inputTokens) + n(u.cacheReadTokens) + n(u.cacheWriteTokens) + n(u.outputTokens);
      usage.totalTokens += typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens) ? n(u.totalTokens) : computed;
      usage.calls += 1;
      const turnKey = String(record.data?.turn ?? record.turn ?? 'unknown');
      const t = turnUsage.get(turnKey) ?? { turn: turnKey, calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 };
      t.calls += 1; for (const keyName of ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens']) t[keyName] += n(u[keyName]);
      t.totalTokens += typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens) ? n(u.totalTokens) : computed;
      turnUsage.set(turnKey, t);
    }
  }
  const id = header?.id || path.basename(path.dirname(file));
  const depth = Number.isInteger(header?.delegationDepth) ? header.delegationDepth : null;
  return { sessionId: String(id), parentSession: header?.parentSession ?? null, depth, origin: header?.origin ?? null, cwd: header?.cwd ?? null, createdAt: header?.createdAt ?? null, label, provider: providers.size === 1 ? [...providers][0] : null, model: models.size === 1 ? [...models][0] : null, providers: [...providers], models: [...models], usage, usageByTurn: [...turnUsage.values()], frames, types, tools, commitCalls, terminal: lastTurnEnd && lastType === 'turn/end' && lastAssistantText.trim().length > 0, lastType, lastTime, finalText: lastAssistantText, file };
}

/** Scan today's real DSH logs. Only the returned internal records carry finalText; exports omit it. */
export function scanDshSessions({ home = process.env.DSH_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '', '.dsh'), since = localDayStart(), now = Date.now() } = {}) {
  const base = path.join(home, 'sessions'), sessions = [];
  if (!fs.existsSync(base)) return sessions;
  for (const space of fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const workspace = path.join(base, space.name);
    for (const entry of fs.readdirSync(workspace, { withFileTypes: true }).filter((item) => item.isDirectory())) {
      const file = path.join(workspace, entry.name, 'session.v4.jsonl.zstd');
      if (!fs.existsSync(file)) continue;
      const stat = fs.statSync(file); if (stat.mtimeMs < since) continue;
      const session = readDshSession(file, { since });
      if (!session.usage.calls) continue;
      sessions.push({ ...session, workspaceKey: space.name, fileMtime: stat.mtimeMs, fileBytes: stat.size });
    }
  }
  return sessions.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

const cues = (text) => ({
  accepted: /\b(?:accepted|approved|delivered|installed|verified|proven)\b/i.test(text),
  committed: /\bcommitt(?:ed|ing)\b|[0-9a-f]{7,40}\b/i.test(text),
});

/**
 * Classify without inventing verdicts. Existing ledger verdicts win. A terminal
 * worker is accepted only with an actual successful-looking committed tool call
 * and matching final report; otherwise inconclusive. Root/lead/manage sessions
 * span several owed outcomes and stay unallocated. Active workers stay pending.
 */
export function attributeSessions(sessions, existingRows, { period = dayInDenver(Date.now()) } = {}) {
  existingRows = existingRows.filter((row) => row && typeof row === 'object');
  const withSession = new Set(existingRows.map((row) => row.session).filter(Boolean));
  const legacy = new Map(existingRows.filter((row) => !row.session && row.usage?.totalTokens > 0).map((row) => [row.usage.totalTokens, row]));
  const usedLegacy = new Set();
  const attributed = sessions.map((session) => {
    const managerRole = session.depth === 0 || /^(?:Lead|Manage|Coordinator|Supervisor)\b/i.test(session.label ?? '');
    const base = { sessionId: session.sessionId, label: session.label ?? 'root lead', depth: session.depth, parentSession: session.parentSession, provider: session.provider, model: session.model, usage: session.usage, terminal: session.terminal };
    const prior = legacy.get(session.usage.totalTokens);
    if (prior && !usedLegacy.has(prior.id)) {
      usedLegacy.add(prior.id);
      return { ...base, allocation: 'prior', task: prior.task, verdict: prior.verdict ?? prior.result, result: prior.result, score: prior.score ?? null, rowId: prior.id, mappingConfidence: 'high', evidence: ['prior-ledger-total-equals-session-total'], usd: typeof prior.usd === 'number' ? prior.usd : null };
    }
    if (withSession.has(session.sessionId)) {
      const priorRows = existingRows.filter((row) => row.session === session.sessionId);
      return { ...base, allocation: 'booked', task: priorRows[0].task, verdict: priorRows[0].verdict ?? priorRows[0].result, result: priorRows[0].result, score: priorRows[0].score ?? null, rowId: priorRows[0].id, mappingConfidence: 'high', evidence: ['already-booked-session-id'], usd: typeof priorRows[0].usd === 'number' ? priorRows[0].usd : null };
    }
    if (managerRole) return { ...base, allocation: 'unallocated', task: null, verdict: 'unallocated', result: null, mappingConfidence: 'low', reason: 'root/lead/manage role spans several owed outcomes; session-level allocation would invent attribution', evidence: ['role-scope-not-single-outcome'] };
    if (!session.terminal) return { ...base, allocation: 'pending', task: null, verdict: 'incomplete', result: null, mappingConfidence: 'high', reason: 'worker session still active at snapshot; no final verdict yet', evidence: ['no-terminal-turn'] };
    const text = session.finalText ?? '';
    const seen = cues(text);
    const task = `dsh-${period}/${slug(session.label) || `session-${session.sessionId.slice(0, 8)}`}`;
    return { ...base, allocation: 'new', task, verdict: 'inconclusive', result: 'rejected', score: null, mappingConfidence: 'medium', evidence: ['direct-descriptor-label', 'terminal-worker-report', ...(session.commitCalls > 0 ? ['tool-call-git-commit'] : []), 'no-explicit-manager-adjudication'], reason: 'worker report and any git commit are delivery evidence only, never a manager verdict; booked inconclusive until explicit adjudication' };
  });
  return attributed;
}

const publicUsage = (u) => ({ calls: u.calls, inputTokens: u.inputTokens, cacheReadTokens: u.cacheReadTokens, cacheWriteTokens: u.cacheWriteTokens, outputTokens: u.outputTokens, totalTokens: u.totalTokens });
const addUsage = (sum, u) => { for (const key of Object.keys(sum)) sum[key] += n(u[key]); };
const empty = () => ({ calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 });

/** Book terminal worker verdicts, one row per session. Re-running never books a session twice. */
export async function runSessionAttribution({ state = STATE, home, since = localDayStart(), now = Date.now(), period = dayInDenver(now), book = true, priceList = prices() } = {}) {
  const sessions = scanDshSessions({ home, since, now });
  const existing = readOutcomes(state);
  const attributed = attributeSessions(sessions, existing, { period });
  const bookedNow = [];
  for (const item of attributed) {
    if (!book || item.allocation !== 'new') continue;
    if (item.provider === null || item.model === null) { item.allocation = 'pending-seat'; item.reason = 'session has no unambiguous single provider/model seat'; continue; }
    const u = item.usage;
    const row = await recordOutcome({
      task: item.task, tier: 3, provider: item.provider, model: item.model, result: item.result, verdict: item.verdict,
      class: 'dsh-session', workflow: 'delegated-worker', by: 'attribution:session-log',
      note: `Attributed from real DSH session log numeric usage only (${item.evidence.join(', ')}).${item.reason ? ` ${item.reason}` : ''}`,
      observedSession: item.sessionId, telemetrySource: 'dsh-session-log', calls: u.calls,
      inputTokens: u.inputTokens, cacheReadTokens: u.cacheReadTokens, cacheWriteTokens: u.cacheWriteTokens, outputTokens: u.outputTokens,
      attributionKey: `dsh-session:${item.sessionId}`, evidence: item.evidence,
    }, { state, at: now, priceList });
    bookedNow.push(row); item.allocation = 'booked'; item.rowId = row.id; item.usd = row.usd;
  }
  const after = readOutcomes(state), newRows = after.filter((row) => row.attributionKey || row.source === 'dsh-session-log');
  const priorRows = after.filter((row) => !row.attributionKey && row.source !== 'dsh-session-log');
  const totals = { observed: empty(), prior: empty(), newBooked: empty(), unallocated: empty(), pending: empty() };
  const sessionById = new Map(attributed.map((item) => [item.sessionId, item]));
  for (const session of sessions) {
    addUsage(totals.observed, session.usage);
    const item = sessionById.get(session.sessionId);
    if (item.allocation === 'prior') addUsage(totals.prior, session.usage);
    else if (item.allocation === 'booked') addUsage(totals.newBooked, session.usage);
    else if (item.allocation === 'unallocated') addUsage(totals.unallocated, session.usage);
    else addUsage(totals.pending, session.usage);
  }
  const acceptedRows = newRows.filter((row) => row.result === 'accepted');
  const pricedAccepted = acceptedRows.filter((row) => typeof row.usd === 'number' && row.usd >= 0);
  const pricedAll = newRows.filter((row) => typeof row.usd === 'number' && row.usd >= 0);
  const budget = empty(); for (const row of after) if (row.usage) addUsage(budget, row.usage);
  const allAcceptedRows = after.filter((row) => row.result === 'accepted');
  const publicItem = (item) => ({ sessionId: item.sessionId, label: item.label, depth: item.depth, parentSession: item.parentSession, provider: item.provider, model: item.model, usage: publicUsage(item.usage), allocation: item.allocation, task: item.task, verdict: item.verdict, result: item.result, score: item.score ?? null, usd: typeof item.usd === 'number' ? item.usd : null, bookingRowId: item.rowId ?? null, mappingConfidence: item.mappingConfidence, evidence: item.evidence, reason: item.reason ?? null });
  const exportData = {
    version: 1, kind: 'dsh-session-usage-attribution', generatedAt: new Date(now).toISOString(), period, timezone: 'America/Denver', source: 'real DSH session.v4.jsonl.zstd numeric usage records only; no request texts, messages, credentials or private words included',
    window: { since: new Date(since).toISOString(), through: new Date(now).toISOString() },
    totals: { observed: totals.observed, priorFourRows: totals.prior, newlyBooked: totals.newBooked, unallocatedRootManager: totals.unallocated, pendingActiveWorkers: totals.pending, entireEconomyLedgerAfterRun: budget },
    counts: { observedSessions: sessions.length, priorRows: priorRows.length, newBookedSessions: newRows.length, newlyBookedThisRun: bookedNow.length, unallocatedSessions: attributed.filter((i) => i.allocation === 'unallocated').length, pendingSessions: attributed.filter((i) => !['prior', 'booked', 'unallocated'].includes(i.allocation)).length, ledgerRowsAfterRun: after.length },
    economics: { pricingTableRows: priceList.length, newlyBookedRowsWithKnownUsd: pricedAll.length, newlyBookedRowsUnknownUsd: newRows.length - pricedAll.length, newlyAcceptedRows: acceptedRows.length, newlyAcceptedRowsWithKnownUsd: pricedAccepted.length, knownUsdAccepted: pricedAccepted.reduce((sum, row) => sum + row.usd, 0), costPerAcceptedUsd: pricedAccepted.length === acceptedRows.length && acceptedRows.length ? pricedAccepted.reduce((sum, row) => sum + row.usd, 0) / acceptedRows.length : null, newTokensPerAccepted: acceptedRows.length ? newRows.reduce((sum, row) => sum + (row.usage?.totalTokens ?? 0), 0) / acceptedRows.length : null, newAverageAcceptedRowTokens: acceptedRows.length ? acceptedRows.reduce((sum, row) => sum + (row.usage?.totalTokens ?? 0), 0) / acceptedRows.length : null, ledgerAcceptedRows: allAcceptedRows.length, ledgerTokensPerAccepted: allAcceptedRows.length ? budget.totalTokens / allAcceptedRows.length : null, note: 'USD stays null unless the shared price table priced the complete row. newTokensPerAccepted = all newly booked tokens divided by newly accepted outcomes. ledgerTokensPerAccepted = all ledger tokens (accepted, rejected, inconclusive) divided by accepted outcomes; unallocated and pending usage is outside the ledger.' },
    priorRows: priorRows.map((row) => ({ id: row.id, task: row.task, result: row.result, verdict: row.verdict ?? row.result, score: row.score ?? null, tokens: row.usage?.totalTokens ?? null, buckets: row.usage && row.usage.inputTokens !== undefined ? row.usage : null, usd: row.usd ?? null, sessionId: attributed.find((item) => item.rowId === row.id)?.sessionId ?? row.session ?? null, source: 'prior-ledger-untouched' })),
    newBookings: newRows.map((row) => ({ id: row.id, sessionId: row.session, task: row.task, tier: row.tier, provider: row.provider, model: row.model, verdict: row.verdict ?? row.result, result: row.result, usage: row.usage, usd: row.usd ?? null, priced: typeof row.usd === 'number', attributionKey: row.attributionKey, evidence: row.evidence ?? [], source: row.source })),
    sessions: attributed.map(publicItem),
  };
  return { exportData, bookedNow, outcomes: after, sessions: attributed };
}

export async function attributionMain(args = []) {
  const periodArg = args.find((arg) => /^\d{4}-\d{2}-\d{2}$/.test(arg));
  const now = Date.now(), period = periodArg || dayInDenver(now), since = localDayStart(period);
  const result = await runSessionAttribution({ period, since, now });
  const dir = path.join(STATE, 'economy'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'attribution-export.json');
  fs.writeFileSync(file, JSON.stringify(result.exportData, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ export: file, totals: result.exportData.totals, counts: result.exportData.counts, economics: result.exportData.economics, bookedNow: result.bookedNow.map((row) => ({ id: row.id, sessionId: row.session, task: row.task, verdict: row.verdict, tokens: row.usage.totalTokens, usd: row.usd })) }, null, 2));
  return result.exportData;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) attributionMain(process.argv.slice(2)).catch((error) => { console.error(error?.stack || error); process.exitCode = 1; });
