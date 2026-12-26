/**
 * Agnostic Harness × DeepSeek Harness bridge (Host half).
 *
 * DSH owns the session, model call and UI. For every Agent created in a project
 * carrying `.harness`, this plugin provides the Harness's compact context and
 * query tool, observes its model usage, and exposes a read-only status snapshot
 * for the companion Client half. Nothing project-specific lives here.
 */
import path from 'node:path';
import {
  BRIDGE_VERSION, addUsage, appendAttempt, appendToolCall, appendUsage, attemptsFile, emptyUsage, findHarnessRoot,
  harnessBrief, invokeHarnessAction, limitText, readPanel, readProject, runHarness, samePath, toolCallsFile,
} from './lib/harness.js';

export const name = 'agnostic-harness-dsh-bridge';
export const inject = ['systemPrompt', 'webServer', 'workingDirectory'];
const HARNESS_ACTIONS = new Set(['now', 'pack', 'find', 'show', 'check', 'learn']);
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
    nodeExecutable: process.execPath,
    ...config,
  };
  const allowed = Array.isArray(options.allowedRoots) ? options.allowedRoots.filter((p) => typeof p === 'string' && p.trim()) : [];
  const attached = new Map();

  const warn = (...parts) => {
    try { ctx.logger?.warn?.('[agnostic-harness]', ...parts); } catch { /* logging must never break an Agent */ }
  };
  const allowedRoot = (root) => allowed.length === 0 || allowed.some((p) => samePath(p, root));

  const publicEntry = (entry) => ({
    sessionId: entry.id,
    source: entry.source,
    version: BRIDGE_VERSION,
    name: entry.project.name,
    harness: entry.project.harness,
    goal: entry.project.goal,
    lastAttemptId: entry.lastAttemptId ?? null,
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
      description: 'Query this project\'s Agnostic Harness: compact, task-scoped context and checks from its own index and records. Actions: "pack" (task) returns the names and facts its index knows about a task before you search broadly; "find" (name) locates declarations; "show" (target: symbol or path:lines) reads one verified item; "check" (text) tests a draft that cites paths, symbols or quotes; "learn" stores one proven reusable rule (rule, id, when, proof, optional scope "user" or "agnostic"); "now" returns the handover for a new or resumed session. Results are bounded before they enter the conversation.',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['now', 'pack', 'find', 'show', 'check', 'learn'], description: 'Which Harness operation to run.' },
          task: { type: 'string', description: 'pack: a specific task or question; include the names and files you already know.' },
          name: { type: 'string', description: 'find: declared name or words.' },
          target: { type: 'string', description: 'show: a symbol, file, file:line, file:range, or file#Name.' },
          text: { type: 'string', description: 'check: the draft claims to validate against project files.' },
          rule: { type: 'string', description: 'learn: one proven reusable rule, in one sentence.' },
          id: { type: 'string', description: 'learn: short lowercase identifier using letters, digits, hyphens or underscores.' },
          when: { type: 'string', description: 'learn: the situation in which the rule applies.' },
          proof: { type: 'string', description: 'learn: file:line or command evidence that proves the rule.' },
          scope: { type: 'string', enum: ['user', 'agnostic'], description: 'learn: project-local "user" (default) or a project-independent lesson suitable for "agnostic".' },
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
          const result = await invokeHarnessAction(entry.root, args, {
            timeoutMs: options.commandTimeoutMs, executable: options.nodeExecutable,
            env: options.env ?? process.env, signal: exec?.signal,
          }, runner);
          ok = result.ok;
          text = limitText(result.text || (result.ok ? '(no output)' : '(no output; the Harness command failed)'), options.maxOutputChars);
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
    const project = readProject(root);
    if (!project) return undefined;
    const entry = { id: agent.id, root, project, source, usage: emptyUsage(), panel: readPanel(root), disposeTool: null, turnSeats: new Map(), lastAttemptId: null, tools: emptyToolStats(), turnTools: emptyToolStats() };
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

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/api/agnostic-harness/state', auth: 'required',
    handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
      let requested = '';
      try { requested = new URL(req.url ?? '/', 'http://local.invalid').searchParams.get('sessionId') ?? ''; } catch { /* empty query */ }
      const entries = [...attached.values()].filter((entry) => !requested || entry.id === requested).map(publicEntry);
      const body = JSON.stringify({ version: 1, generatedAt: Date.now(), attached: entries });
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
  }, 'agnostic-harness: attached agents');
}

/** Pure helpers exported for tests and other bridges. */
export { attemptsFile, toolCallsFile, findHarnessRoot, readPanel, readProject, harnessBrief, invokeHarnessAction, runHarness };
