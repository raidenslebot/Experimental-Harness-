import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ResearchController, EvidenceCache, triageResearch, verifyEvidence, runResearch, createHostWebTransport } from '../lead/research.mjs';
import { Lake } from '../lead/lake.mjs';
import { LakeRunner } from '../lead/lake-runner.mjs';

const NOW = Date.parse('2026-12-26T12:00:00.000Z');
const ago = (days) => new Date(NOW - days * 864e5).toISOString();
const actualPolicy = (over = {}) => ({
  maxRounds: 5, maxBudgetUsd: 5, maxWallMs: 60000, criteria: { maxAgeDays: 60 },
  tiers: {
    tier3: { routes: [
      { id: 'expensive-volume', role: 'tier3', usd: 1, tokens: 5000, capabilities: ['collect', 'extract'] },
      { id: 'cheap-volume', role: 'tier3', usd: 0.01, tokens: 400, capabilities: ['collect', 'extract'] },
      { id: 'no-extract', role: 'tier3', usd: 0.001, tokens: 100, capabilities: ['collect'] },
    ] },
    tier2: { routes: [
      { id: 'independent-verify', role: 'tier2', usd: 0.02, tokens: 800, capabilities: ['verify', 'targeted-search'] },
    ] },
  },
  ...over,
});
const ev = (id, { claimIds = ['C1'], claim, value, quote = 'Verified verbatim excerpt.', url, locator = 'section 1', publisher = 'publisher', publishedAt = ago(2), primary = true, retrievedAt = ago(0), ...rest }) => ({
  id, claimIds, claim, value, quote, locator, publisher, publishedAt, retrievedAt, primary,
  url: url || `https://source.example.test/${id}`, ...rest,
});
const task = (claims, extra = {}) => ({ id: 'research-test', asOf: new Date(NOW).toISOString(), text: claims.map((c) => c.text).join(' '), materialClaims: claims, ...extra });
const widgetClaims = [
  { id: 'C1', text: 'WidgetAPI is currently in supported status', materiality: 'material', criteria: { minAuthority: 'primary', minPrimarySources: 1 } },
  { id: 'C2', text: 'The official WidgetAPI retirement date is 2027-06-30', materiality: 'material', criteria: { minAuthority: 'primary', minPrimarySources: 1 } },
];
const widgetTask = task(widgetClaims, { text: 'What is the current official support status of WidgetAPI and its official retirement date? Give primary sources.' });
const supported = ev('E-supported', { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'WidgetAPI remains in supported status through 2027-06-30.', url: 'https://vendor.example.test/widgetapi/support', locator: 'Status section, first paragraph' });
const retirement = ev('E-retirement', { claimIds: ['C2'], claim: 'The official WidgetAPI retirement date is 2027-06-30', value: '2027-06-30', quote: 'WidgetAPI reaches end of support and is retired on June 30, 2027.', url: 'https://vendor.example.test/widgetapi/retirement-notice', locator: 'Retirement notice, date line', publishedAt: ago(3) });
const accept = (evidence) => ({ evidenceId: evidence.id, support: 'supports', authority: 'primary', freshness: 'current', relevance: 'relevant', conflict: false, missingCounterevidence: [] });

test('triage reuses verified local evidence and makes zero paid calls for a known internal fact', async () => {
  const local = ev('L-internal', { claimIds: ['C1'], claim: 'Empty input returns null', value: 'null', quote: 'if (!input) return null;', url: 'local://parser.mjs', locator: 'parser.mjs:42', publisher: 'our repository', primary: true, sourceType: 'local', verified: true, publishedAt: ago(200) });
  const t = task([{ id: 'C1', text: 'What does our local parser return for empty input?' }], { text: 'What does our local parser return for empty input?' });
  const triaged = triageResearch({ task: t, localEvidence: [local], policy: actualPolicy(), now: NOW });
  assert.equal(triaged.needInternet, false);
  assert.equal(triaged.reasons[0].code, 'local-or-cache-evidence-sufficient');
  assert.deepEqual(triaged.localEvidenceUsed.map((e) => e.id), ['L-internal']);
  let paid = 0;
  const pack = await runResearch({ task: t, localEvidence: [local], policy: actualPolicy(), now: () => NOW, collector: () => { paid += 1; throw new Error('must not call collector'); }, verifier: () => { paid += 1; throw new Error('must not call verifier'); } });
  assert.equal(paid, 0);
  assert.equal(pack.needInternet, false);
  assert.equal(pack.stopReason, 'no-research-needed');
  assert.equal(pack.status, 'verified');
  assert.equal(pack.sufficient, true);
  assert.equal(pack.rounds, 0);
  assert.equal(pack.ledger.length, 0);
  assert.equal(pack.spend.chargedUsd, 0);
  assert.deepEqual(pack.evidence.map((e) => e.id), ['L-internal']);
});

