/**
 * Agnostic Harness × DeepSeek Harness bridge (Host half).
 *
 * DSH owns the session, model call and UI. For every Agent created in a project
 * carrying `.harness`, this plugin provides the Harness's compact context and
 * query tool, observes its model usage, and exposes a read-only status snapshot
 * for the companion Client half. Nothing project-specific lives here.
 */
import path from 'node:path';
import fs from 'node:fs';
import {
  BRIDGE_VERSION, addUsage, appendAttempt, appendToolCall, appendUsage, attemptsFile, emptyUsage, findHarnessRoot,
  harnessBrief, invokeHarnessAction, limitText, readPanel, readProject, runHarness, samePath, toolCallsFile,
} from './lib/harness.js';
// Packaged from the single canonical .harness/lead/authority.mjs by scripts/sync-authority.mjs.
import { applyDshAuthority } from './lib/authority.mjs';
import { createNativeWork } from './lib/native-work.mjs';
import { createTier05Safe } from './lib/tier05-guard.mjs';

export const name = 'agnostic-harness-dsh-bridge';
// The status route is optional (headless Hosts have no webServer). Requiring
// it left the entire bridge pending: no prompt guidance, no query tool, no
// accounting. Authority-only Hosts still get the full agent-side bridge.
export const inject = ['systemPrompt', 'workingDirectory'];
const HARNESS_ACTIONS = new Set(['now', 'pack', 'find', 'show', 'check', 'learn', 'balance', 'assign']);
const emptyToolStats = () => ({ calls: 0, failed: 0, outputChars: 0, byAction: {} });
function addToolEvent(stats, event) {
  stats.calls += 1;
  if (!event.ok) stats.failed += 1;
  stats.outputChars += event.outputChars;
  const a = stats.byAction[event.action] || { calls: 0, failed: 0, outputChars: 0 };
  a.calls += 1;
  if (!event.ok) a.failed += 1;
  a.outputChars += event.outputChars;
  stats.byAction[event.action] = a;
}
const copyToolStats = (s) => ({ calls: s.calls, failed: s.failed, outputChars: s.outputChars, byAction: Object.fromEntries(Object.entries(s.byAction).map(([k, v]) => [k, { ...v }])) });
// Safe, non-sensitive descriptor fields for the live Agent roster. Session IDs
// are opaque internal identifiers; prompts, messages, tasks and paths never
// enter this shape.
const safeId = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= 256 && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
};
const safeStatus = (value) => (value === 'idle' || value === 'running' ? value : 'unknown');
const safeDepth = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const safeShort = (value, max = 32) => (typeof value === 'string' && value.length > 0 && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) ? value : null);
const publicAgent = (entry, assignment = null) => {
  const granted = entry.agent.depth > 0 && assignment?.tier ? assignment : null;
  return {
    id: entry.id, parentId: entry.agent.parentId, depth: entry.agent.depth,
    origin: entry.agent.origin, status: entry.agent.status,
    source: safeShort(entry.source) ?? 'unknown',
    assignedTier: granted?.tier ?? null,
    assignedBy: granted?.by ?? null,
    assignedAt: granted?.at ?? null,
  };
};
// Named Agnostic Harness minds come only from the project's own read-only
// `h roster` command. Banked minds never enter the live tier lists.
const NAMED_TIERS = new Set(['manager', 'worker', 'artist', 'dreamer']);
const NAMED_STATES = new Set(['working', 'primed', 'banked', 'summoned']);
const safeText = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const namedRows = (parsed) => {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    for (const key of ['rows', 'roster', 'agents', 'minds']) if (Array.isArray(parsed[key])) return parsed[key];
  }
  return null;
};
const publicNamed = (row) => {
  if (!row || typeof row !== 'object' || typeof row.tier !== 'string') return null;
  const tier = row.tier.trim().toLowerCase();
  if (!NAMED_TIERS.has(tier)) return null;
  const name = safeText(row.name, 120);
  if (!name || row.state === 'banked') return null;
  const state = typeof row.state === 'string' && NAMED_STATES.has(row.state) && row.state !== 'banked' ? row.state : 'unknown';
  const personality = row.personality && typeof row.personality === 'object' ? row.personality : {};
  const reports = Array.isArray(row.reports)
    ? row.reports.filter((value) => typeof value === 'string').slice(0, 5).map((value) => safeText(value, 120)).filter(Boolean).join(', ')
    : safeText(row.reports, 120);
  return {
    name, tier, tierNumber: tier === 'manager' ? 2 : 3,
    field: safeText(row.field, 120), state,
    uses: typeof row.uses === 'number' && Number.isFinite(row.uses) ? Math.max(0, Math.trunc(row.uses)) : 0,
    reports: reports || null,
    personality: { who: safeText(personality.who, 160), drive: safeText(personality.drive, 160) },
    source: 'h-roster',
  };
};

