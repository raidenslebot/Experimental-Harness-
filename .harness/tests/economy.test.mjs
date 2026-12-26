import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { aggregateDshUsage, attemptsLedger, evaluateRoutes, evaluateWorkflows, outcomesFile, priceAttempt, priceDshSession, readAttempts, readOutcomes, recordOutcome, reportText, routeReportText, summarize, workflowReportText } from '../lead/economy.mjs';
import { project } from './helper.mjs';

function state(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-economy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const dshRecord = (sessionId, u, extra = {}) => ({
  version: 1, at: 1798303023370, durationMs: 2886, sessionId, provider: 'deepseek-account', model: 'deepseek-flash',
  purpose: null, finish: 'stop', error: false, usage: u, ...extra,
});

test('with no outcomes the ledger says so and invents no totals', async (t) => {
  const dir = state(t);
  const summary = summarize(readOutcomes(dir));
  assert.equal(summary.totals.attempts, 0);
  assert.equal(summary.totals.usd, 0);
  assert.match(reportText(summary), /^No outcomes recorded\./);
});

test('accepted quality is joined to attempts, first-pass rate, tokens, money and cost per accepted task', async (t) => {
  const dir = state(t);
  await recordOutcome({ task: 'fix-one', tier: 3, provider: 'deepseek', model: 'cheap-worker', result: 'accepted', score: '90', tokens: '1000', usd: '0.01', by: 'reviewer' }, { state: dir, at: 100 });
  await recordOutcome({ task: 'fix-two', tier: 3, provider: 'deepseek', model: 'cheap-worker', result: 'rejected', tokens: 800, usd: 0.008, note: 'missed a reference' }, { state: dir, at: 200 });
  await recordOutcome({ task: 'fix-two', tier: 3, provider: 'deepseek', model: 'cheap-worker', result: 'accepted', tokens: 600, usd: 0.006 }, { state: dir, at: 300 });
  await recordOutcome({ task: 'fix-three', tier: 1, provider: 'anthropic', model: 'strong-lead', result: 'accepted', score: 92, tokens: 5000, usd: 0.1 }, { state: dir, at: 400 });
  const rows = readOutcomes(dir);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((r) => r.id)).size, 4);
  const summary = summarize(rows);
  assert.equal(summary.totals.attempts, 4);
  assert.equal(summary.totals.accepted, 3);
  assert.equal(summary.totals.tasks, 3);
  assert.equal(summary.totals.acceptedTasks, 3);
  assert.equal(summary.totals.firstPassAcceptedTasks, 2);
  assert.equal(summary.totals.multiAttemptTasks, 1);
  assert.equal(summary.totals.tokens, 7400);
  assert.equal(summary.totals.tokenRows, 4);
  assert.ok(Math.abs(summary.totals.usd - 0.124) < 1e-12);
  assert.equal(summary.totals.scoredAccepted, 2);
  assert.equal(summary.totals.meanAcceptedScore, 91);
  const worker = summary.groups.find((g) => g.model === 'cheap-worker');
  assert.equal(worker.attempts, 3);
  assert.equal(worker.accepted, 2);
  assert.equal(worker.tokenRows, 3);
  assert.equal(worker.tokens, 2400);
  assert.equal(worker.tokensPerAccepted, 1200);
  assert.equal(worker.costComplete, true);
  assert.ok(Math.abs(worker.costPerAccepted - 0.012) < 1e-12);
  assert.equal(worker.meanAcceptedScore, 90);
  assert.equal(worker.scoredAccepted, 1);
  const lead = summary.groups.find((g) => g.tier === 1);
  assert.equal(lead.tokensPerAccepted, 5000);
  assert.ok(Math.abs(lead.costPerAccepted - 0.1) < 1e-12);
  const report = reportText(summary);
  assert.match(report, /Economy: 3 tasks, 3 accepted; 4 decided attempts, 3 accepted \(75%\)\. 2 tasks accepted on the first attempt; 1 had more than one decided attempt\./);
  assert.match(report, /Tokens are known for 4\/4 attempts: 7\.4k recorded, 2\.5k tokens per accepted task\. Money is recorded for 4\/4 attempts: \$0\.124, \$0\.041 per accepted task\./);
  assert.match(report, /Accepted quality: mean reviewer score 91\.0\/100 from 2 scored accepted attempts\./);
  assert.match(report, /Tier 3 deepseek\/cheap-worker: 3 attempts; 2 accepted \(66\.7%\); tokens 2\.4k; 1\.2k\/accepted; \$0\.024, \$0\.012\/accepted; accepted score mean 90\.0\/100 \(1\)\./);
  assert.match(report, /Tier 1 anthropic\/strong-lead: 1 attempt; 1 accepted \(100%\); tokens 5\.0k; 5\.0k\/accepted/);
});

test('unknown usage or money stays unknown and is never reported as zero', async (t) => {
  const dir = state(t);
  await recordOutcome({ task: 'a', tier: 2, model: 'manager', result: 'accepted' }, { state: dir, at: 1 });
  await recordOutcome({ task: 'b', tier: 2, model: 'manager', result: 'rejected', tokens: 500 }, { state: dir, at: 2 });
  const s = summarize(readOutcomes(dir));
  assert.equal(s.totals.tokenRows, 1);
  assert.equal(s.totals.costRows, 0);
  assert.equal(s.groups[0].tokensPerAccepted, null);
  assert.equal(s.groups[0].costPerAccepted, null);
  const text = reportText(s);
  assert.match(text, /Tokens are known for 1\/2 attempts: 500 recorded\. Money is recorded for 0\/2 attempts: unknown\./);
  assert.match(text, /tokens known for 1\/2, 500 recorded; money known for 0\/2/);
  assert.doesNotMatch(text, /\$0(?:\.00)?\/accepted/);
});

