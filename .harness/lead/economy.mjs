// Outcome ledger for the tiered agent economy. Usage alone is not quality: this
// joins explicit reviewer/human verdicts to the token and money cost of the
// attempts that produced them. It never invents a verdict, price or token count.
import path from 'node:path';
import { appendLine, now, plural, Problem, readLines, short, STATE } from '../core/util.mjs';
import { costOf, prices } from './meter.mjs';

export const outcomesFile = (state = STATE) => path.join(state, 'economy', 'outcomes.jsonl');
export const attemptsLedger = (state = STATE) => path.join(state, 'economy', 'attempts.jsonl');
export const dshUsageFile = (state = STATE) => path.join(state, 'dsh-bridge', 'usage.jsonl');
export const readOutcomes = (state = STATE) => readLines(outcomesFile(state)).filter((r) => r && typeof r === 'object' && typeof r.task === 'string');
export const readAttempts = (state = STATE) => readLines(attemptsLedger(state)).filter((r) => r && typeof r === 'object' && typeof r.id === 'string');

const nonNegative = (value, name, integer = false) => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) throw new Problem(`${name} must be a ${integer ? 'whole ' : ''}number of at least 0.`);
  return n;
};
const text = (value, name, max, required = true) => {
  if (value === undefined || value === null || value === true) {
    if (required) throw new Problem(`${name} is required.`);
    return null;
  }
  const s = String(value).trim();
  if (!s) { if (required) throw new Problem(`${name} is required.`); return null; }
  if (s.length > max) throw new Problem(`${name} must be at most ${max} characters.`);
  return s;
};

/** Aggregate the bridge's append-only DSH usage records for one DSH session. */
export function aggregateDshUsage(sessionId, state = STATE) {
  const rows = readLines(dshUsageFile(state)).filter((r) => r && r.sessionId === String(sessionId) && r.usage && typeof r.usage === 'object');
  const calls = rows.length;
  if (!calls) return null;
  const sums = { calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0, durationMs: 0, errors: 0 };
  const providers = new Set(), models = new Set();
  for (const row of rows) {
    const u = row.usage;
    sums.calls += 1;
    sums.inputTokens += nonNegative(u.inputTokens ?? 0, 'inputTokens', true);
    sums.cacheReadTokens += nonNegative(u.cacheReadTokens ?? 0, 'cacheReadTokens', true);
    sums.cacheWriteTokens += nonNegative(u.cacheWriteTokens ?? 0, 'cacheWriteTokens', true);
    sums.outputTokens += nonNegative(u.outputTokens ?? 0, 'outputTokens', true);
    sums.reasoningTokens += nonNegative(u.reasoningTokens ?? 0, 'reasoningTokens', true);
    const computed = nonNegative(u.inputTokens ?? 0, 'inputTokens', true) + nonNegative(u.cacheReadTokens ?? 0, 'cacheReadTokens', true) + nonNegative(u.cacheWriteTokens ?? 0, 'cacheWriteTokens', true) + nonNegative(u.outputTokens ?? 0, 'outputTokens', true);
    sums.totalTokens += u.totalTokens == null ? computed : nonNegative(u.totalTokens, 'totalTokens', true);
    sums.durationMs += nonNegative(row.durationMs ?? 0, 'durationMs', true);
    if (row.error === true) sums.errors += 1;
    if (typeof row.provider === 'string') providers.add(row.provider);
    if (typeof row.model === 'string') models.add(row.model);
  }
  return { ...sums, provider: providers.size === 1 ? [...providers][0] : null, model: models.size === 1 ? [...models][0] : null, providers: [...providers].sort(), models: [...models].sort() };
}

/** Price every recorded call in one DSH session from the shared price table. Null unless every call is priced. */
export function priceDshSession(sessionId, state = STATE, priceList = []) {
  const rows = readLines(dshUsageFile(state)).filter((r) => r && r.sessionId === String(sessionId));
  if (!rows.length) return null;
  let total = 0;
  for (const row of rows) {
    const u = row.usage;
    if (!u || typeof u !== 'object' || !row.model) return null;
    const cost = costOf(row.model, { input: u.inputTokens ?? 0, read: u.cacheReadTokens ?? 0, write: u.cacheWriteTokens ?? 0, output: u.outputTokens ?? 0 }, priceList);
    if (cost === null || !Number.isFinite(cost)) return null;
    total += cost;
  }
  return total;
}

/** Price each observed seat in a captured turn from the shared price table. Null unless every seat is priced. */
export function priceAttempt(record, priceList = []) {
  const seats = Array.isArray(record?.seats) && record.seats.length ? record.seats : [record];
  if (!seats.length) return null;
  let total = 0;
  for (const seat of seats) {
    if (!seat || typeof seat.model !== 'string' || !seat.model) return null;
    const cost = costOf(seat.model, { input: seat.inputTokens ?? 0, read: seat.cacheReadTokens ?? 0, write: seat.cacheWriteTokens ?? 0, output: seat.outputTokens ?? 0 }, priceList);
    if (cost === null || !Number.isFinite(cost)) return null;
    total += cost;
  }
  return total;
}