test('stable known facts do not trigger blanket browsing; missing local proof stays unresolved', async () => {
  const t = task([{ id: 'C1', text: 'Explain the stable mathematical definition of a monoid.' }], { text: 'Explain the stable mathematical definition of a monoid.' });
  const triaged = triageResearch({ task: t, policy: actualPolicy(), now: NOW });
  assert.equal(triaged.needInternet, false);
  assert.ok(triaged.reasons.some((r) => r.code === 'internet-not-needed'));
  let calls = 0;
  const pack = await runResearch({ task: t, policy: actualPolicy(), now: () => NOW, collector: () => { calls += 1; return { evidence: [] }; }, verifier: () => { calls += 1; return { verifications: [] }; } });
  assert.equal(calls, 0);
  assert.equal(pack.stopReason, 'local-evidence-insufficient');
  assert.equal(pack.sufficient, false);
  assert.equal(pack.status, 'unresolved');
  assert.equal(pack.gaps.length, 1);
  assert.deepEqual(pack.evidence, []);
  // An unverified local note is a lead, not proof.
  const unverified = triageResearch({ task: t, localEvidence: [{ ...ev('L-note', { claim: t.materialClaims[0].text, value: 'x', quote: 'draft' }), verified: false }], policy: actualPolicy(), now: NOW });
  assert.equal(unverified.needInternet, false);
  assert.deepEqual(unverified.localEvidenceUsed, []);
});

test('triage records why current external, primary-source, conflict and uncertainty questions need internet', () => {
  const current = triageResearch({ task: task([{ id: 'C1', text: 'What is the current latest stable version of WidgetAPI?' }]), policy: actualPolicy(), now: NOW });
  assert.equal(current.needInternet, true);
  assert.ok(current.reasons.some((r) => r.code === 'currency-sensitive'));
  assert.ok(current.reasons.some((r) => r.code === 'external-standard-api-product-or-law'));
  const conflict = triageResearch({ task: task([{ id: 'C1', text: 'Two official notices conflict about the product API law; verify which is correct.' }]), policy: actualPolicy(), now: NOW });
  assert.equal(conflict.needInternet, true);
  assert.ok(conflict.reasons.some((r) => r.code === 'conflict-or-uncertainty'));
  const primary = triageResearch({ task: task([{ id: 'C1', text: 'Quote the primary source legal text of the regulation.' }]), policy: actualPolicy(), now: NOW });
  assert.equal(primary.needInternet, true);
  assert.ok(primary.reasons.some((r) => r.code === 'primary-source-required'));
});

