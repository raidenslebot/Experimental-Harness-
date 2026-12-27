import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { WorkLedger, safeWorkProjection, workText } from '../lead/work.mjs';
import { ROOT } from '../core/util.mjs';
import { Lake } from '../lead/lake.mjs';
import { LakeRunner } from '../lead/lake-runner.mjs';

const closed = (child) => new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
test('dispatch alone is QUEUED, never started/running/Working', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-q-'));
  try {
    const ledger = new WorkLedger({ dir }); ledger.dispatch({ workId: 'W-1', owner: 'manager-a', title: 'Inspect a fix', by: 'root', at: 1000 });
    const p = safeWorkProjection({ dir, repos: [], now: 2000 }), w = p.works[0];
    assert.equal(w.state, 'queued'); assert.equal(w.started, false); assert.equal(w.running, false); assert.equal(w.verified, false); assert.equal(w.pid, null); assert.match(w.display, /QUEUED.*not started/);
    assert.equal(p.truth, 'QUEUED_ONLY'); assert.equal(workText(p).includes('Working'), false);
    assert.equal(p.counts.running, 0); assert.equal(p.counts.completed, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a real live OS process changes the receipt to RUNNING with its PID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-run-')), ledger = new WorkLedger({ dir });
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 20000)'], { stdio: 'ignore', windowsHide: true });
  try {
    ledger.dispatch({ workId: 'W-run', owner: 'worker-a', title: 'Long test', at: 1 });
    ledger.spawned({ workId: 'W-run', pid: child.pid, startedAt: Date.now(), at: 2, runDir: dir });
    const w = safeWorkProjection({ dir, repos: [], now: 3 }).works[0];
    assert.equal(w.state, 'running'); assert.equal(w.running, true); assert.equal(w.started, true); assert.equal(w.verified, false); assert.equal(w.pid, child.pid); assert.equal(w.pidAlive, true); assert.equal(w.display, `RUNNING — PID ${child.pid}`);
  } finally { child.kill(); await closed(child).catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('done marker good plus clean exit is COMPLETED verified', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-ok-')), runDir = path.join(dir, 'run'), ledger = new WorkLedger({ dir }); fs.mkdirSync(runDir, { recursive: true });
  const script = `require('fs').writeFileSync(require('path').join(process.argv[1],'done.json'),JSON.stringify({status:'done',ok:true,exitCode:0,tests:{passed:7,failed:0}}))`;
  const child = spawn(process.execPath, ['-e', script, runDir], { stdio: 'ignore', windowsHide: true });
  try {
    ledger.dispatch({ workId: 'W-ok', owner: 'worker-ok', title: 'Run tests', at: 1 }); ledger.spawned({ workId: 'W-ok', pid: child.pid, at: 2, runDir });
    const end = await closed(child); assert.equal(end.code, 0); ledger.recordExit({ workId: 'W-ok', pid: child.pid, exitCode: end.code, at: 3 });
    const p = safeWorkProjection({ dir, repos: [], now: 4 }), w = p.works[0];
    assert.equal(w.state, 'completed'); assert.equal(w.completed, true); assert.equal(w.verified, true); assert.equal(w.running, false); assert.equal(w.display, 'COMPLETED — verified'); assert.equal(w.evidence.doneMarker.good, true); assert.equal(w.evidence.doneMarker.tests.passed, 7);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('failed exit and bad test outcome are FAILED; missing terminal proof is UNVERIFIED', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-fail-')), ledger = new WorkLedger({ dir });
  const child = spawn(process.execPath, ['-e', 'process.exit(3)'], { stdio: 'ignore', windowsHide: true });
  try {
    ledger.dispatch({ workId: 'W-fail', owner: 'worker-f', title: 'Bad run', at: 1 }); ledger.spawned({ workId: 'W-fail', pid: child.pid, at: 2 }); const end = await closed(child); assert.equal(end.code, 3); ledger.recordExit({ workId: 'W-fail', pid: child.pid, exitCode: end.code, at: 3 });
    ledger.dispatch({ workId: 'W-unknown', owner: 'worker-u', title: 'No proof', at: 1 }); ledger.spawned({ workId: 'W-unknown', pid: 999999, at: 2 });
    const p = safeWorkProjection({ dir, repos: [], now: 4 }), fail = p.works.find((w) => w.workId === 'W-fail'), unknown = p.works.find((w) => w.workId === 'W-unknown');
    assert.equal(fail.state, 'failed'); assert.equal(fail.failed, true); assert.equal(fail.verified, false); assert.match(fail.display, /^FAILED/);
    assert.equal(unknown.state, 'unverified'); assert.equal(unknown.unverified, true); assert.equal(unknown.running, false); assert.equal(unknown.verified, false); assert.match(unknown.display, /^UNVERIFIED/);
    assert.equal(p.counts.failed, 1); assert.equal(p.counts.unverified, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('safe projection also reports real repository HEAD and never marks empty receipts as progress', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-git-'));
  try {
    const empty = safeWorkProjection({ dir, repos: [] }); assert.equal(empty.truth, 'UNVERIFIED'); assert.equal(empty.works.length, 0);
    const git = path.join(dir, 'repo'); fs.mkdirSync(git); const run = (...a) => { const r = spawnSync('git', a, { cwd: git, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, r.stderr); };
    run('init', '-q'); run('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '--allow-empty', '-m', 'one');
    const p = safeWorkProjection({ dir, repos: [git] }), repo = p.repositories[0];
    assert.equal(repo.verified, true); assert.match(repo.head, /^[0-9a-f]{40}$/); assert.ok(repo.committedAt); assert.match(workText(p), /UNVERIFIED — no work receipts observed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('real Lake lease -> spawned worker PID -> actual worker result is witnessed in work receipts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-work-lake-')), stateRoot = path.join(dir, 'state'), lakeState = path.join(stateRoot, 'lake'), lakeLedger = path.join(dir, 'ledger', 'lake'); fs.mkdirSync(lakeLedger, { recursive: true });
  try {
    const fixture = path.join(ROOT, '.harness', 'tests', 'lake-worker-fixture.mjs'), policy = { version: 1, rootTier1: 'root', owners: { core: { name: 'observed-worker', role: 'tier3-worker', workspace: 'root' } }, workers: { 'observed-worker': { command: process.execPath, args: [fixture], timeoutMs: 10000, env: { LAKE_PROOF_LOG: path.join(dir, 'log.jsonl'), LAKE_PROOF_ARTIFACT: path.join(dir, 'artifact.txt') } } } };
    fs.writeFileSync(path.join(lakeLedger, 'policy.json'), JSON.stringify(policy)); const lake = new Lake({ stateDir: lakeState, ledgerDir: lakeLedger });
    lake.submit({ text: 'Produce a receipt for this real worker run [domain:core]', source: 'test', dedupeKey: 'work-receipt' });
    const runner = new LakeRunner({ lake, workers: policy.workers, env: { ...process.env, HARNESS_LAKE_AUTOSTART: '0' } }); const result = await runner.runOnce({ worker: 'receipt-runner' });
    assert.equal(result.handled.length, 1); assert.equal(result.report.items.completed, 1);
    const p = new WorkLedger({ dir: path.join(stateRoot, 'work') }).status(), w = p.works[0];
    assert.equal(w.workId, 'lake:W-000001-01:attempt-1'); assert.equal(w.state, 'completed'); assert.equal(w.verified, true); assert.equal(w.pidAlive, false); assert.equal(w.evidence.toolResult.ok, true); assert.equal(w.evidence.doneMarker.present, false); assert.match(w.title, /^Lake observed-worker work/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
