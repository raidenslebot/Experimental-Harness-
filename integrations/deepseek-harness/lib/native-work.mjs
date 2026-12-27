// Native DSH work receipts and budget admission at tools.guard.
// This file is self-contained because the bridge is installed as a bundle outside
// the workspace. It emits the canonical .harness/state/work/events.jsonl schema;
// .harness/lead/work.mjs projects the same events for `h work status`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

export const NATIVE_SPAWN_TOOLS = new Set(['subagent', 'subagent_fork', 'workflow', 'ralph']);
export const NATIVE_MESSAGE_TOOLS = new Set(['send_message']);
const TERMINAL_FAIL = new Set(['failed', 'error', 'errored', 'aborted', 'cancelled', 'canceled']);
const TERMINAL_OK = new Set(['completed', 'complete', 'succeeded', 'done']);
const label = (value, max = 160) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const cleanId = (value) => { const s = String(value ?? '').trim(); return s && s.length <= 240 && !/[\u0000-\u001f\u007f]/.test(s) ? s : null; };
const digest = (value) => createHash('sha256').update(String(value)).digest('hex');
const slug = (value, max = 28) => label(value, max).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'worker';
const workDir = (root) => path.join(root, '.harness', 'state', 'work');
const eventsFile = (root) => path.join(workDir(root), 'events.jsonl');
const normalizeStatus = (value) => label(typeof value === 'string' ? value : value?.kind ?? value?.type ?? '', 40).toLowerCase();
const canonicalRoot = (value) => { try { return fs.realpathSync.native(value); } catch { return path.resolve(value); } };

function appendEvent(root, event) {
  const file = eventsFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(event) + '\n', 'utf8');
  return event;
}
function readEvents(root) {
  try {
    return fs.readFileSync(eventsFile(root), 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => {
      try { const event = JSON.parse(line); return event && typeof event === 'object' && typeof event.type === 'string' && typeof event.workId === 'string' ? [event] : []; } catch { return []; }
    });
  } catch { return []; }
}
function callOf(exec) {
  const raw = typeof exec?.tool === 'string' ? exec.tool : exec?.tool?.name ?? exec?.toolName ?? exec?.definition?.name ?? exec?.name ?? '';
  const name = label(raw, 80).toLowerCase().split(/[.:/]/).pop();
  let args = exec?.args ?? exec?.arguments ?? exec?.input ?? exec?.call?.args ?? exec?.call?.arguments ?? exec?.call?.input ?? {};
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
  const callId = cleanId(exec?.callId ?? exec?.toolCallId ?? exec?.id ?? exec?.call?.callId ?? exec?.call?.toolCallId ?? exec?.call?.id);
  return { name, args, callId };
}
function runBudgetCli(root, args, options) {
  const script = path.join(root, '.harness', 'lead', 'worker-budget.mjs');
  if (!fs.existsSync(script)) return { ok: false, unavailable: true, error: 'worker-budget.mjs is not installed in this workspace' };
  const executable = options.nodeExecutable || process.execPath;
  const env = { ...process.env, ...(options.env && typeof options.env === 'object' ? options.env : {}) };
  if (process.versions?.electron) env.ELECTRON_RUN_AS_NODE = '1';
  try {
    const result = spawnSync(executable, [script, ...args], {
      cwd: root, env, encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024,
      timeout: Number.isFinite(options.budgetTimeoutMs) ? options.budgetTimeoutMs : 15000,
    });
    if (result.error) return { ok: false, error: result.error.message || String(result.error) };
    const stdout = String(result.stdout || '');
    const start = stdout.indexOf('{');
    let value = null;
    if (start >= 0) { try { value = JSON.parse(stdout.slice(start)); } catch { value = null; } }
    if (result.status !== 0 || !value) return { ok: false, error: label(String(result.stderr || `worker-budget exited ${result.status}`), 240) };
    return { ok: true, value };
  } catch (error) { return { ok: false, error: label(error?.message || error, 240) }; }
}
function defaultBudgetAdapter(options) {
  return {
    admit(root, input) {
      const args = ['admit', '--owner', input.owner, '--role', input.role || 'worker'];
      if (input.taskId) args.push('--task', input.taskId, '--title', input.title || input.taskId, '--mode', input.mode || 'single');
      const result = runBudgetCli(root, args, options);
      if (!result.ok) return { available: false, error: result.error };
      const value = result.value || {};
      return {
        available: true,
        admitted: value.admitted === true && value.blocked !== true,
        blocked: value.blocked === true,
        reasons: Array.isArray(value.reasons) ? value.reasons.map(String) : [],
        events: Array.isArray(value.events) ? value.events : [],
        seat: value.seat || null,
      };
    },
    register(root, input) {
      const result = runBudgetCli(root, ['register', '--owner', input.owner, '--session', input.sessionId, '--role', input.role || 'worker'], options);
      return { available: result.ok, ok: result.ok, error: result.error };
    },
  };
}

