import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordOutcome, outcomesFile, readOutcomes } from '../lead/economy.mjs';
import { recordAdjudication, buildEffectiveReport, readAdjudications, effectiveOutcomeView } from '../lead/economy-adjudicate.mjs';

test('manager downgrade then Tier1 upgrade are append-only, cited, idempotent and update effective quality/tokens', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-adjudicate-'));
  try {
    const row = await recordOutcome({ task: 'dsh-test/delivered-widget', tier: 3, provider: 'p', model: 'm', result: 'accepted', verdict: 'accepted', observedSession: 'session-one', telemetrySource: 'dsh-session-log', calls: 2, inputTokens: 10, cacheReadTokens: 20, cacheWriteTokens: 0, outputTokens: 3, attributionKey: 'dsh-session:session-one', evidence: ['git-commit-only'] }, { state: dir, at: 100, priceList: [] });
    const before = fs.readFileSync(outcomesFile(dir));
    const down = recordAdjudication({ targetRowId: row.id, verdict: 'inconclusive', actorRole: 'manager', actor: 'agnostic-lead', reason: 'Git commit alone does not prove accepted quality; no explicit adjudication recorded.', citation: 'agent-lead-message:2026-12-26:do-not-auto-accept-git-commit' }, { state: dir, at: 200 });
    assert.equal(down.record.fromVerdict, 'accepted'); assert.equal(down.record.toVerdict, 'inconclusive'); assert.equal(down.duplicate, false);
    assert.equal(readAdjudications(dir).length, 1); assert.deepEqual(fs.readFileSync(outcomesFile(dir)), before);
    const repeat = recordAdjudication({ targetRowId: row.id, verdict: 'inconclusive', actorRole: 'manager', actor: 'agnostic-lead', reason: 'Git commit alone does not prove accepted quality; no explicit adjudication recorded.', citation: 'agent-lead-message:2026-12-26:do-not-auto-accept-git-commit' }, { state: dir, at: 201 });
    assert.equal(repeat.duplicate, true); assert.equal(readAdjudications(dir).length, 1);
    let report = buildEffectiveReport({ state: dir, at: 210 }); assert.equal(report.effective.acceptedOutcomes, 0); assert.equal(report.byEffectiveVerdict.inconclusive.outcomes, 1); assert.equal(report.effective.costPerAcceptedUsd, null); assert.equal(report.effective.usdUnknownRows, 1);
    const up = recordAdjudication({ targetRowId: row.id, verdict: 'accepted', actorRole: 'tier1', actor: 'root-tier1', reason: 'Manager explicitly accepted the delivered artifact after reviewing tests and installed result.', citation: 'manager-record:acceptance:test-001', score: 95 }, { state: dir, at: 300 });
    assert.equal(up.record.fromVerdict, 'inconclusive'); assert.equal(up.record.previousAdjudicationId, down.record.id);
    report = buildEffectiveReport({ state: dir, at: 310 }); assert.equal(report.effective.acceptedOutcomes, 1); assert.equal(report.effective.acceptedWithExplicitScore, 1); assert.equal(report.effective.meanAcceptedQuality, 95); assert.equal(report.effective.totalTokens, 33); assert.equal(report.effective.tokensPerAccepted, 33); assert.equal(report.effective.usdUnknownAcceptedOutcomes, 1); assert.equal(report.effective.knownUsdAccepted, null); assert.equal(report.byEffectiveVerdict.inconclusive, undefined);
    assert.equal(readOutcomes(dir).length, 1); assert.equal(readAdjudications(dir).length, 2); assert.equal(fs.readFileSync(outcomesFile(dir)).equals(before), true);
    assert.equal(effectiveOutcomeView(readOutcomes(dir), readAdjudications(dir))[0].adjudication.id, up.record.id);
    assert.throws(() => recordAdjudication({ targetRowId: row.id, verdict: 'accepted', actorRole: 'worker', actor: 'worker', reason: 'self', citation: 'self' }, { state: dir }), /actorRole must be tier1 or manager/);
    assert.throws(() => recordAdjudication({ targetRowId: row.id, verdict: 'rejected', actorRole: 'tier1', actor: 'root', reason: '', citation: 'c' }, { state: dir }), /reason is required/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