/** Append one decided attempt. `result` is the verdict; no attempt is assumed accepted. */
export async function recordOutcome(input, { state = STATE, at = Date.now(), priceList = [] } = {}) {
  if (!input || typeof input !== 'object') throw new Problem('An outcome needs a task, tier, answering seat, and result.');
  const task = text(input.task, 'task', 240);
  const result = input.result;
  if (result !== 'accepted' && result !== 'rejected') throw new Problem('result must be accepted or rejected.');
  const tier = nonNegative(input.tier, 'tier', true);
  if (tier < 1 || tier > 3) throw new Problem('tier must be 1, 2, or 3.');
  const taskClass = input.class === undefined ? null : text(input.class, 'class', 64).toLowerCase();
  if (taskClass !== null && !/^[a-z0-9][a-z0-9_.-]*$/.test(taskClass)) throw new Problem('class must start with a letter or digit and use only lowercase letters, digits, dots, hyphens or underscores (at most 64 characters).');
  const workflow = input.workflow === undefined ? null : text(input.workflow, 'workflow', 64).toLowerCase();
  if (workflow !== null && !/^[a-z0-9][a-z0-9_.-]*$/.test(workflow)) throw new Problem('workflow must start with a letter or digit and use only lowercase letters, digits, dots, hyphens or underscores (at most 64 characters).');
  const effort = input.effort === undefined ? null : text(input.effort, 'effort', 24).toLowerCase();
  if (effort !== null && !/^(?:low|medium|high|xhigh|max)$/.test(effort)) throw new Problem('effort must be low, medium, high, xhigh, or max.');
  const session = text(input.session, 'session', 240, false);
  // Attribution from real DSH session logs supplies numeric buckets directly;
  // observedSession is provenance for the row, not a bridge-usage lookup.
  const observedSession = text(input.observedSession, 'observedSession', 240, false);
  const attempt = text(input.attempt, 'attempt', 160, false);
  const explicitTokens = input.tokens === undefined ? null : nonNegative(input.tokens, 'tokens', true);
  const bucketNames = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'];
  const suppliedBuckets = bucketNames.some((k) => input[k] !== undefined);
  const buckets = {};
  for (const k of bucketNames) buckets[k] = input[k] === undefined ? null : nonNegative(input[k], k, true);
  const reasoning = input.reasoningTokens === undefined ? null : nonNegative(input.reasoningTokens, 'reasoningTokens', true);
  if ([session, attempt, explicitTokens !== null || suppliedBuckets].filter(Boolean).length > 1) throw new Problem('Give one source of usage: an --attempt captured at a DSH turn boundary, a --session with bridge records, --input-tokens/--cache-read-tokens/--cache-write-tokens/--output-tokens, or --tokens. They cannot be combined.');
  const verdict = input.verdict === undefined ? result : String(input.verdict);
  if (!['accepted', 'rejected', 'inconclusive', 'incomplete'].includes(verdict)) throw new Problem('verdict must be accepted, rejected, inconclusive or incomplete.');
  if (verdict === 'accepted' && result !== 'accepted') throw new Problem('An accepted verdict needs result accepted.');
  const attributionKey = text(input.attributionKey, 'attributionKey', 240, false);
  const evidence = Array.isArray(input.evidence) ? input.evidence.slice(0, 16).map((item) => text(item, 'evidence item', 120)).filter(Boolean) : null;
  let usage = null, source = null, toolUse = null, provider = text(input.provider, 'provider', 120, false), model = text(input.model, 'model', 160, false);
  if (attempt) {
    const captured = readAttempts(state).find((r) => r.id === attempt);
    if (!captured) throw new Problem(`No captured attempt ${attempt} exists. Run h economy attempts to list turn-boundary records supplied by the DSH bridge.`);
    const prior = readOutcomes(state).find((r) => r.attempt === attempt);
    if (prior) throw new Problem(`Attempt ${attempt} already has a recorded verdict: ${prior.result} (${prior.id}). One captured attempt carries one verdict; a correction needs a new captured attempt.`);
    const seats = Array.isArray(captured.seats) && captured.seats.length ? captured.seats : [captured];
    const providers = [...new Set(seats.map((s) => s.provider).filter((p) => typeof p === 'string' && p))];
    const seatsUsed = [...new Set(seats.map((s) => s.model).filter((m) => typeof m === 'string' && m))];
    if (seatsUsed.length !== 1 || (model && !seatsUsed.includes(model)) || (provider && providers.length && !providers.includes(provider))) {
      throw new Problem(`Attempt ${attempt} cannot be attributed to one provider/seat (found ${providers.join(', ') || 'provider unknown'} / ${seatsUsed.join(', ') || 'seat unknown'}).`);
    }
    model ||= seatsUsed[0];
    provider ||= providers.length === 1 ? providers[0] : captured.provider ?? null;
    usage = {
      calls: nonNegative(captured.calls, 'captured calls', true), inputTokens: nonNegative(captured.inputTokens ?? 0, 'inputTokens', true),
      cacheReadTokens: nonNegative(captured.cacheReadTokens ?? 0, 'cacheReadTokens', true), cacheWriteTokens: nonNegative(captured.cacheWriteTokens ?? 0, 'cacheWriteTokens', true),
      outputTokens: nonNegative(captured.outputTokens ?? 0, 'outputTokens', true), reasoningTokens: nonNegative(captured.reasoningTokens ?? 0, 'reasoningTokens', true),
      totalTokens: nonNegative(captured.totalTokens, 'totalTokens', true), durationMs: nonNegative(captured.durationMs ?? 0, 'durationMs', true), errors: nonNegative(captured.errors ?? 0, 'errors', true),
    };
    source = 'dsh-attempt';
    if (captured.tools && typeof captured.tools === 'object') {
      const byAction = {};
      if (captured.tools.byAction && typeof captured.tools.byAction === 'object') {
        for (const [name, value] of Object.entries(captured.tools.byAction)) {
          if (!/^[a-z]+$/.test(name) || !value || typeof value !== 'object') continue;
          byAction[name] = { calls: nonNegative(value.calls ?? 0, 'tool calls', true), failed: nonNegative(value.failed ?? 0, 'failed tool calls', true), outputChars: nonNegative(value.outputChars ?? 0, 'tool output chars', true) };
        }
      }
      toolUse = { calls: nonNegative(captured.tools.calls ?? 0, 'tool calls', true), failed: nonNegative(captured.tools.failed ?? 0, 'failed tool calls', true), outputChars: nonNegative(captured.tools.outputChars ?? 0, 'tool output chars', true), byAction };
    }
  } else if (session) {
    const dsh = aggregateDshUsage(session, state);
    if (!dsh) throw new Problem(`No DSH usage records exist for session ${session}. Record the answered calls through the DeepSeek Harness bridge first, or give --tokens explicitly.`);
    if (dsh.models.length > 1 || (model && !dsh.models.includes(model)) || (provider && dsh.providers.length && !dsh.providers.includes(provider))) {
      throw new Problem(`Session ${session} cannot be attributed to one provider/seat (found ${dsh.providers.join(', ') || 'provider unknown'} / ${dsh.models.join(', ') || 'seat unknown'}). Record this attempt with explicit usage instead.`);
    }
    model ||= dsh.model;
    provider ||= dsh.provider;
    usage = {
      calls: dsh.calls, inputTokens: dsh.inputTokens, cacheReadTokens: dsh.cacheReadTokens, cacheWriteTokens: dsh.cacheWriteTokens,
      outputTokens: dsh.outputTokens, reasoningTokens: dsh.reasoningTokens, totalTokens: dsh.totalTokens, durationMs: dsh.durationMs, errors: dsh.errors,
    };
    source = 'dsh-bridge';
  } else if (suppliedBuckets) {
    const counts = { inputTokens: buckets.inputTokens ?? 0, cacheReadTokens: buckets.cacheReadTokens ?? 0, cacheWriteTokens: buckets.cacheWriteTokens ?? 0, outputTokens: buckets.outputTokens ?? 0, reasoningTokens: reasoning ?? 0 };
    const computed = counts.inputTokens + counts.cacheReadTokens + counts.cacheWriteTokens + counts.outputTokens;
    if (explicitTokens !== null && explicitTokens !== computed) throw new Problem(`tokens (${explicitTokens}) must equal the four disjoint buckets (${computed}); reasoning is already included in output.`);
    const calls = input.calls === undefined ? undefined : nonNegative(input.calls, 'calls', true);
    usage = { ...(calls === undefined ? {} : { calls }), ...counts, totalTokens: computed };
    source = 'caller-buckets';
  } else if (explicitTokens !== null) {
    usage = { totalTokens: explicitTokens };
    source = 'caller';
  }
  if (!model) throw new Problem('The answering seat is required when no unambiguous DSH session supplies it.');
  const score = input.score === undefined ? null : nonNegative(input.score, 'score');
  if (score !== null && score > 100) throw new Problem('score must be between 0 and 100.');
  let usd = input.usd === undefined ? null : nonNegative(input.usd, 'usd');
  if (input.usd === undefined && attempt) usd = priceAttempt(readAttempts(state).find((r) => r.id === attempt), priceList);
  else if (session && input.usd === undefined) usd = priceDshSession(session, state, priceList);
  else if (suppliedBuckets && input.usd === undefined) {
    const priced = costOf(model, { input: usage.inputTokens, read: usage.cacheReadTokens, write: usage.cacheWriteTokens, output: usage.outputTokens }, priceList);
    if (priced !== null && Number.isFinite(priced)) usd = priced;
  }
  const row = {
    version: 1, id: `E-${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at, task, class: taskClass, workflow, effort, tier, provider, model,
    result, ...(input.verdict === undefined ? {} : { verdict }), score, by: text(input.by, 'by', 120, false), note: text(input.note, 'note', 1000, false),
    session: session ?? observedSession, attempt, usage, usd, source: input.telemetrySource === 'dsh-session-log' ? 'dsh-session-log' : source,
    ...(attributionKey ? { attributionKey } : {}), ...(evidence && evidence.length ? { evidence } : {}), tools: toolUse,
  };
  appendLine(outcomesFile(state), row);
  return row;
}

const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

/** Pure outcome-per-cost aggregation over rows already in the ledger. */
export function summarize(rows) {
  const groups = new Map(), tasks = new Map();
  for (const row of rows.filter((r) => r && typeof r === 'object')) {
    const key = `${row.tier}\u0000${row.provider || ''}\u0000${row.model || ''}\u0000${row.effort || ''}`;
    const g = groups.get(key) || { tier: row.tier, provider: row.provider || null, model: row.model || null, effort: row.effort || null, attempts: 0, accepted: 0, tokens: 0, tokenRows: 0, usd: 0, costRows: 0, scores: [], durationMs: 0, toolCalls: 0, toolFailed: 0, toolChars: 0 };
    g.attempts += 1;
    if (row.result === 'accepted') { g.accepted += 1; if (typeof row.score === 'number' && Number.isFinite(row.score)) g.scores.push(row.score); }
    const tokens = row.usage && Number.isFinite(row.usage.totalTokens) && row.usage.totalTokens >= 0 ? row.usage.totalTokens : null;
    if (tokens !== null) { g.tokens += tokens; g.tokenRows += 1; }
    if (typeof row.usd === 'number' && Number.isFinite(row.usd) && row.usd >= 0) { g.usd += row.usd; g.costRows += 1; }
    if (row.usage && Number.isFinite(row.usage.durationMs)) g.durationMs += row.usage.durationMs;
    if (row.tools && typeof row.tools === 'object') { g.toolCalls += Number(row.tools.calls) || 0; g.toolFailed += Number(row.tools.failed) || 0; g.toolChars += Number(row.tools.outputChars) || 0; }
    groups.set(key, g);
    const t = tasks.get(row.task) || { attempts: 0, accepted: false, tiers: new Set(), models: new Set() };
    t.attempts += 1; t.accepted ||= row.result === 'accepted'; t.tiers.add(row.tier); if (row.model) t.models.add(row.model);
    tasks.set(row.task, t);
  }
  const list = [...groups.values()].map((g) => ({
    ...g,
    passRate: g.attempts ? g.accepted / g.attempts : null,
    tokensComplete: g.tokenRows === g.attempts,
    tokensPerAccepted: g.tokenRows === g.attempts && g.accepted ? g.tokens / g.accepted : null,
    costComplete: g.costRows === g.attempts,
    costPerAccepted: g.costRows === g.attempts && g.accepted ? g.usd / g.accepted : null,
    meanAcceptedScore: mean(g.scores), scoredAccepted: g.scores.length,
  })).sort((a, b) => (a.tier - b.tier) || (b.tokens - a.tokens) || String(a.model).localeCompare(String(b.model)));
  const accepted = rows.filter((r) => r.result === 'accepted');
  const taskList = [...tasks.values()];
  const acceptedTasks = taskList.filter((t) => t.accepted);
  const acceptedScores = accepted.filter((r) => typeof r.score === 'number' && Number.isFinite(r.score)).map((r) => r.score);
  return {
    totals: {
      attempts: rows.length, accepted: accepted.length, tasks: taskList.length, acceptedTasks: acceptedTasks.length,
      firstPassAcceptedTasks: acceptedTasks.filter((t) => t.attempts === 1).length,
      multiAttemptTasks: taskList.filter((t) => t.attempts > 1).length,
      acceptedFirstTry: accepted.filter((r) => tasks.get(r.task).attempts === 1).length,
      tokens: list.reduce((s, g) => s + g.tokens, 0), tokenRows: list.reduce((s, g) => s + g.tokenRows, 0),
      usd: list.reduce((s, g) => s + g.usd, 0), costRows: list.reduce((s, g) => s + g.costRows, 0),
      meanAcceptedScore: mean(acceptedScores), scoredAccepted: acceptedScores.length,
      toolCalls: list.reduce((s, g) => s + g.toolCalls, 0), toolFailed: list.reduce((s, g) => s + g.toolFailed, 0), toolChars: list.reduce((s, g) => s + g.toolChars, 0),
    },
    groups: list, tasks: taskList,
  };
}

const pct = (a, b) => b ? `${Math.round((a / b) * 1000) / 10}%` : 'unknown';
const dollars = (n) => n === 0 ? '$0' : `$${n < 0.01 ? n.toFixed(4) : n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
const cheaperByMoreThanNoise = (candidate, baseline) => candidate < baseline - Math.max(1e-12, Math.abs(baseline) * 1e-12);

export function reportText(summary) {
  const { totals: t, groups } = summary;
  if (!t.attempts) return 'No outcomes recorded. After a reviewer or the human accepts or rejects an attempt: h economy record "<task-id>" --tier <1|2|3> --model "<name>" --result accepted|rejected [--attempt <captured-id> | --session <dsh-session-id> | --tokens <n>] [--provider "<name>"] [--score <0-100>] [--usd <amount>] [--by "<who>"] [--note "<why>"]';
  const out = [];
  out.push(`Economy: ${plural(t.tasks, 'task')}, ${t.acceptedTasks} accepted; ${plural(t.attempts, 'decided attempt')}, ${t.accepted} accepted (${pct(t.accepted, t.attempts)}). ${t.firstPassAcceptedTasks} task${t.firstPassAcceptedTasks === 1 ? '' : 's'} accepted on the first attempt; ${t.multiAttemptTasks} had more than one decided attempt.`);
  out.push(`Tokens are known for ${t.tokenRows}/${t.attempts} attempts: ${short(t.tokens)} recorded${t.tokenRows === t.attempts && t.acceptedTasks ? `, ${short(t.tokens / t.acceptedTasks)} tokens per accepted task` : ''}. Money is recorded for ${t.costRows}/${t.attempts} attempts: ${t.costRows ? dollars(t.usd) : 'unknown'}${t.costRows === t.attempts && t.acceptedTasks ? `, ${dollars(t.usd / t.acceptedTasks)} per accepted task` : ''}.`);
  if (t.scoredAccepted) out.push(`Accepted quality: mean reviewer score ${(t.meanAcceptedScore).toFixed(1)}/100 from ${t.scoredAccepted} scored accepted attempt${t.scoredAccepted === 1 ? '' : 's'}.`);
  if (t.toolCalls) out.push(`Harness lookups in decided attempts: ${plural(t.toolCalls, 'call')}, ${plural(t.toolFailed, 'failure')}, ${t.toolChars.toLocaleString('en-US')} returned characters.`);
  for (const g of groups) {
    const label = `Tier ${g.tier} ${g.provider ? `${g.provider}/` : ''}${g.model || 'seat unknown'}${g.effort ? ` [effort ${g.effort}]` : ''}`;
    const bits = [`${plural(g.attempts, 'attempt')}`, `${g.accepted} accepted (${pct(g.accepted, g.attempts)})`];
    bits.push(`tokens ${g.tokenRows === g.attempts ? short(g.tokens) : `known for ${g.tokenRows}/${g.attempts}, ${short(g.tokens)} recorded`}`);
    if (g.tokensPerAccepted !== null) bits.push(`${short(g.tokensPerAccepted)}/accepted`);
    if (g.costComplete) bits.push(`${dollars(g.usd)}${g.costPerAccepted !== null ? `, ${dollars(g.costPerAccepted)}/accepted` : ''}`);
    else bits.push(`money known for ${g.costRows}/${g.attempts}`);
    if (g.scoredAccepted) bits.push(`accepted score mean ${g.meanAcceptedScore.toFixed(1)}/100 (${g.scoredAccepted})`);
    out.push(`  ${label}: ${bits.join('; ')}.`);
  }
  return out.join('\n');
}

const routeLabel = (g) => `Tier ${g.tier} ${g.provider ? `${g.provider}/` : ''}${g.model || 'seat unknown'}${g.effort ? ` [effort ${g.effort}]` : ''}`;

/**
 * Conservative evidence gates for replacing part of Tier 1's direct work with a
 * cheaper tier. A candidate must clear sample, quality, score and complete-cost
 * gates independently for its task class. This ranks observations; it is not
 * statistical proof of equivalence and never changes a live route by itself.
 */
export function evaluateRoutes(rows, { minAttempts = 5 } = {}) {
  if (!Number.isInteger(minAttempts) || minAttempts < 1) throw new Problem('minAttempts must be a positive whole number.');
  const byClass = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const key = typeof row.class === 'string' && row.class ? row.class : 'unclassified';
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key).push(row);
  }
  const classes = [];
  for (const [name, list] of [...byClass].sort(([a], [b]) => a.localeCompare(b))) {
    const routes = summarize(list).groups;
    const baselines = routes.filter((g) => g.tier === 1 && g.attempts >= minAttempts && g.accepted > 0 && g.scoredAccepted > 0);
    const baseline = baselines.slice().sort((a, b) => (b.meanAcceptedScore - a.meanAcceptedScore) || (b.passRate - a.passRate) || (b.attempts - a.attempts))[0] ?? null;
    const annotated = routes.map((g) => {
      const reasons = [];
      if (g.tier === 1) return { ...g, reasons: [], eligible: false };
      if (!baseline) reasons.push('no Tier 1 baseline with enough scored accepted attempts');
      if (g.attempts < minAttempts) reasons.push(`${g.attempts}/${minAttempts} decided attempts`);
      if (g.accepted === 0) reasons.push('no accepted attempt');
      if (!g.costComplete) reasons.push('money incomplete');
      if (!g.scoredAccepted) reasons.push('no accepted quality score');
      if (baseline) {
        if (!baseline.costComplete || baseline.costPerAccepted === null) reasons.push('baseline money incomplete');
        if (g.passRate < baseline.passRate) reasons.push(`acceptance ${pct(g.accepted, g.attempts)} below baseline ${pct(baseline.accepted, baseline.attempts)}`);
        if (g.scoredAccepted && baseline.scoredAccepted && g.meanAcceptedScore < baseline.meanAcceptedScore) reasons.push(`accepted score ${g.meanAcceptedScore.toFixed(1)} below baseline ${baseline.meanAcceptedScore.toFixed(1)}`);
        if (g.costPerAccepted !== null && baseline.costPerAccepted !== null && !cheaperByMoreThanNoise(g.costPerAccepted, baseline.costPerAccepted)) reasons.push(`not cheaper per accepted task than baseline (${dollars(g.costPerAccepted)} vs ${dollars(baseline.costPerAccepted)})`);
      }
      return { ...g, reasons, eligible: reasons.length === 0 };
    });
    const eligible = annotated.filter((g) => g.eligible).sort((a, b) => (a.costPerAccepted - b.costPerAccepted) || (b.attempts - a.attempts));
    let status = 'candidate-observed';
    if (!baseline) status = 'no-verified-baseline';
    else if (!annotated.some((g) => g.tier > 1)) status = 'no-cheaper-tier-observed';
    else if (!eligible.length) status = 'no-cheaper-route-verified';
    classes.push({ class: name, status, baseline, cheapest: eligible[0] ?? null, eligible, routes: annotated });
  }
  return { minAttempts, classes };
}

export function routeReportText(result) {
  const { minAttempts, classes } = result;
  if (!classes.length) return 'No outcomes recorded for route comparison.';
  const out = [`Route evidence (at least ${plural(minAttempts, 'decided attempt')} per route; complete money; accepted quality score). Tier 1 baseline is the observed highest accepted-score route, then pass rate. These gates compare a route used alone; a lossy draft can instead enter a workflow evaluated on final delivered quality and total cascade cost. This is measured evidence, not an automatic route change or proof of equivalence beyond these samples.`];
  for (const item of classes) {
    const b = item.baseline;
    if (!b) {
      out.push(`  ${item.class}: no Tier 1 baseline clears the sample and score gates (${item.routes.filter((g) => g.tier === 1).map(routeLabel).join(', ') || 'none recorded'}). No cheaper route is eligible.`);
      continue;
    }
    const candidates = item.routes.filter((g) => g.tier > 1);
    if (!item.cheapest) {
      const why = candidates.length ? ` No cheaper route clears every gate: ${candidates.map((g) => `${routeLabel(g)} (${g.reasons.join('; ')})`).join(' | ')}.` : ' No Tier 2 or Tier 3 route has been recorded for this class.';
      out.push(`  ${item.class}: baseline ${routeLabel(b)} — ${b.accepted}/${b.attempts} accepted (${pct(b.accepted, b.attempts)}), score ${b.meanAcceptedScore.toFixed(1)}/100, ${b.costComplete ? `${dollars(b.costPerAccepted)}/accepted` : 'money incomplete'}.${why}`);
      continue;
    }
    const c = item.cheapest;
    out.push(`  ${item.class}: baseline ${routeLabel(b)} ${b.accepted}/${b.attempts} accepted, score ${b.meanAcceptedScore.toFixed(1)}/100, ${dollars(b.costPerAccepted)}/accepted → cheapest observed candidate ${routeLabel(c)} ${c.accepted}/${c.attempts} accepted, score ${c.meanAcceptedScore.toFixed(1)}/100, ${dollars(c.costPerAccepted)}/accepted.`);
  }
  out.push('Candidates are observations to test under review, not a switch. Missing money or scores never count as success.');
  return out.join('\n');
}

const workflowLabel = (g) => `workflow ${g.workflow}`;

/**
 * Evaluate complete delivery pipelines on the final delivered result and the
 * total cost of getting there. Rows are grouped by task ID across the supplied
 * ledger in append order. A task is finally accepted only when its last decided
 * row is accepted; superseded acceptances are diagnostic, not final quality.
 * Every stage of a task's cascade counts as cost regardless of its class. A task
 * ID carrying more than one workflow label (missing => unlabelled) contaminates
 * every workflow it touches: all of its rows count there, its identity is marked
 * incomplete, and that workflow cannot be eligible or serve as a baseline.
 */
export function evaluateWorkflows(rows, { minTasks = 5, baseline = 'tier1-direct' } = {}) {
  if (!Number.isInteger(minTasks) || minTasks < 1) throw new Problem('minTasks must be a positive whole number.');
  const baselineName = text(baseline, 'baseline', 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]*$/.test(baselineName)) throw new Problem('baseline must start with a letter or digit and use only lowercase letters, digits, dots, hyphens or underscores (at most 64 characters).');
  const workflowName = (row) => typeof row.workflow === 'string' && row.workflow ? row.workflow : 'unlabelled';
  const className = (row) => typeof row.class === 'string' && row.class ? row.class : 'unclassified';
  const taskRows = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (!taskRows.has(row.task)) taskRows.set(row.task, []);
    taskRows.get(row.task).push(row);
  }
  const byClass = new Map();
  for (const list of taskRows.values()) {
    const terminal = list[list.length - 1];
    const labels = new Set(list.map(workflowName));
    const ambiguous = labels.size > 1;
    const accepted = terminal.result === 'accepted';
    const acceptedAttempts = list.filter((r) => r.result === 'accepted').length;
    const rejectedAttempts = list.length - acceptedAttempts;
    let costComplete = true, tokenComplete = true, totalUsd = 0, totalTokens = 0;
    for (const r of list) {
      if (typeof r.usd === 'number' && Number.isFinite(r.usd) && r.usd >= 0) totalUsd += r.usd;
      else costComplete = false;
      const tokens = r.usage && typeof r.usage === 'object' && Number.isFinite(r.usage.totalTokens) && r.usage.totalTokens >= 0 ? r.usage.totalTokens : null;
      if (tokens !== null) totalTokens += tokens;
      else tokenComplete = false;
    }
    const finalScore = accepted && typeof terminal.score === 'number' && Number.isFinite(terminal.score) ? terminal.score : null;
    const groupName = className(terminal);
    if (!byClass.has(groupName)) byClass.set(groupName, new Map());
    const byWorkflow = byClass.get(groupName);
    for (const label of labels) {
      let g = byWorkflow.get(label);
      if (!g) {
        g = {
          workflow: label, tasks: 0, attempts: 0, acceptedAttempts: 0, rejectedAttempts: 0, acceptedTasks: 0, restoredTasks: 0,
          costComplete: true, tokenComplete: true, totalUsd: 0, totalTokens: 0,
          identityComplete: true, ambiguousTasks: 0, finalScores: [], unscoredAcceptedTasks: 0,
        };
        byWorkflow.set(label, g);
      }
      g.tasks += 1;
      g.attempts += list.length;
      g.acceptedAttempts += acceptedAttempts;
      g.rejectedAttempts += rejectedAttempts;
      if (accepted) {
        g.acceptedTasks += 1;
        if (rejectedAttempts) g.restoredTasks += 1;
        if (finalScore !== null) g.finalScores.push(finalScore);
        else g.unscoredAcceptedTasks += 1;
      }
      g.costComplete &&= costComplete;
      g.tokenComplete &&= tokenComplete;
      g.totalUsd += totalUsd;
      g.totalTokens += totalTokens;
      if (ambiguous) { g.identityComplete = false; g.ambiguousTasks += 1; }
    }
  }
  const classes = [];
  for (const [name, byWorkflow] of [...byClass].sort(([a], [b]) => a.localeCompare(b))) {
    const workflows = [...byWorkflow.values()].map((g) => ({
      workflow: g.workflow, tasks: g.tasks, attempts: g.attempts, rejectedAttempts: g.rejectedAttempts, acceptedAttempts: g.acceptedAttempts, acceptedTasks: g.acceptedTasks, restoredTasks: g.restoredTasks,
      finalAcceptanceRate: g.tasks ? g.acceptedTasks / g.tasks : null,
      stageAcceptanceRate: g.attempts ? (g.attempts - g.rejectedAttempts) / g.attempts : null,
      totalUsd: g.costComplete ? g.totalUsd : null, costComplete: g.costComplete, costPerAcceptedTask: g.costComplete && g.acceptedTasks ? g.totalUsd / g.acceptedTasks : null,
      totalTokens: g.tokenComplete ? g.totalTokens : null, tokenComplete: g.tokenComplete, tokensPerAcceptedTask: g.tokenComplete && g.acceptedTasks ? g.totalTokens / g.acceptedTasks : null,
      attemptsPerAcceptedTask: g.acceptedTasks ? g.attempts / g.acceptedTasks : null,
      scoredFinals: g.finalScores.length, unscoredAcceptedTasks: g.unscoredAcceptedTasks,
      finalQualityComplete: g.acceptedTasks > 0 && g.unscoredAcceptedTasks === 0,
      meanFinalScore: mean(g.finalScores), minFinalScore: g.finalScores.length ? Math.min(...g.finalScores) : null,
      identityComplete: g.identityComplete, ambiguousTasks: g.ambiguousTasks,
    })).sort((a, b) => a.workflow.localeCompare(b.workflow));
    const baselineRow = workflows.find((g) => g.workflow === baselineName) ?? null;
    const baselineReady = Boolean(baselineRow && baselineRow.tasks >= minTasks && baselineRow.acceptedTasks > 0 && baselineRow.finalQualityComplete && baselineRow.costComplete && baselineRow.costPerAcceptedTask !== null && baselineRow.identityComplete);
    const baselineResult = baselineReady ? baselineRow : null;
    const annotated = workflows.map((g) => {
      const reasons = [];
      if (g.workflow === baselineName) return { ...g, reasons: [], eligible: false };
      if (!baselineResult) reasons.push(`no ${baselineName} baseline with enough final outcomes, final quality scores, complete money and unambiguous cascade identity`);
      if (g.tasks < minTasks) reasons.push(`${g.tasks}/${minTasks} decided tasks`);
      if (g.acceptedTasks === 0) reasons.push('no finally accepted task');
      if (!g.costComplete) reasons.push('total cascade money incomplete');
      if (g.acceptedTasks > 0 && !g.finalQualityComplete) reasons.push('an accepted final result has no quality score');
      if (!g.identityComplete) reasons.push(`cascade identity ambiguous for ${plural(g.ambiguousTasks, 'task')}`);
      if (baselineResult) {
        if (g.finalAcceptanceRate < baselineResult.finalAcceptanceRate) reasons.push(`final acceptance ${pct(g.acceptedTasks, g.tasks)} below baseline ${pct(baselineResult.acceptedTasks, baselineResult.tasks)}`);
        if (g.finalQualityComplete) {
          if (g.meanFinalScore < baselineResult.meanFinalScore) reasons.push(`mean final quality ${g.meanFinalScore.toFixed(1)} below baseline ${baselineResult.meanFinalScore.toFixed(1)}`);
          if (g.minFinalScore < baselineResult.minFinalScore) reasons.push(`worst final quality ${g.minFinalScore.toFixed(1)} below baseline ${baselineResult.minFinalScore.toFixed(1)}`);
        }
        if (g.costPerAcceptedTask !== null && !cheaperByMoreThanNoise(g.costPerAcceptedTask, baselineResult.costPerAcceptedTask)) reasons.push(`not cheaper per finally accepted task than baseline (${dollars(g.costPerAcceptedTask)} vs ${dollars(baselineResult.costPerAcceptedTask)})`);
      }
      return { ...g, reasons, eligible: reasons.length === 0 };
    });
    const eligible = annotated.filter((g) => g.eligible).sort((a, b) => (a.costPerAcceptedTask - b.costPerAcceptedTask) || (b.tasks - a.tasks));
    let status = 'candidate-observed';
    if (!baselineResult) status = 'no-verified-baseline';
    else if (!annotated.some((g) => g.workflow !== baselineName)) status = 'no-alternative-workflow-observed';
    else if (!eligible.length) status = 'no-cheaper-workflow-verified';
    classes.push({ class: name, status, baseline: baselineResult, cheapest: eligible[0] ?? null, eligible, workflows: annotated });
  }
  return { minTasks, baseline: baselineName, classes };
}