test('broad Tier3 gather -> Tier2 finds conflict/missing nuance -> gap-only Tier3 second wave -> verified pack', async () => {
  const collectorCalls = [], verifierCalls = [];
  const broad = ev('E-blog', { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'A community blog says WidgetAPI is still supported.', url: 'https://blog.example.test/widgetapi-status', locator: 'paragraph 2', publisher: 'community blog', primary: false, publishedAt: ago(30), authority: 'reputable' });
  const wrong = ev('E-wiki', { claimIds: ['C2'], claim: 'The official WidgetAPI retirement date is 2027-06-30', value: '2026-12-31', quote: 'A community wiki lists December 31, 2026 as retirement.', url: 'https://wiki.example.test/widgetapi-retirement', locator: 'Dates table', publisher: 'community wiki', primary: false, publishedAt: ago(20) });
  const collector = async (brief, { round }) => {
    collectorCalls.push({ brief, round });
    assert.equal(brief.role, 'tier3');
    assert.equal(brief.action, 'collect');
    assert.equal(brief.preferPrimary, true);
    assert.equal(brief.requireLocator, true);
    assert.equal(brief.requireVerbatimQuote, true);
    assert.ok(brief.schema.required.includes('quote'));
    assert.ok(brief.schema.required.includes('locator'));
    assert.ok(brief.asOf);
    if (round === 1) {
      assert.deepEqual(brief.questions.map((q) => q.claimIds[0]), ['C1', 'C2']);
      return { evidence: [broad, wrong], usage: { usd: 0.012, tokens: 700 } };
    }
    assert.equal(round, 2);
    assert.deepEqual(brief.questions.map((q) => q.claimIds[0]), ['C1', 'C2']);
    assert.ok(brief.questions.every((q) => /^site:vendor\.example\.test /.test(q.query)));
    assert.ok(brief.excludeUrls.some((u) => u.includes('blog.example.test')));
    assert.ok(brief.excludeUrls.some((u) => u.includes('wiki.example.test')));
    assert.ok(brief.excludeQueries.length >= 2, 'prior broad queries are excluded from the targeted wave');
    assert.equal(brief.questions.some((q) => brief.excludeQueries.some((old) => old === q.query.toLowerCase().replace(/\s+/g, ' '))), false);
    return { evidence: [supported, retirement], usage: { usd: 0.008, tokens: 450 } };
  };
  const verifier = async (request, { round }) => {
    verifierCalls.push({ request, round });
    assert.equal(request.role, 'tier2');
    assert.equal(request.action, 'verify');
    assert.deepEqual(request.verificationCriteria, ['authority', 'freshness', 'relevance', 'support', 'conflict', 'missingCounterevidence']);
    if (round === 1) {
      assert.deepEqual(request.evidence.map((e) => e.id), ['E-blog', 'E-wiki']);
      assert.deepEqual(request.gaps, []);
      return {
        verifications: [
          { ...accept(broad), authority: 'reputable', conflict: true, missingCounterevidence: ['official support statement'] },
          { ...accept(wrong), authority: 'reputable', freshness: 'stale', conflict: true, missingCounterevidence: ['primary retirement notice'] },
        ],
        gaps: [
          { claimId: 'C1', reason: 'Only secondary reports; primary support statement needed', question: 'What does the official vendor support statement say?', suggestedRole: 'tier3', queries: ['site:vendor.example.test WidgetAPI official support announcement'] },
          { claimId: 'C2', reason: 'Retirement dates conflict: community says 2026-12-31; primary notice missing', question: 'What official retirement date does the vendor notice give?', suggestedRole: 'tier3', queries: ['site:vendor.example.test WidgetAPI official retirement notice date'] },
        ],
        usage: { usd: 0.04, tokens: 900 },
      };
    }
    assert.deepEqual(request.evidence.map((e) => e.id), ['E-supported', 'E-retirement'], 'Tier2 re-verifies only its newly collected primary evidence');
    assert.ok(request.evidence.some((e) => e.url.includes('vendor.example.test')), 'next wave must specialize on vendor primary evidence');
    assert.equal(request.evidence.some((e) => e.url.includes('wiki.example.test')), false);
    return { verifications: request.evidence.map(accept), gaps: [], usage: { usd: 0.035, tokens: 800 } };
  };
  const pack = await new ResearchController({ task: widgetTask, collector, verifier, policy: actualPolicy(), now: () => NOW }).run();
  assert.equal(collectorCalls.length, 2);
  assert.equal(verifierCalls.length, 2);
  assert.equal(pack.status, 'verified');
  assert.equal(pack.sufficient, true);
  assert.equal(pack.stopReason, 'sufficient');
  assert.equal(pack.rounds, 2);
  assert.equal(pack.materialCoverage.percent, 100);
  assert.deepEqual(pack.coverage.map((c) => c.status), ['covered', 'covered']);
  assert.deepEqual(pack.gaps, []);
  assert.deepEqual(pack.residualUncertainty, []);
  assert.deepEqual(pack.evidence.map((e) => e.id).sort(), ['E-retirement', 'E-supported']);
  assert.ok(pack.evidence.every((e) => e.url.includes('vendor.example.test') && e.quote && e.locator && e.publishedAt));
  assert.deepEqual(pack.ledger.map((l) => [l.round, l.tier, l.action, l.route]), [
    [1, 'tier3', 'collect', 'cheap-volume'], [1, 'tier2', 'verify', 'independent-verify'],
    [2, 'tier3', 'collect', 'cheap-volume'], [2, 'tier2', 'verify', 'independent-verify'],
  ]);
  assert.ok(pack.ledger.every((l) => l.role === l.tier));
  assert.equal(pack.spend.actualUsdKnown, 0.095);
  assert.equal(pack.spend.actualTokensKnown, 2850);
  assert.equal(pack.spend.usdUnknownCalls, 0);
  assert.equal(pack.spend.estimatedUsd, 0.06);
  assert.equal(pack.spend.estimatedTokens, 2400);
});

