import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { norm, within, pidAlive, readJson, writeJsonAtomic } from '../core/util.mjs';
import { mainRootFor, pathsFor, sameLocation, acquireTimerLock, heartbeatTimerLock, releaseTimerLock } from '../core/state.mjs';

// Canonicalize the temp root: on this Windows box os.tmpdir() is the 8.3 short
// name (ADMINI~1) while git writes worktree paths in long form; both name the same dir.
const BASE = path.join(fs.realpathSync.native(os.tmpdir()), 'frame-unit');
fs.mkdirSync(BASE, { recursive: true });
const tmp = fs.mkdtempSync(path.join(BASE, 'state-'));
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });

const main = path.join(tmp, 'main');
const wt = path.join(tmp, 'wt');
const cfg = path.join(tmp, 'cfg');
const lockDir = path.join(tmp, 'locks');
fs.mkdirSync(main, { recursive: true });
fs.mkdirSync(lockDir, { recursive: true });
fs.writeFileSync(path.join(main, 'a.txt'), 'hello\n');

const gitOk = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true }).status === 0;
let setup = null;
if (gitOk) {
  const run = (args) => spawnSync('git', args, { cwd: main, encoding: 'utf8', windowsHide: true });
  setup = {
    init: run(['init']),
    add: run(['add', 'a.txt']),
    commit: run(['-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-m', 'x']),
    worktree: spawnSync('git', ['-C', main, 'worktree', 'add', wt, '-b', 'wtb'], { encoding: 'utf8', windowsHide: true }),
  };
}

test('mainRootFor resolves a worktree and its main repo to the same root', { skip: gitOk ? false : 'git unavailable' }, () => {
  assert.equal(setup.init.status, 0, setup.init.stderr);
  assert.equal(setup.add.status, 0, setup.add.stderr);
  assert.equal(setup.commit.status, 0, `${setup.commit.stdout}\n${setup.commit.stderr}`);
  assert.equal(setup.worktree.status, 0, `${setup.worktree.stdout}\n${setup.worktree.stderr}`);
  assert.ok(fs.existsSync(wt), 'worktree directory exists');
  const mainRoot = mainRootFor(main);
  const wtRoot = mainRootFor(wt);
  assert.equal(norm(mainRoot), norm(wtRoot));
  assert.equal(norm(mainRoot), norm(main));
  assert.equal(sameLocation(mainRoot, wtRoot), true);
});

test('pathsFor: harness dirs when .harness exists, else .opencode/frame; user dir under XDG_CONFIG_HOME', () => {
  const env = { XDG_CONFIG_HOME: cfg };
  const p0 = pathsFor({ dir: main, env });
  assert.equal(p0.mainRoot, mainRootFor(main));
  assert.equal(p0.hasHarness, false);
  assert.equal(norm(p0.frameDir), norm(path.join(main, '.opencode/frame')));
  assert.equal(norm(p0.outDir), norm(path.join(main, '.opencode/frame/out')));
  assert.equal(norm(p0.userDir), norm(path.join(cfg, 'opencode/frame')));
  assert.ok(within(p0.frameDir, path.join(main, '.opencode/frame')));
  const harness = path.join(main, '.harness');
  fs.mkdirSync(harness, { recursive: true });
  try {
    const p1 = pathsFor({ dir: main, env });
    assert.equal(p1.hasHarness, true);
    assert.equal(norm(p1.frameDir), norm(path.join(main, '.harness/state/frame')));
    assert.equal(norm(p1.outDir), norm(path.join(main, '.harness/state/out')));
    assert.equal(norm(p1.userDir), norm(path.join(cfg, 'opencode/frame')));
    assert.equal(norm(p1.beginningsDir), norm(path.join(cfg, 'opencode/frame/beginnings')));
    assert.equal(norm(p1.logDir), norm(path.join(cfg, 'opencode/frame/log')));
    assert.equal(norm(p1.logFile), norm(path.join(cfg, 'opencode/frame/log/plugin.jsonl')));
    assert.equal(norm(p1.memoFile), norm(path.join(cfg, 'opencode/frame/memories.json')));
    assert.equal(norm(p1.lockFile), norm(path.join(cfg, 'opencode/frame/timer.lock')));
    assert.equal(norm(p1.moneyFile), norm(path.join(cfg, 'opencode/harness-money.json')));
    assert.ok(within(p1.frameDir, path.join(main, '.harness')));
    assert.ok(within(p1.outDir, path.join(main, '.harness/state/out')));
  } finally {
    fs.rmSync(harness, { recursive: true, force: true });
  }
});

