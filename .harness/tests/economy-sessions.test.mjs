import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodeZstdFrames, readDshSession, runSessionAttribution } from '../lead/economy-sessions.mjs';
import { readOutcomes, summarize } from '../lead/economy.mjs';

const usage = (input, cache, output) => ({ inputTokens: input, cacheReadTokens: cache, cacheWriteTokens: 0, outputTokens: output, totalTokens: input + cache + output });
function sessionLog(home, id, records) {
  const file = path.join(home, 'sessions', '--test-workspace--', id, 'session.v4.jsonl.zstd');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Real DSH appends independently compressed frames; one frame per record.
  fs.writeFileSync(file, Buffer.concat(records.map((record) => zlib.zstdCompressSync(Buffer.from(JSON.stringify(record) + '\n')))));
  return file;
}
const base = (id, depth, parent, label) => [
  { type: 'session', id, createdAt: 100, cwd: 'C:/test', parentSession: parent, origin: depth ? 'subagent' : undefined, delegationDepth: depth },
  ...(label ? [{ type: 'subagent/descriptor', data: { label } }] : []),
  { type: 'model/selection', data: { provider: 'provider-a', model: 'model-a' } },
];
const assistant = (seq, time, input, cache, output) => ({ type: 'assistant/message', seq, time, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Committed and verified.' }] }, usage: usage(input, cache, output) } });
const end = (seq, time) => ({ type: 'turn/end', seq, time, data: { turn: 1 } });

test('decodes concatenated real-format zstd frames and counts all numeric usage call records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-session-decode-'));
  try {
    const file = sessionLog(dir, 's-decode', [
      ...base('s-decode', 1, 'root', 'Decode fixture'),
      assistant(1, 1000, 10, 20, 3),
      { type: 'compaction/summary', seq: 2, time: 1001, data: { usage: usage(5, 7, 2) } },
      end(3, 1002),
    ]);
    const decoded = decodeZstdFrames(fs.readFileSync(file));
    assert.ok(decoded.frames >= 4);
    assert.equal(decoded.text.split('\n').filter(Boolean).length, 6);
    const session = readDshSession(file, { since: 1000 });
    assert.deepEqual(session.usage, { calls: 2, inputTokens: 15, cacheReadTokens: 27, cacheWriteTokens: 0, outputTokens: 5, totalTokens: 47 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('books terminal worker outcomes once with real buckets; root unallocated, active pending, inconclusive not accepted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-session-attribute-')), home = path.join(dir, 'home'), state = path.join(dir, 'state');
  try {
    sessionLog(home, 's-root', [...base('s-root', 0, null, null), assistant(1, 1000, 100, 1000, 10), end(2, 1001)]);
    const accepted = 's-accepted';
    const acceptFile = sessionLog(home, accepted, [
      ...base(accepted, 1, 's-root', 'Install verified widget'),
      assistant(1, 1000, 10, 20, 3),
      { type: 'tool/call', seq: 2, time: 1001, data: { name: 'pwsh', arguments: JSON.stringify({ command: 'git commit -m verified' }) } },
      end(3, 1002),
    ]);
    // The report must actually confirm the committed result; test fixture text is set accordingly.
    let text = fs.readFileSync(acceptFile, 'utf8'); // frames are compressed; rewrite candidate simply with an accepted report frame
    fs.rmSync(path.dirname(acceptFile), { recursive: true, force: true });
    sessionLog(home, accepted, [
      ...base(accepted, 1, 's-root', 'Install verified widget'),
      assistant(1, 1000, 10, 20, 3),
      { type: 'tool/call', seq: 2, time: 1001, data: { name: 'pwsh', arguments: JSON.stringify({ command: 'node --test && git commit -m verified' }) } },
      end(3, 1002),
    ]);
    sessionLog(home, 's-inconclusive', [...base('s-inconclusive', 1, 's-root', 'Investigate unclear widget'), { type: 'assistant/message', seq: 1, time: 1000, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Report delivered; no decision yet.' }] }, usage: usage(7, 8, 9) } }, end(2, 1001)]);
    sessionLog(home, 's-active', [...base('s-active', 1, 's-root', 'Still building gadget'), { type: 'assistant/message', seq: 1, time: 1000, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Working.' }] }, usage: usage(11, 12, 13) } }]);
    const options = { state, home, since: 0, now: 2000, period: '2026-12-26', priceList: [] };
    const first = await runSessionAttribution(options);
    assert.equal(first.bookedNow.length, 2);
    assert.equal(first.exportData.counts.observedSessions, 4);
    assert.equal(first.exportData.counts.newBookedSessions, 2);
    assert.equal(first.exportData.counts.unallocatedSessions, 1);
    assert.equal(first.exportData.counts.pendingSessions, 1);
    assert.deepEqual(first.exportData.totals.observed, { calls: 4, inputTokens: 128, cacheReadTokens: 1040, cacheWriteTokens: 0, outputTokens: 35, totalTokens: 1203 });
    assert.equal(first.exportData.totals.unallocatedRootManager.totalTokens, 1110);
    assert.equal(first.exportData.totals.pendingActiveWorkers.totalTokens, 36);
    assert.equal(first.exportData.totals.newlyBooked.totalTokens, 57);
    const rows = readOutcomes(state);
    assert.equal(rows.length, 2);
    const ok = rows.find((row) => row.session === accepted), unsure = rows.find((row) => row.session === 's-inconclusive');
    assert.equal(ok.result, 'rejected'); assert.equal(ok.verdict, 'inconclusive'); assert.equal(ok.source, 'dsh-session-log'); assert.equal(ok.usd, null);
    assert.deepEqual(ok.usage, { calls: 1, inputTokens: 10, cacheReadTokens: 20, cacheWriteTokens: 0, outputTokens: 3, reasoningTokens: 0, totalTokens: 33 });
    assert.equal(unsure.result, 'rejected'); assert.equal(unsure.verdict, 'inconclusive'); assert.equal(unsure.usd, null);
    assert.equal(first.exportData.economics.newlyAcceptedRows, 0);
    assert.equal(first.exportData.economics.newlyAcceptedRowsWithKnownUsd, 0);
    assert.equal(first.exportData.economics.costPerAcceptedUsd, null);
    assert.equal(first.exportData.economics.newTokensPerAccepted, null);
    assert.equal(first.exportData.economics.newAverageAcceptedRowTokens, null);
    assert.equal(first.exportData.economics.ledgerAcceptedRows, 0);
    assert.equal(first.exportData.economics.ledgerTokensPerAccepted, null);
    assert.equal(JSON.stringify(first.exportData).includes('Committed and verified'), false, 'export never carries message text');
    assert.equal(summarize(rows).totals.accepted, 0);
    assert.equal(summarize(rows).totals.tokens, 57);
    const second = await runSessionAttribution(options);
    assert.equal(second.bookedNow.length, 0, 'idempotent: no second booking for the same session');
    assert.equal(readOutcomes(state).length, 2);
    assert.equal(second.exportData.counts.newBookedSessions, 2);
    assert.equal(second.exportData.economics.newlyAcceptedRows, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