/** Local projection of native events. Mirrors WorkLedger.status for these rows. */
export function nativeWorkStatus(root, { now = Date.now() } = {}) {
  const events = readEvents(root), ids = [...new Set(events.map((event) => event.workId))], works = [];
  for (const id of ids) {
    const own = events.filter((event) => event.workId === id);
    const dispatch = own.find((event) => event.type === 'dispatch');
    const attached = own.filter((event) => event.type === 'agent-attached').at(-1);
    const statuses = own.filter((event) => event.type === 'agent-status'), latest = statuses.at(-1);
    const result = own.filter((event) => event.type === 'result').at(-1);
    const everRunning = statuses.some((event) => event.status === 'running');
    const native = attached || latest ? { sessionId: latest?.sessionId ?? attached?.sessionId ?? null, attached: Boolean(attached), status: latest?.status ?? null, statusAt: latest?.at ?? null, childSession: attached?.sessionId ?? null } : null;
    let state = 'unverified', reason = 'no execution evidence observed; instruction sent is not running evidence', started = Boolean(attached), running = false, verified = false;
    let display;
    if (result && result.ok === false) { state = 'failed'; reason = `DSH reported failure (${result.kind || 'native result'})`; }
    else if (result && result.ok === true) { state = 'completed'; verified = true; reason = `DSH native result verified (${result.kind || 'native result'})`; }
    else if (latest?.status === 'running') { state = 'running'; running = true; started = true; reason = `DSH reports native session ${latest.sessionId || 'unknown'} running`; }
    else if (attached || latest) {
      if (everRunning) { state = 'unverified'; reason = `native session ${latest?.sessionId || attached?.sessionId || 'unknown'} is ${latest?.status || 'not running'} after running; no verified task result was observed`; }
      else { state = 'queued'; reason = 'native child session attached; running has not been observed yet'; }
    } else if (dispatch) { state = 'queued'; reason = 'dispatch/instruction recorded; no native session running receipt'; }
    if (state === 'queued') display = attached ? 'QUEUED — attached; running not yet observed' : 'QUEUED — not started';
    else if (state === 'running') display = `RUNNING — DSH session ${latest?.sessionId || 'unknown'}`;
    else if (state === 'completed') display = 'COMPLETED — verified';
    else if (state === 'failed') display = `FAILED — ${reason}`;
    else display = 'UNVERIFIED — not proven';
    const exit = own.filter((event) => event.type === 'exit').at(-1);
    works.push({
      workId: id, title: dispatch?.title ?? id, owner: dispatch?.owner ?? null, state, display, started, running, completed: state === 'completed', verified, failed: state === 'failed', queued: state === 'queued', unverified: state === 'unverified',
      sessionId: native?.sessionId ?? null, attachedAt: attached?.at ?? null, statusAt: latest?.at ?? null,
      dispatchedAt: dispatch?.at ?? null, endedAt: result?.at ?? exit?.at ?? null, reason,
      evidence: { dispatch: Boolean(dispatch), native, terminal: exit ? { exitCode: exit.exitCode, signal: exit.signal } : null, toolResult: result ? { ok: result.ok, kind: result.kind } : null },
    });
  }
  const counts = { total: works.length, queued: 0, running: 0, completed: 0, failed: 0, unverified: 0 };
  for (const row of works) counts[row.state] += 1;
  return { version: 1, observedAt: new Date(now).toISOString(), truth: works.length ? (counts.running ? 'EVIDENCE_OBSERVED' : counts.completed || counts.failed ? 'TERMINAL_EVIDENCE_ONLY' : counts.queued ? 'QUEUED_ONLY' : 'UNVERIFIED') : 'UNVERIFIED', counts, works };
}