test('stops immediately when criteria and coverage are already sufficient; no extra wave and unknown usage remains unknown', async () => {
  let collect = 0, verify = 0;
  const collector = async () => { collect += 1; return { evidence: [supported, retirement], usage: { tokens: 123 } }; }; // USD is genuinely unknown
  const verifier = async (request) => { verify += 1; return { verifications: request.evidence.map(accept), gaps: [] }; }; // both USD and tokens unknown
  const pack = await new ResearchController({ task: widgetTask, collector, verifier, policy: actualPolicy(), now: () => NOW }).run();
  assert.equal(collect, 1); assert.equal(verify, 1);
  assert.equal(pack.stopReason, 'sufficient'); assert.equal(pack.rounds, 1);
  assert.equal(pack.ledger.length, 2);
  assert.equal(pack.spend.actualTokensKnown, 123);
  assert.equal(pack.spend.tokensKnownCalls, 1);
  assert.equal(pack.spend.tokensUnknownCalls, 1);
  assert.equal(pack.spend.actualUsdKnown, 0);
  assert.equal(pack.spend.usdKnownCalls, 0);
  assert.equal(pack.spend.usdUnknownCalls, 2);
  assert.equal(pack.spend.chargedUsd, 0.03); // unknown actual conservatively charged at route estimate, never invented as zero
  assert.equal(pack.ledger[0].actualUsd, null);
  assert.equal(pack.ledger[1].actualUsd, null);
  assert.equal(pack.ledger[1].actualTokens, null);
});

test('verified URL evidence is cached across runs and reused with zero paid work', async () => {
  const cache = new EvidenceCache();
  let firstCalls = 0;
  const first = await runResearch({ task: widgetTask, cache, policy: actualPolicy(), now: () => NOW, collector: async () => { firstCalls += 1; return { evidence: [supported, retirement], usage: { usd: 0.02, tokens: 500 } }; }, verifier: async (request) => { firstCalls += 1; return { verifications: request.evidence.map(accept), gaps: [], usage: { usd: 0.03, tokens: 600 } }; } });
  assert.equal(first.status, 'verified'); assert.equal(firstCalls, 2);
  assert.equal(cache.verifiedEvidence().length, 2);
  const triaged = triageResearch({ task: widgetTask, cache, policy: actualPolicy(), now: NOW + 864e5 });
  assert.equal(triaged.needInternet, false);
  assert.equal(triaged.reasons[0].code, 'local-or-cache-evidence-sufficient');
  let secondCalls = 0;
  const second = await runResearch({ task: widgetTask, cache, policy: actualPolicy(), now: () => NOW + 864e5, collector: async () => { secondCalls += 1; return { evidence: [] }; }, verifier: async () => { secondCalls += 1; return { verifications: [] }; } });
  assert.equal(secondCalls, 0);
  assert.equal(second.stopReason, 'no-research-needed');
  assert.equal(second.status, 'verified'); assert.equal(second.sufficient, true);
  assert.equal(second.ledger.length, 0); assert.equal(second.spend.chargedUsd, 0);
  assert.deepEqual(second.evidence.map((e) => e.id).sort(), ['E-retirement', 'E-supported']);
});