export function workflowReportText(result) {
  const { minTasks, classes } = result;
  if (!classes.length) return 'No workflow outcomes recorded for end-to-end comparison.';
  const out = [`Workflow evidence (at least ${plural(minTasks, 'decided task')} per workflow; complete total money across every decided attempt; scored finally accepted results). Rejected intermediate drafts count as cost, not as final quality. A task is finally accepted only when its last decided row is accepted; each task's whole cascade is costed across all of its rows, including stages with another class. A task ID carrying different workflow labels contaminates every workflow it touches and cannot be eligible or a baseline. A candidate needs final acceptance, mean final quality and worst final quality at least matching the baseline, with strictly lower cost per finally accepted task. This is sample evidence, not statistical proof or an automatic route change.`];
  for (const item of classes) {
    const b = item.baseline;
    if (!b) {
      out.push(`  ${item.class}: no ${result.baseline} baseline clears sample, final-quality, complete-cost and cascade-identity gates. No alternative workflow is eligible.`);
      continue;
    }
    const baselineText = `${workflowLabel(b)} — ${b.acceptedTasks}/${b.tasks} finally accepted (${pct(b.acceptedTasks, b.tasks)}), final score mean ${b.meanFinalScore.toFixed(1)}/100, worst ${b.minFinalScore.toFixed(1)}, ${dollars(b.costPerAcceptedTask)} per finally accepted task across ${b.attempts} decided attempts`;
    const alternatives = item.workflows.filter((g) => g.workflow !== result.baseline);
    if (!item.cheapest) {
      const why = alternatives.length ? ` No alternative clears every final-result gate: ${alternatives.map((g) => `${workflowLabel(g)} (${g.reasons.join('; ')})`).join(' | ')}.` : ' No alternative workflow has been recorded for this class.';
      out.push(`  ${item.class}: baseline ${baselineText}.${why}`);
      continue;
    }
    const c = item.cheapest;
    out.push(`  ${item.class}: baseline ${baselineText} → ${workflowLabel(c)} — ${c.acceptedTasks}/${c.tasks} finally accepted, final score mean ${c.meanFinalScore.toFixed(1)}/100, worst ${c.minFinalScore.toFixed(1)}, ${dollars(c.costPerAcceptedTask)} per finally accepted task across ${c.attempts} decided attempts (${c.restoredTasks} restored after rejection; saves ${pct(b.costPerAcceptedTask - c.costPerAcceptedTask, b.costPerAcceptedTask)} per finally accepted task).`);
  }
  out.push('Stage acceptance and draft scores are diagnostics, not final quality. Missing cascade money, ambiguous cascade identity or final scores never count as success.');
  return out.join('\n');
}