/** Root-facing mandatory receipt warning, recomputed from disk for every prompt. */
export function nativeWorkBrief(root, { now = Date.now(), limit = 12 } = {}) {
  const p = nativeWorkStatus(root, { now });
  const lines = [
    'HARNESS NATIVE EXECUTION TRUTH — mandatory before every progress/status sentence:',
    `Receipts at ${p.observedAt}: ${p.truth}; queued ${p.counts.queued}, running ${p.counts.running}, completed ${p.counts.completed}, failed ${p.counts.failed}, unverified ${p.counts.unverified}.`,
  ];
  if (!p.works.length) lines.push('UNVERIFIED — no work receipts observed. A sent instruction, successful send_message/subagent return, or stated intention is not execution evidence.');
  for (const row of p.works.slice(-limit)) lines.push(`${row.workId} · ${row.display} · owner ${row.owner ?? 'unknown'} · ${row.reason}`);
  if (p.works.length > limit) lines.push(`(${p.works.length - limit} older receipts omitted; run h work status for all.)`);
  lines.push('Root rule: a dispatch is QUEUED and not running evidence. Never call queued work active, running, or proven progress. Say RUNNING only after execution evidence; say COMPLETED only with a verified result; say FAILED only with failure evidence; otherwise say UNVERIFIED — not proven. If budget admission is denied or rotates a seat, do not reuse the exhausted session: start a fresh bounded worker with only the compact task and durable artifact references.');
  return lines.join('\n');
}

/**
 * Register automatic DSH receipts and synchronous budget admission.
 * Budget infrastructure failures are logged and fail open so a broken budget
 * helper cannot lock every native tool. Explicit denials and rotations block.
 */