test('sameLocation equal for same dir with different slashes/case', () => {
  const slashes = main.replace(/\\/g, '/');
  assert.equal(sameLocation(main, slashes), true);
  assert.equal(sameLocation(main, main + path.sep), true);
  if (process.platform === 'win32') assert.equal(sameLocation(main, slashes.toUpperCase()), true);
  assert.equal(sameLocation(main, wt), false);
});

test('acquireTimerLock: first call ok:true; second call with same pid refused (heldBy)', () => {
  const lockFile = path.join(lockDir, 'same-pid.lock');
  const first = acquireTimerLock(lockFile, { pid: process.pid, at: Date.now() });
  assert.equal(first.ok, true);
  assert.equal(first.pid, process.pid);
  assert.ok(first.token);
  const second = acquireTimerLock(lockFile, { pid: process.pid, at: Date.now() });
  assert.equal(second.ok, false);
  assert.ok(second.heldBy);
  assert.equal(second.heldBy.pid, process.pid);
  assert.equal(second.heldBy.token, first.token);
});

test('acquireTimerLock: stale lock (dead pid at 0, old at, or future caller at) is acquired', () => {
  assert.equal(pidAlive(999999), false);
  const lockDead = path.join(lockDir, 'stale-dead.lock');
  writeJsonAtomic(lockDead, { pid: 999999, at: 0, token: 'old' });
  const r1 = acquireTimerLock(lockDead, { pid: process.pid, at: Date.now() });
  assert.equal(r1.ok, true);
  assert.equal(r1.pid, process.pid);

  const now = Date.now();
  const lockOld = path.join(lockDir, 'stale-old.lock');
  writeJsonAtomic(lockOld, { pid: process.pid, at: now - 120000, token: 'old' });
  const r2 = acquireTimerLock(lockOld, { pid: process.pid + 1, at: now });
  assert.equal(r2.ok, true);
  assert.equal(r2.pid, process.pid + 1);

  const lockFuture = path.join(lockDir, 'stale-future.lock');
  writeJsonAtomic(lockFuture, { pid: process.pid, at: now, token: 'old' });
  const r3 = acquireTimerLock(lockFuture, { pid: process.pid + 1, at: now + 120000 });
  assert.equal(r3.ok, true);
});

test('acquireTimerLock: fresh lock held by another live pid (process.pid) is refused with heldBy', () => {
  const lockFile = path.join(lockDir, 'fresh-live.lock');
  const now = Date.now();
  writeJsonAtomic(lockFile, { pid: process.pid, at: now, token: 'holder-token' });
  const r = acquireTimerLock(lockFile, { pid: process.pid + 1, at: now });
  assert.equal(r.ok, false);
  assert.ok(r.heldBy);
  assert.equal(r.heldBy.pid, process.pid);
  assert.equal(r.heldBy.token, 'holder-token');
  const onDisk = readJson(lockFile, null);
  assert.equal(onDisk.token, 'holder-token');
  assert.equal(onDisk.pid, process.pid);
});

test('heartbeatTimerLock true for owner token, false after release; releaseTimerLock frees for re-acquire', () => {
  const lockFile = path.join(lockDir, 'heartbeat.lock');
  const now = Date.now();
  const got = acquireTimerLock(lockFile, { pid: process.pid, at: now });
  assert.equal(got.ok, true);
  assert.equal(heartbeatTimerLock(lockFile, got.token, { at: now + 1000 }), true);
  const hb = readJson(lockFile, null);
  assert.equal(hb.at, now + 1000);
  assert.equal(hb.token, got.token);
  assert.equal(heartbeatTimerLock(lockFile, 'not-the-token', { at: now + 2000 }), false);
  assert.equal(readJson(lockFile, null).at, now + 1000);
  assert.equal(releaseTimerLock(lockFile, 'not-the-token'), false);
  assert.ok(fs.existsSync(lockFile));
  assert.equal(releaseTimerLock(lockFile, got.token), true);
  assert.equal(fs.existsSync(lockFile), false);
  assert.equal(heartbeatTimerLock(lockFile, got.token, { at: now + 3000 }), false);
  const again = acquireTimerLock(lockFile, { pid: process.pid, at: now + 4000 });
  assert.equal(again.ok, true);
  assert.notEqual(again.token, got.token);
});