test('a DSH session contributes its real disjoint token buckets, duration, provider and model', async (t) => {
  const dir = state(t);
  fs.mkdirSync(path.join(dir, 'dsh-bridge'), { recursive: true });
  const usage = [
    dshRecord('s-dsh', { inputTokens: 681, outputTokens: 221, totalTokens: 714118, cacheReadTokens: 713216, cacheWriteTokens: 0, reasoningTokens: 0 }),
    dshRecord('s-dsh', { inputTokens: 317, outputTokens: 198, totalTokens: 723331, cacheReadTokens: 722816, cacheWriteTokens: 0, reasoningTokens: 0 }, { durationMs: 2055 }),
    dshRecord('another', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  ];
  fs.writeFileSync(path.join(dir, 'dsh-bridge', 'usage.jsonl'), usage.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const aggregate = aggregateDshUsage('s-dsh', dir);
  assert.equal(aggregate.calls, 2);
  assert.equal(aggregate.inputTokens, 998);
  assert.equal(aggregate.cacheReadTokens, 1436032);
  assert.equal(aggregate.outputTokens, 419);
  assert.equal(aggregate.totalTokens, 1437449);
  assert.equal(aggregate.durationMs, 4941);
  assert.equal(aggregate.provider, 'deepseek-account');
  assert.equal(aggregate.model, 'deepseek-flash');
  const row = await recordOutcome({ task: 'dsh-task', tier: 3, session: 's-dsh', result: 'accepted', score: 88, by: 'reviewer' }, { state: dir, at: 10 });
  assert.equal(row.provider, 'deepseek-account');
  assert.equal(row.model, 'deepseek-flash');
  assert.equal(row.source, 'dsh-bridge');
  assert.equal(row.usage.calls, 2);
  assert.equal(row.usage.inputTokens, 998);
  assert.equal(row.usage.cacheReadTokens, 1436032);
  assert.equal(row.usage.totalTokens, 1437449);
  assert.equal(row.usage.durationMs, 4941);
  const s = summarize(readOutcomes(dir));
  assert.equal(s.groups[0].tokensPerAccepted, 1437449);
  assert.match(reportText(s), /Tier 3 deepseek-account\/deepseek-flash: 1 attempt; 1 accepted \(100%\); tokens 1\.4m; 1\.4m\/accepted/);
});

test('a DSH session with mixed or missing evidence refuses an invented attribution', async (t) => {
  const dir = state(t);
  fs.mkdirSync(path.join(dir, 'dsh-bridge'), { recursive: true });
  const rows = [
    dshRecord('mixed', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
    dshRecord('mixed', { inputTokens: 1, outputTokens: 1, totalTokens: 2 }, { model: 'deepseek-reasoner' }),
  ];
  fs.writeFileSync(path.join(dir, 'dsh-bridge', 'usage.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(aggregateDshUsage('missing', dir), null);
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, session: 'missing', result: 'accepted' }, { state: dir }), /No DSH usage records exist/);
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, session: 'mixed', result: 'accepted' }, { state: dir }), /cannot be attributed to one provider\/seat/);
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, session: 'mixed', model: 'deepseek-flash', result: 'accepted' }, { state: dir }), /cannot be attributed/);
  assert.equal(fs.existsSync(outcomesFile(dir)), false);
});

test('a DSH session is priced from the shared price table only when every recorded call is priced', async (t) => {
  const dir = state(t);
  fs.mkdirSync(path.join(dir, 'dsh-bridge'), { recursive: true });
  const rows = [
    dshRecord('priced', { inputTokens: 1000, outputTokens: 100, totalTokens: 1100 }),
    dshRecord('priced', { inputTokens: 200, outputTokens: 50, totalTokens: 250 }, { durationMs: 10 }),
  ];
  fs.writeFileSync(path.join(dir, 'dsh-bridge', 'usage.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const table = [{ at: 'fixture', model: 'deepseek-flash', in: 1, read: 0.1, write: 0.2, out: 2, source: 'fixture' }];
  assert.equal(priceDshSession('priced', dir, []), null);
  const expected = (1000 * 1 + 100 * 2 + 200 * 1 + 50 * 2) / 1e6;
  assert.ok(Math.abs(priceDshSession('priced', dir, table) - expected) < 1e-15);
  const unpriced = await recordOutcome({ task: 'unpriced', tier: 3, session: 'priced', result: 'accepted' }, { state: dir });
  assert.equal(unpriced.usd, null);
  const priced = await recordOutcome({ task: 'priced', tier: 3, session: 'priced', result: 'accepted' }, { state: dir, priceList: table });
  assert.ok(Math.abs(priced.usd - expected) < 1e-15);
  const explicit = await recordOutcome({ task: 'explicit', tier: 3, session: 'priced', result: 'accepted', usd: 0.5 }, { state: dir, priceList: table });
  assert.equal(explicit.usd, 0.5, 'an explicit amount wins over the table');
  const s = summarize([priced]);
  assert.equal(s.groups[0].costComplete, true);
  assert.ok(Math.abs(s.groups[0].costPerAccepted - expected) < 1e-15);
});

const capturedTurn = (id = 'A-turn-1', extra = {}) => ({
  version: 1, id, at: 1798303200000, sessionId: 's-turn', turn: 7, source: 'dsh-agent-turn',
  provider: 'deepseek-account', model: 'deepseek-flash',
  seats: [{ provider: 'deepseek-account', model: 'deepseek-flash', calls: 2, errors: 0, durationMs: 4941, inputTokens: 998, outputTokens: 419, totalTokens: 1437449, cacheReadTokens: 1436032, cacheWriteTokens: 0, reasoningTokens: 0 }],
  calls: 2, errors: 0, durationMs: 4941, inputTokens: 998, outputTokens: 419, totalTokens: 1437449, cacheReadTokens: 1436032, cacheWriteTokens: 0, reasoningTokens: 0, ...extra,
});

test('a captured DSH turn is one attempt; a verdict references it and is priced from its seats', async (t) => {
  const dir = state(t);
  fs.mkdirSync(path.join(dir, 'economy'), { recursive: true });
  const withTools = capturedTurn();
  withTools.tools = { calls: 2, failed: 0, outputChars: 321, byAction: { pack: { calls: 1, failed: 0, outputChars: 200 }, show: { calls: 1, failed: 0, outputChars: 121 } } };
  fs.writeFileSync(attemptsLedger(dir), JSON.stringify(withTools) + '\n');
  const table = [{ at: 'fixture', model: 'deepseek-flash', in: 1, read: 0.1, write: 1, out: 2, source: 'fixture' }];
  const captured = readAttempts(dir);
  assert.equal(captured.length, 1);
  const expected = (998 * 1 + 1436032 * 0.1 + 419 * 2) / 1e6;
  assert.ok(Math.abs(priceAttempt(captured[0], table) - expected) < 1e-15);
  const row = await recordOutcome({ task: 'turn-task', tier: 3, attempt: 'A-turn-1', result: 'accepted', score: 93, by: 'reviewer' }, { state: dir, priceList: table });
  assert.equal(row.attempt, 'A-turn-1');
  assert.equal(row.source, 'dsh-attempt');
  assert.equal(row.provider, 'deepseek-account');
  assert.equal(row.model, 'deepseek-flash');
  assert.equal(row.usage.calls, 2);
  assert.equal(row.usage.durationMs, 4941);
  assert.equal(row.usage.totalTokens, 1437449);
  assert.ok(Math.abs(row.usd - expected) < 1e-15);
  assert.equal(row.session, null);
  assert.equal(row.tools.calls, 2);
  assert.equal(row.tools.failed, 0);
  assert.equal(row.tools.outputChars, 321);
  assert.deepEqual(row.tools.byAction.show, { calls: 1, failed: 0, outputChars: 121 });
  assert.equal(readOutcomes(dir)[0].attempt, 'A-turn-1');
  const s = summarize(readOutcomes(dir));
  assert.equal(s.groups[0].tokensPerAccepted, 1437449);
  assert.ok(Math.abs(s.groups[0].costPerAccepted - expected) < 1e-15);
  assert.equal(s.groups[0].toolCalls, 2);
  assert.match(reportText(s), /Harness lookups in decided attempts: 2 calls, 0 failures, 321 returned characters\./);
  await assert.rejects(() => recordOutcome({ task: 'turn-task', tier: 3, attempt: 'A-turn-1', result: 'rejected' }, { state: dir }), /already has a recorded verdict: accepted/);
  assert.equal(readOutcomes(dir).length, 1, 'a second verdict for the same captured attempt must not double-count it');
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, attempt: 'missing', result: 'accepted' }, { state: dir }), /No captured attempt missing exists/);
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, attempt: 'A-turn-1', tokens: 5, result: 'accepted' }, { state: dir }), /Give one source of usage/);
  fs.appendFileSync(attemptsLedger(dir), JSON.stringify(capturedTurn('A-mixed', {
    provider: null, model: null,
    seats: [{ provider: 'deepseek-account', model: 'deepseek-flash', calls: 1, inputTokens: 1, outputTokens: 1, totalTokens: 2, errors: 0, durationMs: 1 }, { provider: 'other', model: 'other-seat', calls: 1, inputTokens: 1, outputTokens: 1, totalTokens: 2, errors: 0, durationMs: 1 }],
  })) + '\n');
  await assert.rejects(() => recordOutcome({ task: 'x', tier: 3, attempt: 'A-mixed', result: 'accepted' }, { state: dir }), /cannot be attributed to one provider\/seat/);
  assert.equal(readOutcomes(dir).length, 1);
});