export function apply(ctx, config = {}) {
  const options = {
    attachExisting: false,
    allowedRoots: [],
    prompt: true,
    queryTool: true,
    accounting: true,
    captureAttempts: true,
    commandTimeoutMs: 20000,
    maxOutputChars: 12000,
    namedRoster: true,
    rosterCacheMs: 5000,
    rosterTimeoutMs: 4000,
    dshVersion: '0.3.0-rc.5',
    locale: 'en-US',
    nodeExecutable: process.execPath,
    ...config,
  };
  const allowed = Array.isArray(options.allowedRoots) ? options.allowedRoots.filter((p) => typeof p === 'string' && p.trim()) : [];
  const attached = new Map();
  const namedCache = new Map();
  // Opt-in rollout: the installed workspace bundle enables this explicitly.
  // It registers before authority so the authority guard remains the final
  // synchronous denial at the native tools.guard boundary.
  const nativeWork = options.nativeWork ? createNativeWork(ctx, options) : null;
  // Tier 0.5 is OFF by default until the UI is visibly reloaded and verified and
  // the cost/routing redesign below is complete. The last real activation started
  // correctly but its dock was inactive, so the human saw nothing while it spent
  // 86,469 tokens in four steps. Require explicit opt-in (tier05: true) and never
  // let an invisible or unverified controller spend again.
  const tier05 = options.tier05 === true ? createTier05Safe(ctx, options) : null;
  // Non-optional when DSH exposes its real tools.guard. Register before any
  // attach listener so a new/resumed agent is resolved before attachment.
  const authority = applyDshAuthority(ctx, {
    now: typeof options.now === 'function' ? options.now : undefined,
    idFactory: typeof options.authorityIdFactory === 'function' ? options.authorityIdFactory : undefined,
    bondRoots: Array.isArray(options.peerWorkspaceRoots) ? options.peerWorkspaceRoots : [],
    allowedRoots: allowed,
  });

  const warn = (...parts) => {
    try { ctx.logger?.warn?.('[agnostic-harness]', ...parts); } catch { /* logging must never break an Agent */ }
  };
  const canonicalPath = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const allowedRoot = (root) => allowed.length === 0 || allowed.some((p) => samePath(p, root) || samePath(canonicalPath(p), canonicalPath(root)));

  function refreshNamed(root) {
    let slot = namedCache.get(root);
    if (!slot) { slot = { reading: null, at: 0, snapshot: null }; namedCache.set(root, slot); }
    if (slot.reading) return slot.reading;
    const runner = options.runner ?? runHarness;
    slot.reading = (async () => {
      let next;
      try {
        const result = await runner(root, ['roster'], {
          timeoutMs: options.rosterTimeoutMs, executable: options.nodeExecutable, env: options.env ?? process.env, maxBuffer: 512 * 1024,
        });
        if (!result || !result.ok) throw new Error('roster command failed');
        const text = typeof result.stdout === 'string' && result.stdout.trim() ? result.stdout : String(result.text ?? '');
        const parsed = JSON.parse(text);
        const rows = namedRows(parsed);
        if (!rows) throw new Error('unexpected roster shape');
        const rawWorkspace = !Array.isArray(parsed) && parsed && typeof parsed === 'object' && parsed.workspace && typeof parsed.workspace === 'object' ? parsed.workspace : {};
        const workspace = {
          name: safeText(rawWorkspace.name, 160) || null,
          harness: safeText(rawWorkspace.harness, 160) || null,
          folder: safeText(rawWorkspace.folder, 160) || null,
        };
        const agents = rows.map(publicNamed).filter(Boolean).sort((a, b) => (a.tierNumber - b.tierNumber)
          || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        next = { status: 'ready', updatedAt: Date.now(), workspace, agents };
      } catch { next = { status: 'unavailable', updatedAt: Date.now(), workspace: null, agents: [] }; }
      slot.reading = null; slot.at = Date.now(); slot.snapshot = next;
      return next;
    })();
    return slot.reading;
  }
  function namedSnapshot(root) {
    if (!options.namedRoster) return { status: 'unavailable', updatedAt: null, workspace: null, agents: [] };
    if (!root) return { status: 'unavailable', updatedAt: null, workspace: null, agents: [] };
    let slot = namedCache.get(root);
    if (!slot) { slot = { reading: null, at: 0, snapshot: null }; namedCache.set(root, slot); }
    if (!slot.snapshot) { void refreshNamed(root); return { status: 'loading', updatedAt: null, workspace: null, agents: [] }; }
    if (!slot.reading && Date.now() - slot.at >= options.rosterCacheMs) void refreshNamed(root);
    return slot.snapshot;
  }

  const publicEntry = (entry) => ({
    sessionId: entry.id,
    source: entry.source,
    version: BRIDGE_VERSION,
    name: entry.project.name,
    harness: entry.project.harness,
    goal: entry.project.goal,
    lastAttemptId: entry.lastAttemptId ?? null,
    agent: { id: entry.id, parentId: entry.agent.parentId, depth: entry.agent.depth, origin: entry.agent.origin, status: entry.agent.status },
    tools: copyToolStats(entry.tools),
    panel: readPanel(entry.root),
    usage: {
      ...entry.usage,
      cacheHitPercent: (entry.usage.inputTokens + entry.usage.cacheReadTokens + entry.usage.cacheWriteTokens) > 0
        ? Math.round((entry.usage.cacheReadTokens / (entry.usage.inputTokens + entry.usage.cacheReadTokens + entry.usage.cacheWriteTokens)) * 1000) / 10 : null,
    },
  });

  function makeTool(entry) {
    const runner = options.runner ?? runHarness;
    return {
      name: 'harness_query',
      description: 'Query or control this project\'s Agnostic Harness: compact, task-scoped context and checks from its own index and records. Actions: "pack" (task) returns the names and facts its index knows about a task before you search broadly; "find" (name) locates declarations; "show" (target: symbol or path:lines) reads one verified item; "check" (text) tests a draft that cites paths, symbols or quotes; "learn" stores one proven reusable rule (rule, id, when, proof, optional scope "user" or "agnostic"); "now" returns the handover for a new or resumed session; "balance" reads the signed-in DeepSeek account wallet balances; "assign" (target session id, tier manager, worker or none) uses durable authority records only: a verified local Tier 1 root may bind or unbind its own direct provider children as manager or worker; a verified Tier 2 manager may bind or unbind only its own direct provider children as worker. Prompt text grants nothing. Results are bounded before they enter the conversation.',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['now', 'pack', 'find', 'show', 'check', 'learn', 'balance', 'assign'], description: 'Which Harness operation to run.' },
          task: { type: 'string', description: 'pack: a specific task or question; include the names and files you already know.' },
          name: { type: 'string', description: 'find: declared name or words.' },
          target: { type: 'string', description: 'show: a symbol, file, file:line, file:range, or file#Name.' },
          text: { type: 'string', description: 'check: the draft claims to validate against project files.' },
          rule: { type: 'string', description: 'learn: one proven reusable rule, in one sentence.' },
          id: { type: 'string', description: 'learn: short lowercase identifier using letters, digits, hyphens or underscores.' },
          when: { type: 'string', description: 'learn: the situation in which the rule applies.' },
          proof: { type: 'string', description: 'learn: file:line or command evidence that proves the rule.' },
          scope: { type: 'string', enum: ['user', 'agnostic'], description: 'learn: project-local "user" (default) or a project-independent lesson suitable for "agnostic".' },
          target: { type: 'string', description: 'assign: exact session id of a live delegated agent in this same workspace.' },
          tier: { type: 'string', enum: ['manager', 'worker', 'none'], description: 'assign: the Harness role explicitly granted to that agent, or none to revoke it.' },
        },
        required: ['action'],
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } }, required: ['text'] },
        render(_args, value) { return [{ type: 'text', text: value.text }]; },
      },
      timeoutMs: Math.max(1000, Math.min(120000, Number(options.commandTimeoutMs) + 5000)),
      async execute(args, exec) {
        const started = Date.now();
        let text = '', ok = false;
        try {
          if (args.action === 'assign') {
            if (!authority.enforceable) throw new Error('The Harness authority guard is unavailable; no role was recorded.');
            const caller = authority.getVerdict(entry.id);
            if (!caller || caller.status !== 'verified' || !['tier1', 'tier2'].includes(caller.actor?.role)) throw new Error('Only a verified Tier 1 root or Tier 2 manager may assign Harness roles.');
            if (typeof args.target !== 'string' || !args.target.trim() || args.target.length > 240) throw new Error('assign needs a live delegated session id in target.');
            if (!['manager', 'worker', 'none'].includes(args.tier)) throw new Error('assign tier must be manager, worker or none.');
            const granted = args.tier === 'none' ? null : args.tier;
            authority.assign({ bySessionId: entry.id, targetSessionId: args.target, tier: args.tier });
            // Revoking/rebinding an actor can invalidate its descendants too.
            for (const existing of [...attached.values()]) {
              if (samePath(existing.root, entry.root) && authority.getVerdict(existing.id)?.status !== 'verified') detach(existing);
            }
            const targetAgent = authority.getAgent(args.target);
            if (authority.getVerdict(args.target)?.status === 'verified' && targetAgent) attach(targetAgent, 'assigned');
            text = granted === null ? `Revoked the Harness role for ${args.target} in this workspace.` : `Recorded ${granted} role for ${args.target} in this workspace.`;
            ok = true;
          } else if (args.action === 'balance') {
            const account = ctx.get('deepseekAccount');
            if (typeof account?.getBalance !== 'function') {
              text = 'DeepSeek account balance is unavailable in this Host profile. No amount is assumed to be zero.';
            } else {
              let outcome;
              try {
                outcome = await account.getBalance({
                  version: options.dshVersion, locale: options.locale,
                  timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
                });
              } catch {
                outcome = undefined;
              }
              if (outcome === null) {
                text = 'No DeepSeek account is signed in, so live balance is unavailable. No amount is assumed to be zero.';
              } else if (outcome?.status === 'ready') {
                const wallet = (w) => `${w.balance} ${w.currency}`;
                const funded = Array.isArray(outcome.value) ? outcome.value : [];
                const bonus = Array.isArray(outcome.bonusWallets) ? outcome.bonusWallets : [];
                text = `DeepSeek account balance — topped-up: ${funded.length ? funded.map(wallet).join(', ') : 'none reported'}; granted: ${bonus.length ? bonus.map(wallet).join(', ') : 'none reported'}.`;
                ok = true;
              } else {
                text = 'DeepSeek account balance could not be read. No amount is assumed to be zero.';
              }
            }
          } else {
            const result = await invokeHarnessAction(entry.root, args, {
              timeoutMs: options.commandTimeoutMs, executable: options.nodeExecutable,
              env: options.env ?? process.env, signal: exec?.signal,
            }, runner);
            ok = result.ok;
            text = result.text || (result.ok ? '(no output)' : '(no output; the Harness command failed)');
          }
          text = limitText(text, options.maxOutputChars);
          return { text };
        } finally {
          const event = {
            version: 1, at: Date.now(), sessionId: entry.id, action: HARNESS_ACTIONS.has(args?.action) ? args.action : 'invalid',
            ok, durationMs: Date.now() - started, outputChars: text.length,
          };
          addToolEvent(entry.tools, event);
          addToolEvent(entry.turnTools, event);
          appendToolCall(entry.root, event);
        }
      },
    };
  }

  function attach(agent, source = 'startup') {
    if (!agent || typeof agent.id !== 'string' || attached.has(agent.id)) return attached.get(agent?.id);
    let cwd;
    try { cwd = ctx.workingDirectory?.get(agent.session); } catch (error) { warn('could not read the working directory', error); return undefined; }
    const root = findHarnessRoot(cwd);
    if (!root || !allowedRoot(root)) return undefined;
    if (!authority.enforceable) return undefined;
    // Host event listeners are not an ordering contract. Resolve this Agent
    // through the same authoritative kernel before deciding to attach.
    const verdict = typeof authority.resolve === 'function' ? authority.resolve(agent) : authority.getVerdict(agent.id);
    if (verdict?.status !== 'verified') return undefined;
    const project = readProject(root);
    if (!project) return undefined;
    let header = {};
    try { header = agent.session?.header && typeof agent.session.header === 'object' ? agent.session.header : {}; } catch { /* hostile session header */ }
    const agentMeta = {
      parentId: safeId(header.parentSession),
      depth: safeDepth(header.delegationDepth),
      origin: safeShort(header.origin),
      status: safeStatus(agent.status),
    };
    const entry = { id: agent.id, root, project, source, agent: agentMeta, usage: emptyUsage(), panel: readPanel(root), disposeTool: null, turnSeats: new Map(), lastAttemptId: null, tools: emptyToolStats(), turnTools: emptyToolStats() };
    try {
      if (options.queryTool && agent.ctx?.tools?.register) entry.disposeTool = agent.ctx.tools.register(makeTool(entry));
    } catch (error) { warn('query tool registration failed', error); }
    attached.set(agent.id, entry);
    return entry;
  }

  function detach(agent) {
    const entry = attached.get(agent?.id);
    if (!entry) return;
    attached.delete(agent.id);
    try { entry.disposeTool?.(); } catch (error) { warn('query tool disposal failed', error); }
  }

  ctx.on('agent/created', ({ agent, source }) => { attach(agent, source); });
  ctx.on('agent/status', ({ agent, status }) => {
    const entry = attached.get(agent?.id);
    if (entry) entry.agent.status = safeStatus(status ?? agent?.status);
  });
  ctx.on('agent/disposed', ({ agent }) => { detach(agent); });
  if (options.attachExisting) for (const agent of ctx.get('agents')?.list?.() ?? []) attach(agent, 'existing');

  if (options.prompt) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'agnostic-harness:bridge',
      order: 650,
      interpolate: false,
      text: ({ agent }) => {
        const entry = agent ? attached.get(agent.id) : undefined;
        if (!entry) return '';
        if (!entry.panel) entry.panel = readPanel(entry.root);
        return harnessBrief(entry.project);
      },
    }), 'agnostic-harness: prompt guidance');
  }

  if (nativeWork && options.prompt) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'agnostic-harness:native-work',
      order: 655,
      interpolate: false,
      text: ({ agent }) => {
        const entry = agent ? attached.get(agent.id) : undefined;
        return entry ? nativeWork.brief(entry.root) : '';
      },
    }), 'agnostic-harness: native work truth prompt');
  }

  if (options.accounting) {
    ctx.on('llm/stream', async function* observeModelCall(settings, next) {
      const sessionId = settings?.sessionId == null ? '' : String(settings.sessionId);
      const entry = attached.get(sessionId);
      if (!entry) { yield* next(); return; }
      const started = Date.now();
      let reported = null, finish = null, failed = false;
      try {
        for await (const chunk of next()) {
          if (chunk?.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') reported = chunk.usage;
          if (chunk?.type === 'finish') finish = chunk.reason ?? null;
          yield chunk;
        }
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        const at = Date.now();
        const finishName = typeof finish === 'string' ? finish : finish && typeof finish === 'object' ? String(finish.kind ?? finish.type ?? '') : '';
        const errorFlag = failed || finishName === 'error' || finishName === 'aborted';
        addUsage(entry.usage, reported, { at, error: errorFlag });
        const provider = typeof settings?.provider === 'string' ? settings.provider : null;
        const seatModel = typeof settings?.model === 'string' ? settings.model : null;
        const key = JSON.stringify([provider, seatModel]);
        let seat = entry.turnSeats.get(key);
        if (!seat) { seat = { provider, model: seatModel, ...emptyUsage(), durationMs: 0 }; entry.turnSeats.set(key, seat); }
        addUsage(seat, reported, { at, error: errorFlag });
        seat.durationMs += at - started;
        entry.panel = readPanel(entry.root);
        appendUsage(entry.root, {
          version: 1, at, durationMs: at - started, sessionId: entry.id,
          provider, model: seatModel,
          purpose: typeof settings?.purpose === 'string' ? settings.purpose : null,
          finish: finishName || null, error: errorFlag,
          usage: reported && typeof reported === 'object' ? {
            inputTokens: reported.inputTokens ?? 0, outputTokens: reported.outputTokens ?? 0,
            totalTokens: reported.totalTokens ?? null, cacheReadTokens: reported.cacheReadTokens ?? 0,
            cacheWriteTokens: reported.cacheWriteTokens ?? 0, reasoningTokens: reported.reasoningTokens ?? 0,
          } : null,
        });
      }
    });
    ctx.on('agent/turn-stopping', ({ agent, turn }) => {
      const entry = attached.get(agent?.id);
      if (!entry) return undefined;
      if (!entry.turnSeats?.size) { entry.turnTools = emptyToolStats(); return undefined; }
      if (options.captureAttempts === false) { entry.turnSeats.clear(); entry.turnTools = emptyToolStats(); return undefined; }
      const seats = [...entry.turnSeats.values()].map(({ provider, model, ...u }) => ({ provider, model, ...u }));
      entry.turnSeats.clear();
      const tools = copyToolStats(entry.turnTools);
      entry.turnTools = emptyToolStats();
      const totals = emptyUsage();
      let durationMs = 0;
      for (const seat of seats) {
        for (const field of ['calls', 'inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'errors']) totals[field] += seat[field];
        durationMs += seat.durationMs;
      }
      const single = seats.length === 1 ? seats[0] : null;
      const id = `A-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const record = {
        version: 1, id, at: Date.now(), sessionId: entry.id, turn: Number.isInteger(turn) ? turn : null, source: 'dsh-agent-turn',
        provider: single?.provider ?? null, model: single?.model ?? null,
        seats: seats.map((s) => ({
          provider: s.provider, model: s.model, calls: s.calls, inputTokens: s.inputTokens, outputTokens: s.outputTokens, totalTokens: s.totalTokens,
          cacheReadTokens: s.cacheReadTokens, cacheWriteTokens: s.cacheWriteTokens, reasoningTokens: s.reasoningTokens, errors: s.errors, durationMs: s.durationMs,
        })),
        calls: totals.calls, inputTokens: totals.inputTokens, outputTokens: totals.outputTokens, totalTokens: totals.totalTokens,
        cacheReadTokens: totals.cacheReadTokens, cacheWriteTokens: totals.cacheWriteTokens, reasoningTokens: totals.reasoningTokens, errors: totals.errors, durationMs,
        tools,
      };
      if (appendAttempt(entry.root, record)) entry.lastAttemptId = id;
      return undefined;
    });
  }

  let webServer;
  try { webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined; } catch { /* not injected */ }
  if (!webServer?.register) { try { if (ctx.webServer?.register) webServer = ctx.webServer; } catch { /* headless: no webServer injection */ } }
  if (webServer?.register) ctx.effect(() => webServer.register({
    kind: 'exact', path: '/api/agnostic-harness/state', auth: 'required',
    handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
      let requested = '';
      try { requested = new URL(req.url ?? '/', 'http://local.invalid').searchParams.get('sessionId') ?? ''; } catch { /* empty query */ }
      const all = [...attached.values()];
      const requestedEntry = requested ? all.find((entry) => entry.id === requested) : null;
      const entries = requested ? (requestedEntry ? [publicEntry(requestedEntry)] : []) : all.map(publicEntry);
      const rosterPool = requested ? (requestedEntry ? all.filter((entry) => samePath(entry.root, requestedEntry.root)) : []) : all;
      // The roster displays only authority-derived bindings; legacy roles.jsonl is never read.
      const roster = rosterPool.map((entry) => publicAgent(entry, authority.assignment(entry.id))).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const namedRoster = namedSnapshot(requestedEntry ? requestedEntry.root : null);
      const tier15 = authority.enforceable ? authority.bonds() : { workspaces: [], bonds: [], diagnostics: [], unplaced: [] };
      const body = JSON.stringify({ version: 1, generatedAt: Date.now(), attached: entries, roster, namedRoster, tier15 });
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
        'x-content-type-options': 'nosniff', 'content-length': Buffer.byteLength(body),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    },
  }), 'agnostic-harness: status route');

  ctx.effect(() => () => {
    for (const entry of attached.values()) { try { entry.disposeTool?.(); } catch { /* unloading */ } }
    attached.clear();
    namedCache.clear();
  }, 'agnostic-harness: attached agents');
}

/** Pure helpers exported for tests and other bridges. */
export { attemptsFile, toolCallsFile, findHarnessRoot, readPanel, readProject, harnessBrief, invokeHarnessAction, runHarness };