export function createNativeWork(ctx, options = {}) {
  const tools = ctx?.get?.('tools') ?? ctx?.tools;
  const budget = options.nativeWorkBudget ?? defaultBudgetAdapter(options);
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const allowed = Array.isArray(options.allowedRoots) ? options.allowedRoots.filter((value) => typeof value === 'string' && value.trim()).map(canonicalRoot) : [];
  const enforceBudget = options.enforceBudget !== false;
  const pending = new Map(), bySession = new Map(), aliasToSession = new Map(), ownerBySession = new Map(), roleByOwner = new Map(), liveAgents = new Map();
  let disposed = false;
  const warn = (...parts) => { try { ctx?.logger?.warn?.('[agnostic-harness:native-work]', ...parts); } catch { /* logging must not break an agent */ } };
  const allowedRoot = (root) => allowed.length === 0 || allowed.some((entry) => path.resolve(entry).toLowerCase() === canonicalRoot(root).toLowerCase());
  function rootForAgent(agent) {
    let cwd = null;
    try { cwd = ctx.workingDirectory?.get?.(agent?.session) ?? agent?.session?.cwd ?? null; } catch { cwd = null; }
    if (!cwd || typeof cwd !== 'string') return null;
    let dir;
    try { dir = path.resolve(cwd); } catch { return null; }
    for (;;) {
      if (fs.existsSync(path.join(dir, '.harness', 'project.json'))) { const root = canonicalRoot(dir); return allowedRoot(root) ? root : null; }
      const up = path.dirname(dir);
      if (up === dir) return null;
      dir = up;
    }
  }
  function rememberAgent(agent) {
    const sid = cleanId(agent?.id);
    if (sid) liveAgents.set(sid, agent);
    return sid;
  }
  function addWork(sessionId, workId) {
    let set = bySession.get(sessionId);
    if (!set) { set = new Set(); bySession.set(sessionId, set); }
    set.add(workId);
  }
  function targetSession(raw, args) {
    const wanted = cleanId(raw) ?? cleanId(args?.agent) ?? cleanId(args?.target) ?? cleanId(args?.to) ?? cleanId(args?.sessionId) ?? cleanId(args?.session_id);
    if (!wanted) return null;
    if (aliasToSession.has(wanted)) return aliasToSession.get(wanted);
    if (liveAgents.has(wanted) || bySession.has(wanted)) return wanted;
    const fields = (agent) => [agent?.id, agent?.name, agent?.label, agent?.title, agent?.session?.id, agent?.session?.name, agent?.session?.header?.name, agent?.session?.header?.title];
    for (const agent of liveAgents.values()) if (fields(agent).some((value) => cleanId(value) === wanted)) return cleanId(agent.id);
    if (typeof ctx.get === 'function') {
      try {
        for (const agent of ctx.get('agents')?.list?.() ?? []) if (fields(agent).some((value) => cleanId(value) === wanted)) return cleanId(agent.id);
      } catch { /* no live registry */ }
    }
    return null;
  }
  function findSeat(root, raw, sessionId) {
    const wanted = cleanId(raw);
    const direct = (sessionId && ownerBySession.get(sessionId)) || (wanted && ownerBySession.get(wanted));
    if (direct) return { owner: direct, sessionId: sessionId || null, role: roleByOwner.get(direct) || 'worker' };
    try {
      const state = JSON.parse(fs.readFileSync(path.join(root, '.harness', 'state', 'worker-budget', 'state.json'), 'utf8'));
      for (const [owner, seat] of Object.entries(state.seats || {})) {
        if ((sessionId && seat?.sessionId === sessionId) || (wanted && owner === wanted) || (wanted && seat?.sessionId === wanted)) return { owner, sessionId: sessionId || seat.sessionId || null, role: seat.role || 'worker' };
      }
    } catch { /* no budget seat state */ }
    return null;
  }
  function reasonsOf(admission) {
    const list = Array.isArray(admission?.reasons) ? admission.reasons : [];
    if (list.length) return list.map(String);
    const nested = [];
    for (const event of Array.isArray(admission?.events) ? admission.events : []) {
      if (Array.isArray(event?.reasons)) nested.push(...event.reasons.map(String));
      if (Array.isArray(event?.sealed?.reasons)) nested.push(...event.sealed.reasons.map(String));
    }
    return nested;
  }
  function admitSeat(root, input, expectedSession = null) {
    if (!enforceBudget) return { allowed: true, skipped: true };
    let result;
    try { result = budget.admit(root, input); } catch (error) { warn('budget admission failed open', error); return { allowed: true, unavailable: true }; }
    if (!result || result.available === false) { if (result?.error) warn('budget admission unavailable; fail open', result.error); return { allowed: true, unavailable: true }; }
    const reasons = reasonsOf(result);
    if (result.admitted === false || result.blocked === true) return { allowed: false, reasons: reasons.length ? reasons : ['budget admission denied'], rotated: result.events?.length > 0 };
    if (Array.isArray(result.events) && result.events.length) return { allowed: false, reasons: reasons.length ? reasons : ['seat sealed and rotated'], rotated: true };
    if (expectedSession && result.seat?.sessionId && result.seat.sessionId !== expectedSession) return { allowed: false, reasons: ['seat was rebound or rotated to another session'], rotated: true };
    return { allowed: true };
  }
  function denyBudget(admission, owner) {
    const reasons = reasonsOf(admission);
    const why = reasons.join('; ') || 'the worker seat exceeded its enforced bound';
    return {
      reason: `HARNESS WORK BUDGET: ${owner} is blocked (${why}). No instruction was dispatched. The old seat is exhausted or sealed; start a fresh bounded subagent with only the compact task and durable artifact paths. Do not reuse the exhausted session.`,
      info: { name: 'agnostic_harness_native_work', code: 'HARNESS_BUDGET', owner, reasons },
    };
  }
  function dispatchId(tool, parentSession, callId, name, at) {
    const identity = callId ? `${parentSession}|${tool}|${callId}` : `${parentSession}|${tool}|${name}|${at}|${randomUUID()}`;
    return `dsh:${tool}:${digest(identity).slice(0, 24)}`;
  }
  function alreadyDispatched(root, workId) { return readEvents(root).some((event) => event.workId === workId && event.type === 'dispatch'); }
  function guard(exec) {
    if (disposed) return undefined;
    const { name: tool, args, callId } = callOf(exec);
    if (!NATIVE_SPAWN_TOOLS.has(tool) && !NATIVE_MESSAGE_TOOLS.has(tool)) return undefined;
    const agent = exec?.agent, parentSession = cleanId(agent?.id) || cleanId(exec?.sessionId);
    if (!parentSession) return undefined;
    const root = rootForAgent(agent);
    if (!root) return undefined;
    const at = now();
    const taskName = label(args.name || args.agent || args.target || args.description || tool, 80);
    const workId = dispatchId(tool, parentSession, callId, taskName, at);
    if (alreadyDispatched(root, workId)) return undefined;
    if (NATIVE_SPAWN_TOOLS.has(tool)) {
      const owner = `dsh-${slug(taskName)}-${digest(workId).slice(0, 10)}`;
      const title = label(args.description || args.name || args.title || `${tool} task`);
      const admission = admitSeat(root, { owner, role: 'worker', taskId: workId, title, mode: tool === 'workflow' || tool === 'ralph' ? 'long-running' : 'single' });
      if (!admission.allowed) return denyBudget(admission, owner);
      appendEvent(root, { v: 1, type: 'dispatch', workId, at, owner, title: title || workId, by: 'dsh', source: `native:${tool}`, native: { kind: 'spawn', tool, parentSession, callId, name: taskName, budgetUnavailable: Boolean(admission.unavailable) } });
      roleByOwner.set(owner, 'worker');
      const queue = pending.get(parentSession) || [];
      queue.push({ workId, owner, root, name: taskName, at });
      pending.set(parentSession, queue);
      return undefined;
    }
    const raw = args.agent ?? args.target ?? args.to ?? args.sessionId ?? args.session_id;
    const targetSid = targetSession(raw, args);
    const seat = findSeat(root, cleanId(raw), targetSid);
    const owner = seat?.owner || cleanId(raw) || 'native-child';
    if (seat) {
      const admission = admitSeat(root, { owner, role: seat.role || 'worker' }, targetSid || seat.sessionId || null);
      if (!admission.allowed) return denyBudget(admission, owner);
    }
    const title = label(args.message || args.text || `Message to ${raw || 'worker'}`) || `Message to ${raw || 'worker'}`;
    appendEvent(root, { v: 1, type: 'dispatch', workId, at, owner, title, by: 'dsh', source: 'native:send_message', native: { kind: 'message', tool, parentSession, callId, target: targetSid || cleanId(raw), targetSession: targetSid } });
    if (targetSid) {
      addWork(targetSid, workId);
      const target = liveAgents.get(targetSid);
      const current = normalizeStatus(target?.status);
      if (current) appendEvent(root, { v: 1, type: 'agent-status', workId, sessionId: targetSid, status: current, at, source: 'message-target' });
    }
    return undefined;
  }
  function handleStatus(root, sessionId, value, at, source) {
    const status = normalizeStatus(value);
    if (!status) return;
    const ids = bySession.get(sessionId);
    if (!ids?.size) return;
    for (const workId of [...ids]) {
      if (TERMINAL_FAIL.has(status) || TERMINAL_OK.has(status)) {
        appendEvent(root, { v: 1, type: 'result', workId, ok: TERMINAL_OK.has(status), kind: 'dsh-agent-status', evidence: label(`DSH agent status ${status}`, 160), at });
      }
      appendEvent(root, { v: 1, type: 'agent-status', workId, sessionId, status, at, source: label(source, 40) || 'dsh-agent-event' });
    }
  }
  if (tools && typeof tools.guard === 'function' && typeof ctx?.on === 'function') {
    const registerGuard = () => tools.guard(guard);
    if (typeof ctx.effect === 'function') ctx.effect(registerGuard, 'agnostic-harness: native work receipts and budget guard'); else registerGuard();
    ctx.on('agent/created', ({ agent, source } = {}) => {
      if (disposed) return;
      const sid = rememberAgent(agent);
      if (!sid) return;
      const header = agent?.session?.header && typeof agent.session.header === 'object' ? agent.session.header : {};
      const parent = cleanId(header.parentSession);
      const queue = parent ? pending.get(parent) : null;
      if (!queue?.length) return;
      const root = rootForAgent(agent);
      if (!root) return;
      const wanted = label(header.name || header.title || header.task, 80);
      let index = wanted ? queue.findIndex((item) => item.root === root && item.name === wanted) : -1;
      if (index < 0) index = queue.findIndex((item) => item.root === root);
      if (index < 0) return;
      const [item] = queue.splice(index, 1);
      if (!queue.length) pending.delete(parent);
      const at = now();
      appendEvent(root, { v: 1, type: 'agent-attached', workId: item.workId, sessionId: sid, parentSession: parent, at, source: label(source, 40) || 'agent/created' });
      addWork(sid, item.workId);
      aliasToSession.set(sid, sid); aliasToSession.set(item.name, sid); aliasToSession.set(item.owner, sid);
      ownerBySession.set(sid, item.owner);
      roleByOwner.set(item.owner, 'worker');
      try {
        const registered = budget.register(root, { owner: item.owner, sessionId: sid, role: 'worker' });
        if (registered?.available === false || registered?.ok === false) warn('budget seat registration unavailable', registered?.error || 'unknown error');
      } catch (error) { warn('budget seat registration failed open', error); }
      const current = normalizeStatus(agent?.status);
      if (current) handleStatus(root, sid, current, at, 'agent/created');
    });
    ctx.on('agent/status', ({ agent, status } = {}) => {
      if (disposed) return;
      const sid = rememberAgent(agent) || cleanId(agent?.id);
      if (!sid) return;
      const root = rootForAgent(agent);
      if (!root) return;
      handleStatus(root, sid, status ?? agent?.status, now(), 'agent/status');
    });
    ctx.on('agent/disposed', ({ agent } = {}) => {
      if (disposed) return;
      const sid = cleanId(agent?.id), root = rootForAgent(agent), at = now();
      if (!sid || !root) return;
      handleStatus(root, sid, 'disposed', at, 'agent/disposed');
      liveAgents.delete(sid);
    });
    if (typeof ctx.effect === 'function') ctx.effect(() => () => { disposed = true; pending.clear(); }, 'agnostic-harness: native work listeners');
  }
  return { guard, brief: (root) => nativeWorkBrief(root, { now: now() }), status: (root) => nativeWorkStatus(root, { now: now() }) };
}