test('record validation rejects missing, impossible or ambiguous facts without writing a row', async (t) => {
  const dir = state(t);
  const bad = [
    [{ tier: 3, model: 'm', result: 'accepted' }, /task is required/],
    [{ task: 'x', tier: 0, model: 'm', result: 'accepted' }, /tier must be 1, 2, or 3/],
    [{ task: 'x', tier: 4, model: 'm', result: 'accepted' }, /tier must be 1, 2, or 3/],
    [{ task: 'x', tier: 3, model: 'm', result: 'done' }, /result must be accepted or rejected/],
    [{ task: 'x', tier: 3, result: 'accepted' }, /answering seat is required/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', score: 101 }, /between 0 and 100/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', tokens: -1 }, /at least 0/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', tokens: '1.5' }, /whole number/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', usd: 'free' }, /at least 0/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', tokens: 2, session: 's' }, /Give one source of usage/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', class: 'bad class' }, /class must start/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', workflow: 'bad workflow' }, /workflow must start/],
    [{ task: 'x', tier: 3, model: 'm', result: 'accepted', effort: 'extreme' }, /effort must be low/],
  ];
  for (const [input, pattern] of bad) await assert.rejects(() => recordOutcome(input, { state: dir }), pattern);
  assert.equal(fs.existsSync(outcomesFile(dir)), false);
});

test('task class and effort are recorded explicitly and split quality/cost evidence by effort', async (t) => {
  const dir = state(t);
  const row = await recordOutcome({ task: 'a', tier: 3, provider: 'Provider', model: 'seat-a', result: 'accepted', score: 90, tokens: 1000, usd: 0.01, class: 'Code-Edit', effort: 'HIGH' }, { state: dir });
  assert.equal(row.class, 'code-edit');
  assert.equal(row.effort, 'high');
  await recordOutcome({ task: 'b', tier: 3, provider: 'Provider', model: 'seat-a', result: 'accepted', score: 96, tokens: 3000, usd: 0.05, class: 'code-edit', effort: 'max' }, { state: dir });
  const s = summarize(readOutcomes(dir));
  assert.equal(s.groups.length, 2);
  assert.deepEqual(s.groups.map((g) => g.effort).sort(), ['high', 'max']);
  assert.match(reportText(s), /Tier 3 Provider\/seat-a \[effort high\]: 1 attempt; 1 accepted \(100%\); tokens 1\.0k;/);
  assert.match(reportText(s), /Tier 3 Provider\/seat-a \[effort max\]: 1 attempt; 1 accepted \(100%\); tokens 3\.0k;/);
});

test('route evidence admits a cheaper seat only after sample, acceptance, score, complete-money and savings gates', () => {
  const mk = (model, result, score, tokens, usd, extra = {}) => ({ task: `t-${model}-${Math.random()}`, class: 'code-edit', tier: 3, provider: 'lab', model, effort: 'medium', result, score, usage: { totalTokens: tokens }, usd, ...extra });
  const rows = [
    { task: 'base-1', class: 'code-edit', tier: 1, provider: 'strong', model: 'lead', effort: 'high', result: 'accepted', score: 90, usage: { totalTokens: 1000 }, usd: 0.1 },
    { task: 'base-2', class: 'code-edit', tier: 1, provider: 'strong', model: 'lead', effort: 'high', result: 'accepted', score: 92, usage: { totalTokens: 1000 }, usd: 0.1 },
    { task: 'base-3', class: 'code-edit', tier: 1, provider: 'strong', model: 'lead', effort: 'high', result: 'accepted', score: 94, usage: { totalTokens: 1000 }, usd: 0.1 },
    ...[[92, 0.01], [93, 0.01], [91, 0.01], [94, 0.01], [92, 0.01]].map(([score, usd]) => mk('cheap', 'accepted', score, 1000, usd)),
    ...[[93, 0.03], [93, 0.03], [93, 0.03], [93, 0.03], [93, 0.03]].map(([score, usd]) => ({ ...mk('middle', 'accepted', score, 1000, usd), tier: 2 })),
    ...[[99, 0.005], [98, 0.005], [97, 0.005]].map(([s, u]) => mk('low-accept', 'accepted', s, 1000, u)),
    ...Array.from({ length: 2 }, () => mk('low-accept', 'rejected', null, 1000, 0.005)),
    ...Array.from({ length: 5 }, (_, i) => mk('unpriced', 'accepted', 95, 800, i === 4 ? null : 0.005)),
    ...Array.from({ length: 5 }, () => mk('pricey', 'accepted', 95, 1000, 0.12)),
    ...Array.from({ length: 5 }, () => mk('weaker-score', 'accepted', 85, 1000, 0.001)),
    ...Array.from({ length: 2 }, () => mk('too-few', 'accepted', 99, 1000, 0.001)),
  ];
  const result = evaluateRoutes(rows, { minAttempts: 3 });
  assert.equal(result.minAttempts, 3);
  assert.equal(result.classes.length, 1);
  const item = result.classes[0];
  assert.equal(item.class, 'code-edit');
  assert.equal(item.status, 'candidate-observed');
  assert.equal(item.baseline.model, 'lead');
  assert.equal(item.baseline.meanAcceptedScore, 92);
  assert.equal(item.cheapest.model, 'cheap');
  assert.equal(item.cheapest.attempts, 5);
  assert.equal(item.cheapest.accepted, 5);
  assert.deepEqual(item.eligible.map((g) => g.model), ['cheap', 'middle']);
  assert.ok(Math.abs(item.cheapest.costPerAccepted - 0.05 / 5) < 1e-12);
  const reason = (model) => item.routes.find((g) => g.model === model).reasons.join('; ');
  assert.match(reason('low-accept'), /acceptance 60% below baseline 100%/);
  assert.match(reason('unpriced'), /money incomplete/);
  assert.match(reason('pricey'), /not cheaper per accepted task than baseline \(\$0\.120 vs \$0\.100\)/);
  assert.match(reason('weaker-score'), /accepted score 85\.0 below baseline 92\.0/);
  assert.match(reason('too-few'), /2\/3 decided attempts/);
  assert.equal(item.routes.find((g) => g.model === 'low-accept').eligible, false);
  const text = routeReportText(result);
  assert.match(text, /Route evidence \(at least 3 decided attempts per route; complete money; accepted quality score\)/);
  assert.match(text, /code-edit: baseline Tier 1 strong\/lead .* score 92\.0\/100, \$0\.100\/accepted → cheapest observed candidate Tier 3 lab\/cheap .* score 92\.4\/100, \$0\.010\/accepted\./);
  assert.match(text, /Candidates are observations to test under review, not a switch\. Missing money or scores never count as success\./);
});