test('duplicate URLs/claims are not reverified or gathered twice; exhausted seen queries saturate with an explicit gap', async () => {
  let collect = 0, verify = 0, verifiedIds = [];
  const duplicate = ev('E-dupe-alias', { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'A secondary page repeats the supported claim.', url: 'https://dupe.example.test/status', primary: false, publishedAt: ago(10) });
  const collector = async (brief) => {
    collect += 1;
    if (collect === 1) return { evidence: [duplicate, { ...duplicate, id: 'E-same-url' }, { ...duplicate, id: 'E-same-claim', url: 'https://dupe.example.test/status#again' }], usage: { usd: 0.01, tokens: 200 } };
    throw new Error('collector must not be paid for an already-seen query');
  };
  const verifier = async (request) => {
    verify += 1; verifiedIds = request.evidence.map((e) => e.id);
    return { verifications: request.evidence.map((e) => ({ ...accept(e), authority: 'reputable' })), gaps: [{ claimId: 'C1', reason: 'primary statement still missing', question: 'Find the primary statement.', suggestedRole: 'tier3', queries: [request.task] }], usage: { usd: 0.02, tokens: 300 } };
  };
  const oneClaim = task([widgetClaims[0]], { text: 'WidgetAPI is currently in supported status' });
  const pack = await runResearch({ task: oneClaim, collector, verifier, policy: actualPolicy(), now: () => NOW });
  assert.equal(collect, 1); assert.equal(verify, 1);
  assert.deepEqual(verifiedIds, ['E-dupe-alias']);
  assert.equal(pack.cache.hits, 2);
  assert.ok(pack.cache.duplicateEvidence >= 2);
  assert.equal(pack.stopReason, 'saturated');
  assert.ok(pack.stopDetail.includes('no unseen targeted query'));
  assert.equal(pack.status, 'unresolved'); assert.equal(pack.sufficient, false);
  assert.equal(pack.materialCoverage.covered, 0);
  assert.equal(pack.gaps.length, 1);
  assert.equal(pack.gaps[0].claimId, 'C1');
  assert.ok(pack.residualUncertainty.length >= 1);
  assert.deepEqual(pack.evidence, []);
  assert.equal(pack.ledger.length, 2);
});

test('unavailable collector stops without fabrication and reports the unresolved material gap', async () => {
  let verify = 0;
  const pack = await runResearch({ task: widgetTask, policy: actualPolicy(), now: () => NOW, collector: async () => ({ unavailable: true, error: 'network unavailable' }), verifier: async () => { verify += 1; return { verifications: [] }; } });
  assert.equal(verify, 0);
  assert.equal(pack.stopReason, 'unavailable');
  assert.equal(pack.status, 'unresolved'); assert.equal(pack.sufficient, false);
  assert.equal(pack.materialCoverage.covered, 0); assert.equal(pack.materialCoverage.total, 2);
  assert.deepEqual(pack.evidence, []);
  assert.equal(pack.gaps.length, 2);
  assert.ok(pack.residualUncertainty.every((g) => g.reason && g.question));
  assert.equal(pack.ledger.length, 1);
  assert.equal(pack.ledger[0].actualUsd, null); assert.equal(pack.ledger[0].actualTokens, null);
  assert.equal(pack.spend.usdUnknownCalls, 1);
  assert.equal(pack.spend.chargedUsd, 0.01);
});

