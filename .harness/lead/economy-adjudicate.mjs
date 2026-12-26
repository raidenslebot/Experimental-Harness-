// Append-only verdict corrections over immutable economy rows. Only explicit,
// cited Tier 1 / manager adjudications change the effective view; originals
// stay byte-for-byte in outcomes.jsonl and every correction remains auditable.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { STATE } from '../core/util.mjs';
import { outcomesFile, readOutcomes } from './economy.mjs';

export const adjudicationsFile = (state = STATE) => path.join(state, 'economy', 'adjudications.jsonl');
export const effectiveReportFile = (state = STATE) => path.join(state, 'economy', 'effective-report.json');
const VERDICTS = new Set(['accepted', 'rejected', 'inconclusive', 'incomplete']);
const clean = (value, name, max) => { const text = typeof value === 'string' ? value.trim() : ''; if (!text) throw new Error(`${name} is required.`); if (text.length > max) throw new Error(`${name} must be at most ${max} characters.`); return text; };
export function readAdjudications(state = STATE) {
  const file = adjudicationsFile(state); if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => { try { const row = JSON.parse(line); return row && typeof row === 'object' && row.targetRowId ? [row] : []; } catch { return []; } });
}
/** Apply the latest adjudication per immutable row without editing any original. */
export function effectiveOutcomeView(rows, adjudications) {
  const latest = new Map();
  for (const a of adjudications) latest.set(a.targetRowId, a);
  return rows.map((row) => {
    const originalVerdict = row.verdict ?? row.result;
    const correction = latest.get(row.id) ?? null;
    const effectiveVerdict = correction?.toVerdict ?? originalVerdict;
    return { ...row, originalVerdict, effectiveVerdict, effectiveResult: effectiveVerdict === 'accepted' ? 'accepted' : 'rejected', effectiveScore: typeof correction?.score === 'number' ? correction.score : row.score ?? null, adjudication: correction, corrected: Boolean(correction) };
  });
}
/** Append one explicit manager/Tier1 adjudication. Reapplying the same decision is a no-op. */
export function recordAdjudication(input, { state = STATE, at = Date.now() } = {}) {
  const rows = readOutcomes(state), targetRowId = clean(input?.targetRowId, 'targetRowId', 160), row = rows.find((item) => item.id === targetRowId);
  if (!row) throw new Error(`No economy outcome ${targetRowId}.`);
  if (!row.attributionKey && row.source !== 'dsh-session-log') throw new Error('Adjudications apply only to attributed outcomes; legacy rows keep their original explicit verdicts.');
  const toVerdict = String(input?.verdict ?? ''); if (!VERDICTS.has(toVerdict)) throw new Error('verdict must be accepted, rejected, inconclusive or incomplete.');
  if (toVerdict === 'accepted' && row.result === 'rejected' && input.resultAccepted === false) throw new Error('Conflicting result.');
  const actorRole = String(input?.actorRole ?? ''); if (!['tier1', 'manager'].includes(actorRole)) throw new Error('actorRole must be tier1 or manager.');
  const actor = clean(input.actor, 'actor', 120), reason = clean(input.reason, 'reason', 1000), citation = clean(input.citation, 'citation', 500);
  let score = null; if (input.score !== undefined && input.score !== null && input.score !== '') { score = Number(input.score); if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error('score must be between 0 and 100.'); }
  const existing = readAdjudications(state), latest = existing.filter((item) => item.targetRowId === targetRowId).at(-1);
  const fromVerdict = latest?.toVerdict ?? row.verdict ?? row.result;
  const key = createHash('sha256').update(JSON.stringify([targetRowId, toVerdict, actorRole, actor, citation, reason, score])).digest('hex').slice(0, 20);
  const duplicate = existing.find((item) => item.key === key); if (duplicate) return { duplicate: true, noop: true, record: duplicate };
  if (fromVerdict === toVerdict && (score === null || score === (row.score ?? null))) return { duplicate: true, noop: true, record: latest ?? null, reason: 'effective verdict already equals requested verdict' };
  const record = { version: 1, id: `J-${at.toString(36)}-${randomBytes(4).toString('hex')}`, at, targetRowId, key, fromVerdict, toVerdict, originalRowResult: row.result, actorRole, actor, reason, citation, ...(score === null ? {} : { score }), previousAdjudicationId: latest?.id ?? null };
  fs.mkdirSync(path.dirname(adjudicationsFile(state)), { recursive: true });
  fs.appendFileSync(adjudicationsFile(state), JSON.stringify(record) + '\n', 'utf8');
  return { duplicate: false, noop: false, record, effective: effectiveOutcomeView([row], [...existing, record])[0] };
}
const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0);
/** Live effective quality/tokens report. Unknown USD is counted separately and never replaced by zero. */
export function buildEffectiveReport({ state = STATE, at = Date.now() } = {}) {
  const rows = readOutcomes(state), adjudications = readAdjudications(state), effective = effectiveOutcomeView(rows, adjudications);
  const accepted = effective.filter((row) => row.effectiveVerdict === 'accepted'), scores = accepted.filter((row) => typeof row.effectiveScore === 'number' && Number.isFinite(row.effectiveScore));
  const pricedAccepted = accepted.filter((row) => typeof row.usd === 'number' && Number.isFinite(row.usd));
  const verdicts = {}; for (const row of effective) { const key = row.effectiveVerdict; const slot = verdicts[key] ??= { outcomes: 0, tokens: 0, usdKnown: 0, usdUnknownRows: 0 }; slot.outcomes += 1; slot.tokens += row.usage?.totalTokens ?? 0; if (typeof row.usd === 'number') slot.usdKnown += row.usd; else slot.usdUnknownRows += 1; }
  const report = {
    version: 1, kind: 'economy-effective-report', generatedAt: new Date(at).toISOString(), immutableRows: rows.length, adjudications: adjudications.length,
    effective: { outcomes: effective.length, acceptedOutcomes: accepted.length, acceptedTasks: new Set(accepted.map((row) => row.task)).size, acceptedWithExplicitScore: scores.length, meanAcceptedQuality: scores.length ? sum(scores, (row) => row.effectiveScore) / scores.length : null, totalTokens: sum(effective, (row) => row.usage?.totalTokens ?? 0), acceptedOutcomeTokens: sum(accepted, (row) => row.usage?.totalTokens ?? 0), tokensPerAccepted: accepted.length ? sum(effective, (row) => row.usage?.totalTokens ?? 0) / accepted.length : null, pricedAcceptedOutcomes: pricedAccepted.length, usdUnknownAcceptedOutcomes: accepted.length - pricedAccepted.length, knownUsdAccepted: pricedAccepted.length ? sum(pricedAccepted, (row) => row.usd) : null, costPerAcceptedUsd: accepted.length && pricedAccepted.length === accepted.length ? sum(pricedAccepted, (row) => row.usd) / accepted.length : null, usdKnownRows: effective.filter((row) => typeof row.usd === 'number').length, usdUnknownRows: effective.filter((row) => typeof row.usd !== 'number').length },
    byEffectiveVerdict: verdicts,
    outcomes: effective.map((row) => ({ id: row.id, task: row.task, sessionId: row.session ?? null, originalVerdict: row.originalVerdict, effectiveVerdict: row.effectiveVerdict, effectiveScore: row.effectiveScore, tokens: row.usage?.totalTokens ?? null, usd: typeof row.usd === 'number' ? row.usd : null, usdUnknown: typeof row.usd !== 'number', adjudication: row.adjudication ? { id: row.adjudication.id, actorRole: row.adjudication.actorRole, actor: row.adjudication.actor, reason: row.adjudication.reason, citation: row.adjudication.citation, at: row.adjudication.at } : null })),
    history: adjudications,
    note: 'usdKnownAccepted is null when no accepted row has a price; costPerAcceptedUsd is null unless every accepted row is priced. Unknown USD is never zero. Rejected/inconclusive/incomplete spend is included in tokensPerAccepted.',
  };
  fs.mkdirSync(path.dirname(effectiveReportFile(state)), { recursive: true }); fs.writeFileSync(effectiveReportFile(state), JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}
export function parseFlags(args) {
  const positionals = [], flags = {}; for (let i = 0; i < args.length; i += 1) { if (args[i].startsWith('--')) { const key = args[i].slice(2); const next = args[i + 1]; if (next === undefined || next.startsWith('--')) flags[key] = true; else { flags[key] = next; i += 1; } } else positionals.push(args[i]); } return { positionals, flags };
}
export function economyAdjudicateMain(argv = process.argv.slice(2)) {
  const { positionals, flags } = parseFlags(argv), action = positionals[0] ?? 'report', state = flags.state ?? STATE;
  if (action === 'apply') {
    const targetRowId = positionals[1]; if (!targetRowId || flags.verdict === true || flags.actorRole === true || !flags.actor || !flags.reason || !flags.citation) return { ok: false, error: 'Usage: node .harness/lead/economy-adjudicate.mjs apply <rowId> --verdict accepted|rejected|inconclusive|incomplete --actorRole tier1|manager --actor "<auditor>" --reason "<why>" --citation "<ledger/message/commit>" [--score 0-100]' };
    return { ok: true, ...recordAdjudication({ targetRowId, verdict: flags.verdict, actorRole: flags.actorRole, actor: flags.actor, reason: flags.reason, citation: flags.citation, score: flags.score }, { state }) };
  }
  if (action === 'report' || action === 'show') return { ok: true, report: buildEffectiveReport({ state }) };
  if (action === 'list') { const rows = effectiveOutcomeView(readOutcomes(state), readAdjudications(state)); return { ok: true, rows: rows.map((row) => ({ id: row.id, task: row.task, original: row.originalVerdict, effective: row.effectiveVerdict, tokens: row.usage?.totalTokens ?? null, adjudicated: row.corrected })) }; }
  return { ok: false, error: 'Usage: economy-adjudicate.mjs apply <rowId> --verdict ... --actorRole tier1|manager --actor ... --reason ... --citation ... | report | list' };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const result = economyAdjudicateMain(); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1; }