test('route evidence refuses an under-sampled or unpriced Tier 1 baseline and leaves unknown classes alone', () => {
  const rows = [
    { task: 'a', class: 'small', tier: 1, provider: 'p', model: 'lead', result: 'accepted', score: 92, usage: { totalTokens: 100 }, usd: 0.1 },
    { task: 'b', class: 'small', tier: 3, provider: 'q', model: 'cheap', result: 'accepted', score: 93, usage: { totalTokens: 50 }, usd: 0.001 },
    ...Array.from({ length: 3 }, (_, i) => ({ task: `c${i}`, class: 'unpriced-base', tier: 1, provider: 'p', model: 'lead', result: 'accepted', score: 92, usage: { totalTokens: 100 }, usd: null })),
    ...Array.from({ length: 3 }, (_, i) => ({ task: `u${i}`, class: 'unpriced-base', tier: 3, provider: 'q', model: 'cheap', result: 'accepted', score: 93, usage: { totalTokens: 50 }, usd: 0.001 })),
    { task: 'd', class: 'no-baseline', tier: 3, provider: 'q', model: 'cheap', result: 'accepted', score: 93, usage: { totalTokens: 50 }, usd: 0.001 },
  ];
  const three = evaluateRoutes(rows, { minAttempts: 3 });
  assert.equal(three.classes.find((c) => c.class === 'small').status, 'no-verified-baseline');
  const unpriced = three.classes.find((c) => c.class === 'unpriced-base');
  assert.equal(unpriced.status, 'no-cheaper-route-verified');
  assert.match(unpriced.routes.find((g) => g.tier === 3).reasons.join('; '), /baseline money incomplete/);
  assert.equal(three.classes.find((c) => c.class === 'no-baseline').status, 'no-verified-baseline');
  const report = routeReportText(three);
  assert.match(report, /small: no Tier 1 baseline clears the sample and score gates/);
  assert.match(report, /unpriced-base: baseline Tier 1 p\/lead .*No cheaper route clears every gate/);
  assert.equal(routeReportText(evaluateRoutes([], { minAttempts: 3 })), 'No outcomes recorded for route comparison.');
  assert.throws(() => evaluateRoutes(rows, { minAttempts: 0 }), /positive whole number/);
});