test('hard budget ceiling blocks the next Tier3 wave before dispatch and preserves verified progress plus gaps', async () => {
  const collectorEvidence = ev('E-partial', { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'WidgetAPI is supported.', primary: true, url: 'https://vendor.example.test/support' });
  let collect = 0, verify = 0;
  const policy = actualPolicy({ maxBudgetUsd: 0.017 });
  policy.tiers.tier2.routes = [{ id: 'bounded-verify', role: 'tier2', usd: 0.005, tokens: 500, capabilities: ['verify', 'targeted-search'] }];
  const collector = async (brief) => {
    collect += 1;
    if (collect === 1) return { evidence: [collectorEvidence], usage: { usd: 0.01, tokens: 300 } };
    throw new Error('budget-exhausted collector must not be called');
  };
  const verifier = async (request) => {
    verify += 1;
    assert.equal(request.round, 1);
    return { verifications: [accept(collectorEvidence)], gaps: [{ claimId: 'C2', reason: 'retirement date not yet verified', question: 'What is the official retirement date?', suggestedRole: 'tier3', queries: ['site:vendor.example.test WidgetAPI official retirement date'] }], usage: { usd: 0.005, tokens: 200 } };
  };
  const pack = await runResearch({ task: widgetTask, collector, verifier, policy, now: () => NOW });
  assert.equal(collect, 1); assert.equal(verify, 1);
  assert.equal(pack.stopReason, 'budget-ceiling');
  assert.ok(pack.stopDetail.includes('exceeds ceiling'));
  assert.equal(pack.status, 'partial'); assert.equal(pack.sufficient, false);
  assert.equal(pack.rounds, 1);
  assert.equal(pack.materialCoverage.covered, 1); assert.equal(pack.materialCoverage.total, 2);
  assert.deepEqual(pack.evidence.map((e) => e.id), ['E-partial']);
  assert.equal(pack.gaps.length, 1); assert.equal(pack.gaps[0].claimId, 'C2');
  assert.deepEqual(pack.residualUncertainty.map((g) => g.claimId), ['C2']);
  assert.equal(pack.ledger.length, 2);
  assert.equal(pack.ledger[0].tier, 'tier3'); assert.equal(pack.ledger[1].tier, 'tier2');
  assert.equal(pack.spend.chargedUsd, 0.015);
});

test('round ceiling stops iteration with remaining material gaps', async () => {
  let collect = 0, verify = 0;
  const collector = async () => { collect += 1; return { evidence: [ev(`E-r${collect}`, { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'Secondary status report.', primary: false, publishedAt: ago(5) })], usage: { usd: 0.01, tokens: 100 } }; };
  const verifier = async (request) => { verify += 1; return { verifications: request.evidence.map((e) => ({ ...accept(e), authority: 'reputable' })), gaps: [{ claimId: 'C1', reason: 'still secondary', question: 'Find primary status source', suggestedRole: 'tier3', queries: [`primary status source round ${verify + 1}`] }], usage: { usd: 0.02, tokens: 100 } }; };
  const pack = await runResearch({ task: task([widgetClaims[0]], { text: 'WidgetAPI is currently in supported status' }), collector, verifier, policy: actualPolicy({ maxRounds: 1 }), now: () => NOW });
  assert.equal(collect, 1); assert.equal(verify, 1);
  assert.equal(pack.stopReason, 'round-ceiling');
  assert.equal(pack.sufficient, false); assert.equal(pack.status, 'unresolved');
  assert.equal(pack.gaps.length, 1); assert.equal(pack.gaps[0].claimId, 'C1');
  assert.equal(pack.rounds, 1); assert.equal(pack.ledger.length, 2);
});

