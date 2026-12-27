// Where state lives: per main project (git common dir), user-wide files, per-location instance filter, timer lock.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readJson, writeJsonAtomic, pidAlive, norm } from './util.mjs';

const rootCache = new Map();

export function mainRootFor(dir) {
  const key = norm(dir);
  if (rootCache.has(key)) return rootCache.get(key);
  let main = null;
  try {
    const r = spawnSync('git', ['-C', String(dir), 'rev-parse', '--git-common-dir'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    if (r.status === 0) {
      const common = String(r.stdout || '').trim();
      if (common) {
        const abs = path.resolve(String(dir), common);
        const base = path.basename(abs).toLowerCase();
        main = base === '.git' ? path.dirname(abs) : (path.basename(abs) === 'gitdir' ? path.dirname(path.dirname(abs)) : abs);
      }
    }
  } catch { /* not a git repo */ }
  if (!main) main = path.resolve(String(dir));
  try { main = fs.realpathSync(main); } catch { /* keep resolved path */ }
  rootCache.set(key, main);
  return main;
}

export function pathsFor({ dir, env = process.env }) {
  const mainRoot = mainRootFor(dir);
  const hasHarness = fs.existsSync(path.join(mainRoot, '.harness'));
  const frameDir = path.join(mainRoot, hasHarness ? '.harness/state/frame' : '.opencode/frame');
  const outDir = hasHarness ? path.join(mainRoot, '.harness/state/out') : path.join(frameDir, 'out');
  const cfgBase = path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode');
  const userDir = path.join(cfgBase, 'frame');
  return {
    mainRoot, hasHarness, frameDir, outDir, userDir,
    beginningsDir: path.join(userDir, 'beginnings'),
    logDir: path.join(userDir, 'log'),
    logFile: path.join(userDir, 'log', 'plugin.jsonl'),
    moneyFile: path.join(cfgBase, 'harness-money.json'),
    memoFile: path.join(userDir, 'memories.json'),
    lockFile: path.join(userDir, 'timer.lock'),
  };
}

export function sameLocation(a, b) {
  const real = (p) => { try { return norm(fs.realpathSync(p)); } catch { return norm(p); } };
  return real(a) === real(b);
}

export function acquireTimerLock(lockFile, { pid = process.pid, at = Date.now(), staleMs = 60000 } = {}) {
  const cur = readJson(lockFile, null);
  if (cur && pidAlive(cur.pid) && at - (cur.at || 0) < staleMs) {
    return { ok: false, heldBy: cur };
  }
  const token = `${pid}:${at}:${Math.random().toString(36).slice(2)}`;
  try { writeJsonAtomic(lockFile, { pid, at, token }); } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
  const back = readJson(lockFile, null);
  return back?.token === token ? { ok: true, token, pid, at } : { ok: false, heldBy: back };
}
export function heartbeatTimerLock(lockFile, token, { at = Date.now() } = {}) {
  const cur = readJson(lockFile, null);
  if (cur?.token !== token) return false;
  writeJsonAtomic(lockFile, { ...cur, at });
  return true;
}
export function releaseTimerLock(lockFile, token) {
  const cur = readJson(lockFile, null);
  if (cur?.token === token) { try { fs.rmSync(lockFile, { force: true }); } catch {} return true; }
  return false;
}

export function initState(p) {
  for (const d of [p.frameDir, p.outDir, p.beginningsDir, p.logDir]) fs.mkdirSync(d, { recursive: true });
  return p;
}