export async function economyCommand(args) {
  const action = args._[0] || 'report';
  if (action === 'record') {
    const pick = (key) => args[key];
    const row = await recordOutcome({
      task: args._[1], result: pick('result'), tier: pick('tier'), model: pick('model'), provider: pick('provider'), class: pick('class'), workflow: pick('workflow'), effort: pick('effort'),
      attempt: pick('attempt'), session: pick('session'), tokens: pick('tokens'),
      inputTokens: pick('input-tokens'), cacheReadTokens: pick('cache-read-tokens'), cacheWriteTokens: pick('cache-write-tokens'),
      outputTokens: pick('output-tokens'), reasoningTokens: pick('reasoning-tokens'),
      usd: pick('usd'), score: pick('score'), by: pick('by'), note: pick('note'),
    }, { priceList: prices() });
    return `Recorded ${row.id}: task ${row.task}, tier ${row.tier}, ${row.provider ? `${row.provider}/` : ''}${row.model}, ${row.result}${row.score === null ? '' : `, score ${row.score}/100`}${row.workflow ? `, ${workflowLabel(row)}` : ''}${row.usage ? `, ${short(row.usage.totalTokens)} tokens${row.usage.calls ? ` over ${plural(row.usage.calls, 'recorded call')}` : ''}` : ', no token record'}${row.usd === null ? '' : `, ${dollars(row.usd)}`}.`;
  }
  if (action === 'attempts') {
    const limit = args.limit === undefined ? 20 : nonNegative(args.limit, 'limit', true);
    const all = readAttempts().filter((r) => !args.session || r.sessionId === String(args.session));
    const shown = all.slice(-limit);
    if (!shown.length) return 'No captured attempts. The DeepSeek Harness bridge appends one when an attached turn closes after at least one observed call.';
    const decided = new Map(readOutcomes().filter((r) => r.attempt).map((r) => [r.attempt, r]));
    return shown.map((r) => {
      const outcome = decided.get(r.id);
      const priced = priceAttempt(r, prices());
      return `${r.id} ${new Date(r.at).toISOString()} turn ${r.turn ?? '?'} · ${r.provider ?? 'mixed route'}${r.model ? `/${r.model}` : ''} · ${plural(r.calls ?? 0, 'recorded call')}, ${short(r.totalTokens ?? 0)} tokens${priced === null ? '' : `, ${dollars(priced)}`}${r.tools?.calls ? `, ${plural(r.tools.calls, 'Harness lookup')} (${r.tools.outputChars.toLocaleString('en-US')} characters returned)` : ''} · ${outcome ? `${outcome.result} (${outcome.id})` : 'awaiting verdict'}`;
    }).join('\n');
  }
  if (action === 'routes') {
    const minAttempts = args['min-attempts'] === undefined ? 5 : nonNegative(args['min-attempts'], 'min-attempts', true);
    if (minAttempts < 1) throw new Problem('--min-attempts must be at least 1.');
    const days = args.days === undefined ? null : nonNegative(args.days, 'days');
    const since = days === null ? 0 : Date.now() - days * 864e5;
    let rows = readOutcomes().filter((r) => r.at >= since);
    if (args.class) rows = rows.filter((r) => (r.class || 'unclassified') === String(args.class).toLowerCase());
    return routeReportText(evaluateRoutes(rows, { minAttempts }));
  }
  if (action === 'workflows') {
    const minTasks = args['min-tasks'] === undefined ? 5 : nonNegative(args['min-tasks'], 'min-tasks', true);
    if (minTasks < 1) throw new Problem('--min-tasks must be at least 1.');
    const days = args.days === undefined ? null : nonNegative(args.days, 'days');
    const since = days === null ? 0 : Date.now() - days * 864e5;
    const allRows = readOutcomes();
    let rows = allRows;
    if (days !== null) {
      // A window selects whole cascades: if any row of a task is recent, every row of that task is supplied to the evaluator.
      const selectedTasks = new Set(allRows.filter((r) => r.at >= since).map((r) => r.task));
      rows = allRows.filter((r) => selectedTasks.has(r.task));
    }
    let result = evaluateWorkflows(rows, { minTasks, baseline: args.baseline ?? 'tier1-direct' });
    if (args.class) {
      const wanted = String(args.class).toLowerCase();
      result = { ...result, classes: result.classes.filter((c) => c.class === wanted) };
    }
    return workflowReportText(result);
  }
  if (!['report', 'list', 'export'].includes(action)) throw new Problem('economy [report] | economy export [--task <id>] [--class <kind>] [--days <n>] | economy routes [--class <kind>] [--min-attempts <n>] [--days <n>] | economy workflows [--class <kind>] [--baseline <workflow-id>] [--min-tasks <n>] [--days <n>] | economy record "<task-id>" --tier <1|2|3> --model "<name>" --result accepted|rejected [--attempt <captured-id> | --session <dsh-session-id> | --input-tokens <n> --cache-read-tokens <n> --cache-write-tokens <n> --output-tokens <n> [--reasoning-tokens <n>] | --tokens <n>] [--provider "<name>"] [--class <kind>] [--workflow <id>] [--effort low|medium|high|xhigh|max] [--score <0-100>] [--usd <amount>] [--by "<who>"] [--note "<why>"] | economy attempts [--session <id>] [--limit <n>]');
  const days = args.days === undefined ? null : nonNegative(args.days, 'days');
  const since = days === null ? 0 : Date.now() - days * 864e5;
  let rows = readOutcomes().filter((r) => r.at >= since);
  if (args.task) rows = rows.filter((r) => r.task === String(args.task));
  if (args.class) rows = rows.filter((r) => (r.class || 'unclassified') === String(args.class).toLowerCase());
  const summary = summarize(rows);
  if (action === 'export') return JSON.stringify({
    version: 1, generatedAt: Date.now(),
    filter: { days: days === null ? null : days, task: args.task ? String(args.task) : null, class: args.class ? String(args.class).toLowerCase() : null },
    totals: summary.totals, groups: summary.groups, outcomes: rows,
  });
  if (action === 'list') return rows.length ? rows.map((r) => `${r.id} ${new Date(r.at).toISOString().slice(0, 10)} ${r.task} · T${r.tier} ${r.provider ? `${r.provider}/` : ''}${r.model} · ${r.result}${r.score === null || r.score === undefined ? '' : ` ${r.score}/100`}${r.workflow ? ` · workflow ${r.workflow}` : ''}${r.usage ? ` · ${short(r.usage.totalTokens)} tokens` : ''}${typeof r.usd === 'number' ? ` · ${dollars(r.usd)}` : ''}`).join('\n') : 'No outcomes recorded.';
  return reportText(summary);
}