test('the real h economy command records from a DSH ledger and reports reproducible numbers', async (t) => {
  const p = project(t);
  p.lines(p.at('.harness/state/dsh-bridge/usage.jsonl'), [
    dshRecord('dsh-cli', { inputTokens: 681, outputTokens: 221, totalTokens: 714118, cacheReadTokens: 713216, cacheWriteTokens: 0, reasoningTokens: 0 }),
    dshRecord('dsh-cli', { inputTokens: 317, outputTokens: 198, totalTokens: 723331, cacheReadTokens: 722816, cacheWriteTokens: 0, reasoningTokens: 0 }, { durationMs: 2055 }),
  ]);
  p.lines(p.at('.harness/prices.jsonl'), [{ at: '2026-12-26T00:00:00Z', model: 'deepseek-flash', in: 1, read: 0.1, write: 1, out: 2, source: 'https://example.invalid/prices' }]);
  const recorded = p.h(['economy', 'record', 'real-task', '--tier', '3', '--result', 'accepted', '--session', 'dsh-cli', '--score', '88', '--by', 'reviewer']);
  assert.equal(recorded.code, 0, `${recorded}`);
  assert.match(`${recorded}`, /Recorded E-.*: task real-task, tier 3, deepseek-account\/deepseek-flash, accepted, score 88\/100, 1\.4m tokens over 2 recorded calls, \$0\.145\./);
  const report = p.h(['economy']);
  assert.equal(report.code, 0, `${report}`);
  assert.match(`${report}`, /Economy: 1 task, 1 accepted; 1 decided attempt, 1 accepted \(100%\)\. 1 task accepted on the first attempt; 0 had more than one decided attempt\./);
  assert.match(`${report}`, /Tokens are known for 1\/1 attempts: 1\.4m recorded, 1\.4m tokens per accepted task\. Money is recorded for 1\/1 attempts: \$0\.145, \$0\.145 per accepted task\./);
  assert.match(`${report}`, /Accepted quality: mean reviewer score 88\.0\/100 from 1 scored accepted attempt\./);
  const listed = p.h(['economy', 'list', '--task', 'real-task']);
  assert.match(`${listed}`, /real-task · T3 deepseek-account\/deepseek-flash · accepted 88\/100 · 1\.4m tokens/);
  assert.equal(p.h(['economy', 'record', 'bad', '--tier', '9', '--model', 'm', '--result', 'accepted']).code, 1);
  p.lines(p.at('.harness/state/economy/attempts.jsonl'), [capturedTurn('A-cli-turn')]);
  const pending = p.h(['economy', 'attempts']);
  assert.equal(pending.code, 0, `${pending}`);
  assert.match(`${pending}`, /A-cli-turn .* turn 7 · deepseek-account\/deepseek-flash · 2 recorded calls, 1\.4m tokens, \$0\.145 · awaiting verdict/);
  const fromTurn = p.h(['economy', 'record', 'turn-task', '--tier', '3', '--result', 'accepted', '--attempt', 'A-cli-turn', '--by', 'reviewer']);
  assert.equal(fromTurn.code, 0, `${fromTurn}`);
  assert.match(`${fromTurn}`, /task turn-task, tier 3, deepseek-account\/deepseek-flash, accepted, 1\.4m tokens over 2 recorded calls, \$0\.145\./);
  assert.match(`${p.h(['economy', 'attempts'])}`, /A-cli-turn .* · accepted \(E-/);
  assert.equal(p.h(['economy', 'record', 'missing', '--tier', '3', '--result', 'accepted', '--attempt', 'A-nope', '--model', 'x']).code, 1);
  assert.equal(readOutcomes(p.at('.harness/state')).length, 2);
  assert.equal(p.errors(), '');
});

test('the real h economy command reports class/effort evidence and a candidate without changing any settings', async (t) => {
  const p = project(t);
  assert.equal(p.h(['economy', 'record', 'baseline-1', '--tier', '1', '--provider', 'strong', '--model', 'lead', '--effort', 'high', '--class', 'unit.kind', '--result', 'accepted', '--score', '90', '--tokens', '1000', '--usd', '0.1']).code, 0);
  assert.equal(p.h(['economy', 'record', 'candidate-1', '--tier', '3', '--provider', 'lab', '--model', 'worker', '--effort', 'medium', '--class', 'unit.kind', '--result', 'accepted', '--score', '92', '--tokens', '500', '--usd', '0.01']).code, 0);
  const routes = p.h(['economy', 'routes', '--class', 'unit.kind', '--min-attempts', '1']);
  assert.equal(routes.code, 0, `${routes}`);
  assert.match(`${routes}`, /Route evidence \(at least 1 decided attempt per route; complete money; accepted quality score\)/);
  assert.match(`${routes}`, /unit\.kind: baseline Tier 1 strong\/lead \[effort high\] 1\/1 accepted, score 90\.0\/100, \$0\.100\/accepted → cheapest observed candidate Tier 3 lab\/worker \[effort medium\] 1\/1 accepted, score 92\.0\/100, \$0\.010\/accepted\./);
  const report = p.h(['economy']);
  assert.match(`${report}`, /Tier 1 strong\/lead \[effort high\]: 1 attempt; 1 accepted \(100%\);/);
  assert.match(`${report}`, /Tier 3 lab\/worker \[effort medium\]: 1 attempt; 1 accepted \(100%\);/);
  assert.equal(p.h(['economy', 'routes']).code, 0);
  assert.match(`${p.h(['economy', 'routes'])}`, /No cheaper route is eligible|No Tier 1 baseline clears/);
  assert.equal(p.h(['economy', 'routes', '--min-attempts', '0']).code, 1);
  assert.equal(p.errors(), '');
});

test('workflow evidence allows cheap imperfect drafts when recovered final results preserve quality and total cascade cost falls', () => {
  const rows = [];
  const add = (workflow, task, tier, model, result, score, usd, tokens = 1000) => rows.push({
    task, class: 'code-edit', workflow, tier, provider: 'lab', model, result, score,
    usage: tokens === null ? null : { totalTokens: tokens }, usd,
  });
  for (const [i, score] of [[1, 90], [2, 92], [3, 94]]) add('tier1-direct', `direct-${i}`, 1, 'strong', 'accepted', score, 0.1, 5000);

  // Each draft is rejected: only 50% stage acceptance and no final score. Paying
  // for every draft plus the repair still beats direct generation.
  for (const [i, derived, final] of [[1, 91, 93], [2, 93, 94], [3, 95, 96]]) {
    add('draft_then_repair', `draft-repair-${i}`, 3, 'cheap', 'rejected', final - 20, 0.001, 300);
    add('draft_then_repair', `draft-repair-${i}`, 1, 'strong', 'accepted', derived, 0.04, 2000);
  }
  // A lower draft score is irrelevant if the delivered result clears every final
  // quality gate; stage scores are deliberately not used by the evaluator.
  for (const [i, score] of [[1, 90], [2, 92], [3, 94]]) {
    add('quality_floor', `quality-floor-${i}`, 3, 'cheap', 'rejected', 1, 0.001, 300);
    add('quality_floor', `quality-floor-${i}`, 1, 'strong', 'accepted', score, 0.04, 2000);
  }
  for (const [i, score] of [[1, 89], [2, 94], [3, 95]]) {
    add('weak_tail', `weak-tail-${i}`, 3, 'cheap', 'rejected', 40, 0.001, 300);
    add('weak_tail', `weak-tail-${i}`, 1, 'strong', 'accepted', score, 0.04, 2000);
  }
  for (const [i, score] of [[1, 90], [2, 91], [3, 93]]) {
    add('weaker_mean', `weaker-mean-${i}`, 3, 'cheap', 'rejected', 40, 0.001, 300);
    add('weaker_mean', `weaker-mean-${i}`, 1, 'strong', 'accepted', score, 0.04, 2000);
  }
  // One task never reaches final acceptance. Its rejected draft's cheap cost
  // cannot hide the missing delivered result.
  for (const i of [1, 2, 3]) {
    add('unrecovered', `unrecovered-${i}`, 3, 'cheap', 'rejected', 40, 0.001, 300);
    if (i < 3) add('unrecovered', `unrecovered-${i}`, 1, 'strong', 'accepted', 95, 0.04, 2000);
  }
  // A missing price on any rejected stage makes total cascade money unknown.
  for (const i of [1, 2, 3]) {
    add('unpriced_draft', `unpriced-draft-${i}`, 3, 'cheap', 'rejected', 40, i === 3 ? null : 0.001, 300);
    add('unpriced_draft', `unpriced-draft-${i}`, 1, 'strong', 'accepted', 95, 0.04, 2000);
  }
  for (const [i, score] of [[1, 95], [2, 96], [3, 97]]) {
    add('premium_repair', `premium-repair-${i}`, 3, 'cheap', 'rejected', 40, 0.001, 300);
    add('premium_repair', `premium-repair-${i}`, 1, 'strong', 'accepted', score, 0.12, 2000);
  }

  const result = evaluateWorkflows(rows, { minTasks: 3, baseline: 'Tier1-Direct' });
  assert.equal(result.baseline, 'tier1-direct');
  const item = result.classes[0];
  assert.equal(item.class, 'code-edit');
  assert.equal(item.status, 'candidate-observed');
  assert.equal(item.baseline.meanFinalScore, 92);
  assert.equal(item.baseline.minFinalScore, 90);
  assert.ok(Math.abs(item.baseline.costPerAcceptedTask - 0.1) < 1e-12);
  assert.deepEqual(item.eligible.map((g) => g.workflow), ['draft_then_repair', 'quality_floor']);
  assert.equal(item.cheapest.workflow, 'draft_then_repair');
  assert.equal(item.cheapest.stageAcceptanceRate, 0.5);
  assert.equal(item.cheapest.finalAcceptanceRate, 1);
  assert.equal(item.cheapest.attempts, 6);
  assert.equal(item.cheapest.acceptedTasks, 3);
  assert.equal(item.cheapest.restoredTasks, 3);
  assert.equal(item.cheapest.meanFinalScore, 93);
  assert.equal(item.cheapest.minFinalScore, 91);
  assert.equal(item.cheapest.totalTokens, 6900, 'both rejected drafts and accepted repairs count');
  assert.equal(item.cheapest.tokensPerAcceptedTask, 2300);
  assert.equal(item.cheapest.attemptsPerAcceptedTask, 2);
  assert.ok(Math.abs(item.cheapest.costPerAcceptedTask - 0.041) < 1e-12);
  assert.ok(Math.abs(item.cheapest.totalUsd - 0.123) < 1e-12);
  const wf = (name) => item.workflows.find((g) => g.workflow === name);
  assert.match(wf('weak_tail').reasons.join('; '), /worst final quality 89\.0 below baseline 90\.0/);
  assert.equal(wf('weak_tail').meanFinalScore > 92, true, 'mean alone does not excuse a worse final tail');
  assert.match(wf('weaker_mean').reasons.join('; '), /mean final quality 91\.3 below baseline 92\.0/);
  assert.match(wf('unrecovered').reasons.join('; '), /final acceptance 66\.7% below baseline 100%/);
  assert.match(wf('unpriced_draft').reasons.join('; '), /total cascade money incomplete/);
  assert.equal(wf('unpriced_draft').totalUsd, null);
  assert.equal(wf('unpriced_draft').costPerAcceptedTask, null);
  assert.match(wf('premium_repair').reasons.join('; '), /not cheaper per finally accepted task/);
  assert.equal(wf('tier1-direct').eligible, false);
  const text = workflowReportText(result);
  assert.match(text, /^Workflow evidence \(at least 3 decided tasks per workflow; complete total money across every decided attempt; scored finally accepted results\)\./);
  assert.match(text, /Rejected intermediate drafts count as cost, not as final quality\./);
  assert.match(text, /code-edit: baseline workflow tier1-direct — 3\/3 finally accepted \(100%\), final score mean 92\.0\/100, worst 90\.0, \$0\.100 per finally accepted task across 3 decided attempts → workflow draft_then_repair — 3\/3 finally accepted, final score mean 93\.0\/100, worst 91\.0, \$0\.041 per finally accepted task across 6 decided attempts \(3 restored after rejection; saves 59% per finally accepted task\)\./);
  assert.match(text, /No alternative workflow has been recorded|Stage acceptance and draft scores are diagnostics/);
});

test('workflow evidence refuses an incomplete baseline or missing final quality and does not merge task classes', () => {
  const mk = (workflow, task, cls, tier, result, score, usd) => ({ workflow, task, class: cls, tier, model: tier === 1 ? 'strong' : 'cheap', result, score, usd, usage: { totalTokens: 100 } });
  const rows = [
    mk('tier1-direct', 'base', 'small', 1, 'accepted', null, 0.1),
    mk('tier1-direct', 'other-class', 'other', 1, 'accepted', 95, 0.1),
    mk('draft', 'task', 'small', 3, 'rejected', 10, 0.001),
    mk('draft', 'task', 'small', 1, 'accepted', 96, 0.05),
    mk('draft', 'unscored', 'small', 1, 'accepted', null, 0.05),
  ];
  const result = evaluateWorkflows(rows, { minTasks: 1 });
  assert.equal(result.classes.find((c) => c.class === 'small').status, 'no-verified-baseline');
  assert.equal(result.classes.find((c) => c.class === 'other').status, 'no-alternative-workflow-observed');
  assert.equal(workflowReportText(evaluateWorkflows([], { minTasks: 1 })), 'No workflow outcomes recorded for end-to-end comparison.');
  assert.throws(() => evaluateWorkflows(rows, { minTasks: 0 }), /positive whole number/);
  assert.throws(() => evaluateWorkflows(rows, { baseline: 'bad baseline' }), /baseline must start/);

  const baselineRows = Array.from({ length: 3 }, (_, i) => mk('tier1-direct', `base-${i}`, 'small', 1, 'accepted', 95, 0.1));
  const candidate = [
    mk('draft', 'good', 'small', 1, 'accepted', 96, 0.05),
    mk('draft', 'missing-score', 'small', 1, 'accepted', null, 0.05),
    mk('draft', 'only-rejected', 'small', 3, 'rejected', 99, 0.001),
  ];
  const incomplete = evaluateWorkflows([...baselineRows, ...candidate], { minTasks: 3 });
  const d = incomplete.classes[0].workflows.find((g) => g.workflow === 'draft');
  assert.equal(d.finalQualityComplete, false);
  assert.match(d.reasons.join('; '), /an accepted final result has no quality score/);
  assert.match(d.reasons.join('; '), /final acceptance 66\.7% below baseline 100%/);
  assert.equal(d.eligible, false);
});

test('the CLI records a normalized workflow label and reports a cheaper recovered cascade', async (t) => {
  const p = project(t);
  const record = (task, tier, model, result, score, usd, workflow, cls = 'repair') => {
    const r = p.h(['economy', 'record', task, '--tier', `${tier}`, '--provider', 'lab', '--model', model, '--class', cls, '--workflow', workflow, '--result', result, '--score', `${score}`, '--tokens', '1000', '--usd', `${usd}`]);
    assert.equal(r.code, 0, `${r}`);
    return r;
  };
  for (const i of [1, 2, 3]) record(`base-${i}`, 1, 'strong', 'accepted', 94 + i - 2, 0.1, 'Tier1-Direct');
  for (const i of [1, 2, 3]) {
    record(`trial-${i}`, 3, 'cheap', 'rejected', 50, 0.001, 'Cheap-Draft-Repair');
    record(`trial-${i}`, 1, 'strong', 'accepted', 94 + i - 2, 0.04, 'Cheap-Draft-Repair');
  }
  const rows = readOutcomes(p.at('.harness/state'));
  assert.equal(rows.find((r) => r.task === 'trial-1' && r.result === 'rejected').workflow, 'cheap-draft-repair');
  assert.equal(rows.find((r) => r.task === 'trial-1' && r.result === 'accepted').workflow, 'cheap-draft-repair');
  const listed = p.h(['economy', 'list', '--task', 'trial-1']);
  assert.match(`${listed}`, /workflow cheap-draft-repair/);
  const report = p.h(['economy', 'workflows', '--class', 'repair', '--min-tasks', '3']);
  assert.equal(report.code, 0, `${report}`);
  assert.match(`${report}`, /Cheap-Draft-Repair|cheap-draft-repair/);
  assert.match(`${report}`, /3\/3 finally accepted, final score mean 94\.0\/100, worst 93\.0, \$0\.041 per finally accepted task across 6 decided attempts \(3 restored after rejection; saves 59% per finally accepted task\)/);
  assert.equal(p.h(['economy', 'workflows', '--min-tasks', '0']).code, 1);
  assert.equal(p.h(['economy', 'record', 'bad-wf', '--tier', '3', '--model', 'm', '--result', 'accepted', '--workflow', 'bad workflow']).code, 1);
  assert.equal(p.errors(), '');
});

test('caller-supplied disjoint usage buckets validate arithmetic and price only with a complete table', async (t) => {
  const dir = state(t);
  const buckets = { inputTokens: '1000', cacheReadTokens: '200', cacheWriteTokens: '50', outputTokens: '100', reasoningTokens: '10' };
  const row = await recordOutcome({ task: 'bucketed', tier: 3, provider: 'lab', model: 'm', result: 'accepted', ...buckets }, { state: dir, at: 1 });
  assert.equal(row.source, 'caller-buckets');
  assert.deepEqual(row.usage, { inputTokens: 1000, cacheReadTokens: 200, cacheWriteTokens: 50, outputTokens: 100, reasoningTokens: 10, totalTokens: 1350 });
  assert.equal(row.usd, null, 'no price table means unknown money, not zero');
  const table = [{ at: 'fixture', model: 'm', in: 1, read: 0.1, write: 1, out: 2, source: 'fixture' }];
  const priced = await recordOutcome({ task: 'bucketed-priced', tier: 3, provider: 'lab', model: 'm', result: 'accepted', ...buckets, tokens: '1350' }, { state: dir, at: 2, priceList: table });
  assert.ok(Math.abs(priced.usd - (1000 + 200 * 0.1 + 50 + 100 * 2) / 1e6) < 1e-15);
  const summary = summarize(readOutcomes(dir));
  assert.equal(summary.totals.tokens, 2700, 'both recorded rows count');
  assert.equal(summary.totals.costRows, 1);
  await assert.rejects(() => recordOutcome({ task: 'bad-total', tier: 3, model: 'm', result: 'accepted', ...buckets, tokens: 1000 }, { state: dir }), /must equal the four disjoint buckets \(1350\)/);
  await assert.rejects(() => recordOutcome({ task: 'bad-bucket', tier: 3, model: 'm', result: 'accepted', inputTokens: -1 }, { state: dir }), /at least 0/);
  await assert.rejects(() => recordOutcome({ task: 'bad-fraction', tier: 3, model: 'm', result: 'accepted', outputTokens: '1.5' }, { state: dir }), /whole number/);
  await assert.rejects(() => recordOutcome({ task: 'mixed', tier: 3, model: 'm', result: 'accepted', ...buckets, session: 's' }, { state: dir }), /Give one source of usage/);
  assert.equal(readOutcomes(dir).length, 2, 'rejected records write nothing');
});

test('the real CLI accepts provider-native token buckets without inventing priced dollars', async (t) => {
  const p = project(t);
  const r = p.h(['economy', 'record', 'native-buckets', '--tier', '3', '--provider', 'deepseek-account', '--model', 'deepseek-flash', '--result', 'accepted', '--score', '90', '--input-tokens', '1000', '--cache-read-tokens', '200', '--cache-write-tokens', '50', '--output-tokens', '100', '--reasoning-tokens', '10', '--by', 'lead']);
  assert.equal(r.code, 0, `${r}`);
  assert.match(`${r}`, /1\.4k tokens/);
  const [row] = readOutcomes(p.at('.harness/state'));
  assert.equal(row.source, 'caller-buckets');
  assert.equal(row.usage.totalTokens, 1350);
  assert.equal(row.usage.reasoningTokens, 10);
  assert.equal(row.usd, null);
  assert.equal(p.h(['economy', 'record', 'bad-cli', '--tier', '3', '--model', 'm', '--result', 'accepted', '--input-tokens', '5', '--tokens', '4']).code, 1);
  assert.equal(p.errors(), '');
});

test('economy export is machine-readable, filtered, append-only and preserves unknown money', async (t) => {
  const p = project(t);
  assert.equal(p.h(['economy', 'record', 'task-a', '--tier', '3', '--provider', 'lab', '--model', 'm', '--result', 'accepted', '--score', '91', '--class', 'code-edit', '--workflow', 'delegated-worker', '--input-tokens', '100', '--output-tokens', '25', '--by', 'lead']).code, 0);
  assert.equal(p.h(['economy', 'record', 'task-b', '--tier', '3', '--provider', 'lab', '--model', 'm', '--result', 'rejected', '--score', '41', '--class', 'research-read', '--workflow', 'delegated-worker', '--tokens', '50', '--usd', '0.004', '--by', 'lead']).code, 0);
  const exported = p.h(['economy', 'export', '--class', 'code-edit']);
  assert.equal(exported.code, 0, `${exported}`);
  const payload = JSON.parse(`${exported}`);
  assert.equal(payload.version, 1);
  assert.equal(typeof payload.generatedAt, 'number');
  assert.deepEqual(payload.filter, { days: null, task: null, class: 'code-edit' });
  assert.equal(payload.outcomes.length, 1);
  assert.equal(payload.outcomes[0].task, 'task-a');
  assert.equal(payload.outcomes[0].usage.totalTokens, 125);
  assert.equal(payload.outcomes[0].usage.inputTokens, 100);
  assert.equal(payload.outcomes[0].usd, null);
  assert.equal(payload.totals.tasks, 1);
  assert.equal(payload.totals.tokens, 125);
  assert.equal(payload.totals.costRows, 0);
  const all = JSON.parse(`${p.h(['economy', 'export', '--task', 'task-b'])}`);
  assert.equal(all.outcomes.length, 1);
  assert.equal(all.outcomes[0].usd, 0.004);
  assert.equal(all.outcomes[0].usage.totalTokens, 50);
  assert.equal(all.totals.costRows, 1);
  const empty = JSON.parse(`${p.h(['economy', 'export', '--days', '0'])}`);
  assert.equal(empty.outcomes.length, 0);
  assert.equal(empty.totals.tokens, 0);
  assert.equal(p.h(['economy', 'export', '--days', '-1']).code, 1);
  assert.equal(p.errors(), '');
});

test('workflow evidence grades only terminal verdicts and counts only true recoveries as restored', () => {
  const mk = (workflow, task, result, score, usd) => ({ task, class: 'edit', workflow, tier: result === 'accepted' ? 1 : 3, provider: 'lab', model: result === 'accepted' ? 'strong' : 'cheap', result, score, usd, usage: { totalTokens: 100 } });
  const rows = [
    mk('tier1-direct', 'base', 'accepted', 95, 0.1),
    mk('cascade', 'revoked', 'accepted', 96, 0.04),
    mk('cascade', 'revoked', 'rejected', 30, 0.005),
    mk('cascade', 'reinstated', 'rejected', 40, 0.001),
    mk('cascade', 'reinstated', 'accepted', 95, 0.04),
    mk('cascade', 'reinstated', 'rejected', 30, 0.005),
    mk('cascade', 'recovered', 'rejected', 40, 0.001),
    mk('cascade', 'recovered', 'accepted', 94, 0.04),
  ];
  const result = evaluateWorkflows(rows, { minTasks: 1 });
  const w = result.classes[0].workflows.find((g) => g.workflow === 'cascade');
  assert.equal(w.tasks, 3);
  assert.equal(w.attempts, 7);
  assert.equal(w.acceptedAttempts, 3, 'superseded acceptances remain diagnostic attempts');
  assert.equal(w.rejectedAttempts, 4);
  assert.equal(w.acceptedTasks, 1, 'only the terminal acceptance of recovered is final');
  assert.equal(w.restoredTasks, 1, 'revoked and reinstated reject their later attempts');
  assert.equal(w.scoredFinals, 1);
  assert.equal(w.meanFinalScore, 94, 'earlier accepted scores 96 and 95 are not final quality');
  assert.equal(w.minFinalScore, 94);
  assert.equal(w.finalAcceptanceRate, 1 / 3);
  assert.equal(w.eligible, false);
  assert.match(w.reasons.join('; '), /final acceptance 33\.3% below baseline 100%/);
  const text = workflowReportText(result);
  assert.match(text, /last decided row is accepted/);
  assert.match(text, /whole cascade is costed across all of its rows/);
});

test('workflow evidence costs every stage across classes and refuses ambiguous cross-workflow task IDs', () => {
  const mk = (workflow, task, result, score, usd, cls = 'edit') => ({ task, class: cls, workflow, tier: result === 'accepted' ? 1 : 3, provider: 'lab', model: result === 'accepted' ? 'strong' : 'cheap', result, score, usd, usage: { totalTokens: 100 } });
  const baseline = () => mk('tier1-direct', 'base', 'accepted', 95, 0.1);

  const mixed = evaluateWorkflows([
    baseline(),
    mk('cascade', 'mixed-class', 'rejected', 40, 0.5, 'drafting'),
    mk('cascade', 'mixed-class', 'accepted', 95, 0.04, 'edit'),
  ], { minTasks: 1 });
  assert.deepEqual(mixed.classes.map((c) => c.class), ['edit'], 'the terminal row assigns the cascade class');
  const mw = mixed.classes[0].workflows.find((g) => g.workflow === 'cascade');
  assert.equal(mw.tasks, 1);
  assert.equal(mw.attempts, 2);
  assert.equal(mw.acceptedAttempts, 1);
  assert.equal(mw.rejectedAttempts, 1);
  assert.equal(mw.restoredTasks, 1);
  assert.equal(mw.costComplete, true);
  assert.ok(Math.abs(mw.totalUsd - 0.54) < 1e-12, 'the drafting-class draft remains in the edit cascade cost');
  assert.ok(Math.abs(mw.costPerAcceptedTask - 0.54) < 1e-12);
  assert.equal(mw.identityComplete, true);
  assert.equal(mw.ambiguousTasks, 0);
  assert.equal(mw.eligible, false);
  assert.match(mw.reasons.join('; '), /not cheaper per finally accepted task than baseline/);

  const orphaned = evaluateWorkflows([
    baseline(),
    mk(undefined, 'orphan', 'rejected', 40, null, 'edit'),
    mk('cascade', 'orphan', 'accepted', 95, 0.04, 'edit'),
  ], { minTasks: 1 });
  for (const name of ['cascade', 'unlabelled']) {
    const w = orphaned.classes[0].workflows.find((g) => g.workflow === name);
    assert.ok(w, `${name} stats exist`);
    assert.equal(w.tasks, 1);
    assert.equal(w.attempts, 2, 'all rows of the ambiguous task appear in every workflow it touches');
    assert.equal(w.acceptedTasks, 1);
    assert.equal(w.restoredTasks, 1);
    assert.equal(w.costComplete, false);
    assert.equal(w.totalUsd, null);
    assert.equal(w.identityComplete, false);
    assert.equal(w.ambiguousTasks, 1);
    assert.equal(w.eligible, false);
    assert.match(w.reasons.join('; '), /total cascade money incomplete/);
    assert.match(w.reasons.join('; '), /cascade identity ambiguous for 1 task/);
  }

  const contaminated = evaluateWorkflows([
    mk('tier1-direct', 'shared-id', 'rejected', 40, 1),
    mk('cascade', 'shared-id', 'accepted', 96, 0.04),
  ], { minTasks: 1 });
  assert.equal(contaminated.classes[0].baseline, null, 'a contaminated workflow cannot be a baseline');
  assert.equal(contaminated.classes[0].status, 'no-verified-baseline');
  for (const name of ['tier1-direct', 'cascade']) {
    const w = contaminated.classes[0].workflows.find((g) => g.workflow === name);
    assert.equal(w.attempts, 2);
    assert.equal(w.identityComplete, false);
    assert.equal(w.ambiguousTasks, 1);
    assert.ok(Math.abs(w.totalUsd - 1.04) < 1e-12, 'every row cost is charged in every touched workflow');
  }
});

test('workflow evidence treats binary-float-equal money as equal while zero and real savings stay eligible', () => {
  const mk = (workflow, task, result, score, usd) => ({ task, class: 'edit', workflow, tier: result === 'accepted' ? 1 : 3, provider: 'lab', model: result === 'accepted' ? 'strong' : 'cheap', result, score, usd, usage: { totalTokens: 100 } });
  const rows = [
    mk('tier1-direct', 'b1', 'accepted', 95, 0.1),
    mk('tier1-direct', 'b2', 'accepted', 95, 0.1),
    mk('tier1-direct', 'b3', 'accepted', 95, 0.1),
    mk('cascade', 'equal', 'rejected', 40, 0.05),
    mk('cascade', 'equal', 'accepted', 95, 0.05),
    mk('zero_cost', 'free', 'rejected', 40, 0),
    mk('zero_cost', 'free', 'accepted', 95, 0),
  ];
  const result = evaluateWorkflows(rows, { minTasks: 1 });
  const item = result.classes[0];
  const equal = item.workflows.find((g) => g.workflow === 'cascade');
  const free = item.workflows.find((g) => g.workflow === 'zero_cost');
  assert.equal(equal.costPerAcceptedTask, 0.1);
  assert.equal(item.baseline.totalUsd, 0.1 + 0.1 + 0.1, 'actual accumulated costs are not rounded for reporting');
  assert.equal(equal.eligible, false);
  assert.match(equal.reasons.join('; '), /not cheaper per finally accepted task than baseline \(\$0\.100 vs \$0\.100\)/);
  assert.equal(free.costPerAcceptedTask, 0);
  assert.equal(free.eligible, true, 'zero cost is a real saving');
  assert.deepEqual(item.eligible.map((g) => g.workflow), ['zero_cost']);
  const text = workflowReportText(result);
  assert.match(text, /→ workflow zero_cost/);
  assert.doesNotMatch(text, /saves 0%/);

  const routes = evaluateRoutes([
    { task: 'rb1', class: 'route-money', tier: 1, provider: 'lab', model: 'strong', result: 'accepted', score: 95, usd: 0.1, usage: { totalTokens: 100 } },
    { task: 'rb2', class: 'route-money', tier: 1, provider: 'lab', model: 'strong', result: 'accepted', score: 95, usd: 0.1, usage: { totalTokens: 100 } },
    { task: 'rb3', class: 'route-money', tier: 1, provider: 'lab', model: 'strong', result: 'accepted', score: 95, usd: 0.1, usage: { totalTokens: 100 } },
    { task: 'rc1', class: 'route-money', tier: 3, provider: 'lab', model: 'cheap', result: 'accepted', score: 95, usd: 0.05, usage: { totalTokens: 100 } },
    { task: 'rc2', class: 'route-money', tier: 3, provider: 'lab', model: 'cheap', result: 'accepted', score: 95, usd: 0.05, usage: { totalTokens: 100 } },
  ], { minAttempts: 2 });
  const route = routes.classes[0].routes.find((g) => g.tier === 3);
  assert.equal(route.costPerAccepted, 0.05);
  assert.equal(route.eligible, true, 'real route savings remain eligible');
  const equalRoute = evaluateRoutes([
    ...rows.slice(0, 3).map((r) => ({ ...r, class: 'route-equal' })),
    { task: 're1', class: 'route-equal', tier: 3, provider: 'lab', model: 'cheap', result: 'accepted', score: 95, usd: 0.1, usage: { totalTokens: 100 } },
    { task: 're2', class: 'route-equal', tier: 3, provider: 'lab', model: 'cheap', result: 'accepted', score: 95, usd: 0.1, usage: { totalTokens: 100 } },
  ], { minAttempts: 2 });
  const equalCandidate = equalRoute.classes[0].routes.find((g) => g.tier === 3);
  assert.equal(equalCandidate.costPerAccepted, 0.1);
  assert.equal(equalCandidate.eligible, false);
  assert.match(equalCandidate.reasons.join('; '), /not cheaper per accepted task than baseline/);
});

test('the CLI time window selects whole workflow cascades, including an old unpriced rejected draft', async (t) => {
  const p = project(t);
  await recordOutcome({
    task: 'c1', tier: 3, provider: 'lab', model: 'cheap', class: 'edit', workflow: 'cascade', result: 'rejected', score: 40, tokens: 100,
  }, { state: p.at('.harness/state'), at: Date.now() - 8 * 864e5 });
  const record = (task, tier, model, result, score, usd, workflow) => {
    const r = p.h(['economy', 'record', task, '--tier', `${tier}`, '--provider', 'lab', '--model', model, '--class', 'edit', '--workflow', workflow, '--result', result, '--score', `${score}`, '--tokens', '100', '--usd', `${usd}`]);
    assert.equal(r.code, 0, `${r}`);
    return r;
  };
  record('base', 1, 'strong', 'accepted', 95, 0.1, 'tier1-direct');
  record('c1', 1, 'strong', 'accepted', 95, 0.04, 'cascade');

  const recent = p.h(['economy', 'workflows', '--class', 'edit', '--min-tasks', '1', '--days', '7']);
  assert.equal(recent.code, 0, `${recent}`);
  assert.match(`${recent}`, /workflow cascade \(total cascade money incomplete\)/, 'the rejected draft from eight days ago remains in the cascade');
  assert.doesNotMatch(`${recent}`, /→ workflow cascade/);
  assert.equal(p.errors(), '');
});