test('Tier2 may add only material-gap-targeted deeper-search evidence; untargeted bulk finds are rejected and targeted finds wait for independent verification', async () => {
  const secondary = ev('E-secondary', { claimIds: ['C2'], claim: 'The official WidgetAPI retirement date is 2027-06-30', value: '2026-12-31', quote: 'Secondary notice gives an outdated retirement date.', primary: false, url: 'https://secondary.example.test/retirement', authority: 'reputable' });
  const targeted = ev('E-deeper', { claimIds: ['C2'], claim: 'The official WidgetAPI retirement date is 2027-06-30', value: '2027-06-30', quote: 'The official retirement date is June 30, 2027.', url: 'https://vendor.example.test/retirement-targeted', primary: true, forGapId: 'G-C2' });
  const bulk = ev('E-bulk-unrequested', { claimIds: ['C1'], claim: 'WidgetAPI is currently in supported status', value: 'supported', quote: 'Bulk refetch unrelated to the gap.', url: 'https://other.example.test/bulk', primary: false });
  let collect = 0; const verifyActions = [];
  const collector = async () => { collect += 1; return { evidence: [secondary], usage: { usd: 0.01, tokens: 100 } }; };
  const verifier = async (request) => {
    verifyActions.push(request.action);
    if (verifyActions.length === 1) {
      assert.deepEqual(request.evidence.map((e) => e.id), ['E-secondary']);
      assert.deepEqual(request.targetedGaps, []);
      return { verifications: [{ ...accept(secondary), authority: 'reputable' }], gaps: [
        { id: 'G-C2', claimId: 'C2', reason: 'missing counterevidence and exact primary retirement notice', question: 'Check the primary retirement notice', suggestedRole: 'tier2', queries: ['targeted retirement primary notice'], missingCounterevidence: ['retirement notice date line'] },
      ], newEvidence: [targeted, bulk], usage: { usd: 0.02, tokens: 200 } };
    }
    if (verifyActions.length === 2) {
      assert.equal(request.action, 'verify', 'targeted Tier2 evidence arrives pending, never pre-accepted');
      assert.deepEqual(request.evidence.map((e) => e.id), ['E-deeper']);
      assert.deepEqual(request.targetedGaps.map((g) => g.claimId), ['C2']);
      return { verifications: [accept(targeted)], gaps: [], usage: { usd: 0.02, tokens: 200 } };
    }
    assert.fail('must stop after sufficient evidence; no further calls');
  };
  const oneClaim = task([widgetClaims[1]], { text: 'What is the official WidgetAPI retirement date? Give primary sources.' });
  const pack = await runResearch({ task: oneClaim, collector, verifier, policy: actualPolicy(), now: () => NOW });
  assert.equal(collect, 1);
  assert.deepEqual(verifyActions, ['verify', 'verify']);
  assert.equal(pack.stopReason, 'sufficient'); assert.equal(pack.status, 'verified');
  assert.deepEqual(pack.evidence.map((e) => e.id), ['E-deeper']);
  assert.ok(pack.cache.invalidEvidence.includes('tier2-untargeted-evidence'));
  assert.equal(pack.ledger.filter((l) => l.action === 'verify').length, 2);
  assert.equal(pack.ledger.filter((l) => l.tier === 'tier3').length, 1);
  assert.equal(pack.ledger.filter((l) => l.tier === 'tier2').every((l) => l.role === 'tier2'), true);
});

test('tier policy rejects mislabelled routes and enforces cheap Tier3 collection / independent Tier2 verification roles', () => {
  assert.throws(() => new ResearchController({ task: widgetTask, policy: { tiers: { tier3: { routes: [{ id: 'wrong', role: 'tier2', usd: 0 }] } } } }), /Research route role violation/);
  assert.throws(() => new ResearchController({ task: widgetTask, policy: { tiers: { tier2: { routes: [{ id: 'wrong', role: 'tier3', usd: 0 }] } } } }), /Research route role violation/);
  const c = new ResearchController({ task: widgetTask, policy: actualPolicy(), now: () => NOW });
  assert.equal(c.routeFor('tier3', 'extract').id, 'cheap-volume', 'cheapest capable route, not the cheapest incapable route or overqualified expensive one');
  assert.equal(c.routeFor('tier2', 'verify').id, 'independent-verify');
  assert.equal(c.routeFor('tier3', 'extract').role, 'tier3');
  assert.equal(c.routeFor('tier2', 'targeted-search').role, 'tier2');
});

test('authority/freshness/support/conflict checks cannot be bypassed by a primary-looking assertion on a secondary or stale record', () => {
  const stale = ev('E-stale', { claim: 'WidgetAPI is currently in supported status', value: 'supported', primary: false, publishedAt: ago(400) });
  const forged = verifyEvidence(stale, { ...accept(stale), authority: 'primary', freshness: 'current' }, { minAuthority: 'primary', minPrimarySources: 1, maxAgeDays: 60 }, NOW);
  assert.equal(forged.accepted, false);
  assert.ok(forged.reasons.some((r) => r.startsWith('authority:')));
  assert.ok(forged.reasons.some((r) => r.startsWith('stale:')));
  const noQuote = verifyEvidence({ ...supported, quote: '' }, accept(supported), { minAuthority: 'primary', maxAgeDays: 60 }, NOW);
  assert.equal(noQuote.accepted, false);
  assert.ok(noQuote.reasons.includes('schema:quote'));
  const conflict = verifyEvidence(supported, { ...accept(supported), conflict: true, missingCounterevidence: ['counterexample'] }, { minAuthority: 'primary', maxAgeDays: 60 }, NOW);
  assert.equal(conflict.accepted, false);
  assert.ok(conflict.reasons.includes('conflict'));
  assert.ok(conflict.reasons.includes('missing-counterevidence'));
});

