// Truthful work receipts. A sent instruction is QUEUED evidence only. RUNNING
// needs a live OS PID from a real process handle; COMPLETED needs a good done
// marker plus exit/tool result; failures need actual exit/result evidence.
// Unknown or incomplete evidence is always UNVERIFIED, never "Working".
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, STATE } from '../core/util.mjs';

export const defaultWorkDir = (state = STATE) => path.join(state, 'work');
const WELL = new Set(['queued', 'running', 'completed', 'failed', 'unverified']);
const cleanId = (v) => { const s = String(v ?? '').trim(); if (!s || s.length > 160 || /[\u0000-\u001f\u007f]/.test(s)) throw new Error('workId must be 1-160 visible characters.'); return s; };
const label = (v, max = 160) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
/** Real OS process existence. EPERM means it exists but belongs to another user. */
export function processAlive(pid) { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } }
export function readDoneMarker(runDir) {
  if (!runDir || typeof runDir !== 'string') return { present: false, good: false, bad: false };
  const file = path.join(runDir, 'done.json'); if (!fs.existsSync(file)) return { present: false, good: false, bad: false };
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const tests = m.tests && typeof m.tests === 'object' ? m.tests : null;
    const failed = tests && Number.isFinite(tests.failed) && tests.failed > 0;
    const bad = m.ok === false || m.status === 'failed' || m.error === true || (Number.isFinite(m.exitCode) && m.exitCode !== 0) || failed;
    const good = !bad && m.ok === true && ['done', 'passed', 'completed'].includes(m.status) && (!Number.isFinite(m.exitCode) || m.exitCode === 0) && (m.verified === true || (tests && tests.failed === 0 && Number.isFinite(tests.passed) && tests.passed > 0));
    return { present: true, good, bad, status: label(m.status, 32) || 'unknown', ok: m.ok === true, exitCode: Number.isFinite(m.exitCode) ? m.exitCode : null, tests: tests ? { passed: Number.isFinite(tests.passed) ? tests.passed : null, failed: Number.isFinite(tests.failed) ? tests.failed : null } : null, at: Number.isFinite(m.at) ? m.at : null };
  } catch { return { present: true, good: false, bad: false, malformed: true, status: 'unreadable' }; }
}
export class WorkLedger {
  constructor({ dir = defaultWorkDir() } = {}) { this.dir = dir; this.file = path.join(dir, 'events.jsonl'); }
  events() { if (!fs.existsSync(this.file)) return []; return fs.readFileSync(this.file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => { try { const e = JSON.parse(line); return e && typeof e === 'object' && typeof e.type === 'string' && typeof e.workId === 'string' ? [e] : []; } catch { return []; } }); }
  _append(event) { fs.mkdirSync(this.dir, { recursive: true }); fs.appendFileSync(this.file, JSON.stringify(event) + '\n', 'utf8'); return event; }
  dispatch({ workId, owner = null, title = '', by = 'root', at = Date.now(), source = 'instruction' }) {
    workId = cleanId(workId); const prior = this.events().find((e) => e.workId === workId && e.type === 'dispatch'); if (prior) return prior;
    return this._append({ v: 1, type: 'dispatch', workId, at, owner: label(owner, 120) || null, title: label(title) || workId, by: label(by, 120) || 'root', source: label(source, 40) });
  }
  spawned({ workId, pid, startedAt = Date.now(), at = Date.now(), runDir = null, owner = null, title = '' }) {
    workId = cleanId(workId); if (!Number.isInteger(pid) || pid <= 0) throw new Error('spawned needs the actual positive OS PID from a process handle.');
    if (!this.events().some((e) => e.workId === workId && e.type === 'dispatch')) this.dispatch({ workId, owner, title, at, source: 'process-spawn' });
    return this._append({ v: 1, type: 'spawned', workId, pid, startedAt: Number.isFinite(startedAt) ? startedAt : at, at, runDir: runDir ? path.resolve(runDir) : null });
  }
  recordExit({ workId, pid = null, exitCode = null, signal = null, at = Date.now() }) { return this._append({ v: 1, type: 'exit', workId: cleanId(workId), pid, exitCode: Number.isFinite(exitCode) ? exitCode : null, signal: label(signal, 32) || null, at }); }
  recordResult({ workId, ok, kind = 'tool-result', at = Date.now(), evidence = null }) { return this._append({ v: 1, type: 'result', workId: cleanId(workId), ok: ok === true, kind: label(kind, 60), evidence: evidence ? label(evidence, 160) : null, at }); }
  /** Read-only projection; never trusts a result without considering actual process existence and done marker. */
  status({ now = Date.now() } = {}) {
    const events = this.events(), ids = [...new Set(events.map((e) => e.workId))], rows = [];
    for (const id of ids) {
      const own = events.filter((e) => e.workId === id), dispatch = own.find((e) => e.type === 'dispatch'), spawn = own.filter((e) => e.type === 'spawned').at(-1), exit = own.filter((e) => e.type === 'exit').at(-1), result = own.filter((e) => e.type === 'result').at(-1);
      const attached = own.filter((e) => e.type === 'agent-attached').at(-1), statuses = own.filter((e) => e.type === 'agent-status'), status = statuses.at(-1), nativeRunning = status?.status === 'running', everRunning = statuses.some((e) => e.status === 'running');
      const alive = spawn ? processAlive(spawn.pid) : false, marker = readDoneMarker(spawn?.runDir);
      let state = 'unverified', reason = 'no execution evidence observed; instruction sent is not running evidence', started = Boolean(spawn) || Boolean(attached), running = false, verified = false;
      if (exit && ((exit.exitCode !== null && exit.exitCode !== 0) || exit.signal) || result && result.ok === false || marker.bad) {
        state = 'failed'; reason = marker.bad ? 'done marker reports failure or bad tests' : exit ? `process exited abnormally (code ${exit.exitCode ?? 'null'}${exit.signal ? `, signal ${exit.signal}` : ''})` : 'tool/worker result reported failure';
      } else if (marker.good && (!alive || (exit && exit.exitCode === 0)) || result && result.ok === true) {
        state = 'completed'; verified = true; running = false; reason = result?.ok === true ? 'tool/worker execution result verified' : 'process done marker is good and exit is good';
      } else if (spawn && alive) {
        state = 'running'; running = true; verified = false; reason = `actual OS process ${spawn.pid} is alive`;
      } else if (nativeRunning) {
        state = 'running'; running = true; started = true; verified = false; reason = `DSH reports native session ${status.sessionId || 'unknown'} running`;
      } else if (exit) {
        state = 'unverified'; verified = false; reason = exit.exitCode === 0 ? 'exit 0 observed but no independently good done/verified result; cannot call completed' : 'terminal evidence malformed';
      } else if (spawn && !alive) {
        state = 'unverified'; verified = false; reason = 'spawned process is no longer alive but no terminal result/done marker was observed';
      } else if ((attached || status) && everRunning) {
        state = 'unverified'; verified = false; reason = `native session ${status?.sessionId || attached?.sessionId || 'unknown'} is ${status?.status || 'not running'} after running; no verified task result was observed`;
      } else if (attached) {
        state = 'queued'; reason = 'native child session attached; running has not been observed yet';
      } else if (dispatch) { state = 'queued'; reason = 'dispatch/instruction recorded; no OS PID or native running receipt'; }
      const display = state === 'queued' ? (attached ? 'QUEUED — attached; running not yet observed' : 'QUEUED — not started') : state === 'running' ? (spawn && alive ? `RUNNING — PID ${spawn.pid}` : `RUNNING — DSH session ${status?.sessionId || 'unknown'}`) : state === 'completed' ? 'COMPLETED — verified' : state === 'failed' ? `FAILED — ${reason}` : 'UNVERIFIED — not proven';
      rows.push({ workId: id, title: dispatch?.title ?? id, owner: dispatch?.owner ?? null, state, display, started, running, completed: state === 'completed', verified, failed: state === 'failed', queued: state === 'queued', unverified: state === 'unverified', pid: spawn?.pid ?? null, pidAlive: alive, runDir: spawn?.runDir ?? null, sessionId: status?.sessionId ?? attached?.sessionId ?? null, dispatchedAt: dispatch?.at ?? null, startedAt: spawn?.startedAt ?? attached?.at ?? null, endedAt: exit?.at ?? result?.at ?? null, reason, evidence: { dispatch: Boolean(dispatch), pid: spawn ? { pid: spawn.pid, alive } : null, native: attached || status ? { attached: Boolean(attached), sessionId: status?.sessionId ?? attached?.sessionId ?? null, childSession: attached?.sessionId ?? null, status: status?.status ?? null, statusAt: status?.at ?? null } : null, terminal: exit ? { exitCode: exit.exitCode, signal: exit.signal } : null, toolResult: result ? { ok: result.ok, kind: result.kind } : null, doneMarker: marker }, observedAt: now });
    }
    const counts = { total: rows.length, queued: 0, running: 0, completed: 0, failed: 0, unverified: 0 }; for (const r of rows) counts[r.state] += 1;
    return { version: 1, observedAt: new Date(now).toISOString(), truth: rows.length ? (counts.running ? 'EVIDENCE_OBSERVED' : counts.completed || counts.failed ? 'TERMINAL_EVIDENCE_ONLY' : counts.queued ? 'QUEUED_ONLY' : 'UNVERIFIED') : 'UNVERIFIED', counts, works: rows };
  }
}
export function safeWorkProjection({ dir = defaultWorkDir(), repos = [ROOT], now = Date.now() } = {}) {
  const status = new WorkLedger({ dir }).status({ now });
  const repositories = repos.filter(Boolean).map((repo) => {
    const resolved = path.resolve(repo); try {
      const head = spawnSync('git', ['-C', resolved, 'rev-parse', '--verify', 'HEAD^{commit}'], { encoding: 'utf8', timeout: 5000 });
      if (head.status !== 0) return { repo: resolved, verified: false, error: 'not a readable git repository' };
      const info = spawnSync('git', ['-C', resolved, 'show', '-s', '--format=%H%x00%cI%x00%s', 'HEAD'], { encoding: 'utf8', timeout: 5000 });
      const [hash, committedAt, subject] = String(info.stdout).trim().split('\0');
      const dirty = spawnSync('git', ['-C', resolved, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', timeout: 5000 });
      return { repo: resolved, verified: info.status === 0 && /^[0-9a-f]{40,64}$/.test(hash || ''), head: hash || null, committedAt: committedAt || null, subject: label(subject, 140) || null, trackedChanges: dirty.status === 0 ? String(dirty.stdout).trim().split(/\r?\n/).filter(Boolean).length : null };
    } catch { return { repo: resolved, verified: false, error: 'git evidence unavailable' }; }
  });
  return { ...status, repositories };
}
export function workText(p) {
  const lines = [`Work truth at ${p.observedAt}: ${p.truth}; queued ${p.counts.queued}, running ${p.counts.running}, completed ${p.counts.completed}, failed ${p.counts.failed}, unverified ${p.counts.unverified}.`];
  if (!p.works.length) lines.push('UNVERIFIED — no work receipts observed. A sent instruction/message or stated intention is not execution evidence.');
  for (const w of p.works) lines.push(`${w.workId} · ${w.display} · owner ${w.owner ?? 'unknown'} · ${w.reason}`);
  for (const r of p.repositories) lines.push(r.verified ? `Repository fact ${r.repo}: HEAD ${r.head.slice(0, 12)} at ${r.committedAt}${r.trackedChanges !== null ? ` (${r.trackedChanges} tracked changed paths)` : ''}` : `Repository ${r.repo}: UNVERIFIED (${r.error}).`);
  lines.push('Root rule: run `h work status` immediately before every progress sentence. Report only evidenced state. If state is queued say queued/not started; if UNVERIFIED say not proven; never translate dispatch success into a progress claim.');
  return lines.join('\n');
}
export function parseWorkArgs(args) {
  const pos = [], flags = {}; for (let i = 0; i < args.length; i += 1) { if (args[i].startsWith('--')) { const k = args[i].slice(2), n = args[i + 1]; if (n === undefined || n.startsWith('--')) flags[k] = true; else { if (k === 'repo') (flags[k] ??= []).push(n); else flags[k] = n; i += 1; } } else pos.push(args[i]); } return { pos, flags };
}