test('lake dispatch runs automatic triage before worker routing and books verified research usage on the real item', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-research-lake-'));
  try {
    const adapter = fileURLToPath(new URL('./research-adapter-fixture.mjs', import.meta.url));
    const policy = { workers: {}, maxUsd: 10, research: { enabled: true, adapter, policy: { maxRounds: 3, maxBudgetUsd: 1 } } };
    const lake = new Lake({ stateDir: path.join(dir, 'state', 'lake'), ledgerDir: path.join(dir, 'ledger', 'lake'), now: () => NOW, policy });
    const raw = 'What is the current official support status of WidgetAPI? What is the official retirement date of WidgetAPI?';
    lake.submit({ text: raw, source: 'human', dedupeKey: 'research-integration' });
    const runner = new LakeRunner({ lake, workers: {}, env: { HARNESS_LAKE_AUTOSTART: '0' } });
    assert.equal(runner.researchConfigured(policy), true);
    const result = await runner.runOnce({ worker: 'lake-resident', policy });
    assert.equal(result.spawned, 0, 'configured research adapter runs in-process; no unauthenticated child CLI is launched');
    assert.equal(result.handled.length, 2);
    assert.equal(result.report.items.completed, 2);
    const items = [...lake.snapshot({ policy }).items.values()];
    for (const item of items) {
      assert.equal(item.status, 'completed');
      assert.equal(item.history.length, 1);
      assert.equal(item.history[0].outcome, 'accepted');
      assert.equal(item.history[0].actualUsd, 0.052);
      assert.equal(item.history[0].actualTokens, 1600);
      assert.match(item.evidence[0].text, /Research verified 1\/1 material claims/);
    }
    const evidenceText = items.map((item) => item.evidence[0].text).join('\n');
    assert.match(evidenceText, /https:\/\/vendor\.example\.test\/widgetapi\/retirement-notice/);
    assert.match(evidenceText, /end of support and is retired on June 30, 2027/);
    assert.match(evidenceText, /https:\/\/vendor\.example\.test\/widgetapi\/support/);
    const cache = JSON.parse(fs.readFileSync(path.join(dir, 'state', 'research', 'cache.json'), 'utf8'));
    assert.equal(Object.keys(cache.urls).length, 2);
    assert.equal(Object.keys(cache.queries).length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('official ctx.web bridge uses only search/fetch contracts and preserves returned source metadata', async () => {
  const requests = [];
  const service = {
    async search(request) { requests.push(['search', request]); return { content: null, truncated: false, sources: [{ url: 'https://example.test/doc', title: 'Doc', snippet: 'Excerpt', publishedAt: '2024-10-07T00:00:00Z', ignoredExtra: 'not copied' }] }; },
    async fetch(request) { requests.push(['fetch', request]); return { url: request.url, statusCode: 200, body: { kind: 'html', content: '<main>Source body</main>' }, truncated: false }; },
    registerSearchProvider() { throw new Error('transport must never register providers'); },
    registerFetchProvider() { throw new Error('transport must never register providers'); },
    async listProviders() { throw new Error('transport must never enumerate providers'); },
  };
  const transport = createHostWebTransport(service, { llmProvider: 'route-from-request', maxResults: 3 });
  assert.equal(transport.service, 'dsh.host.web');
  assert.deepEqual(await transport.search('official release date'), { content: null, truncated: false, sources: [{ url: 'https://example.test/doc', title: 'Doc', snippet: 'Excerpt', summary: null, publishedAt: '2024-10-07T00:00:00Z' }] });
  assert.deepEqual(await transport.fetch('https://example.test/doc'), { url: 'https://example.test/doc', statusCode: 200, bodyKind: 'html', content: '<main>Source body</main>', truncated: false });
  assert.deepEqual(requests, [['search', { query: 'official release date', maxResults: 3, llmProvider: 'route-from-request' }], ['fetch', { url: 'https://example.test/doc' }]]);
  assert.throws(() => createHostWebTransport({}), /official in-process Host web service/);
  await assert.rejects(() => transport.fetch('https://example.test/doc').then(() => createHostWebTransport({ search: async () => ({}), fetch: async () => ({ nope: true }) }).fetch('https://example.test/doc')), /unexpected result shape/);
});
