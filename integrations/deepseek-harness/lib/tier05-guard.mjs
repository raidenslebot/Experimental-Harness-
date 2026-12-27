// Tier 0.5 — safe second design after the 2026-12-26 lockup/runaway incident.
// A human-only DSH /fixme command starts one hidden Opus 5.6 max direct-API worker.
// The UI is a NON-BLOCKING composer-dock strip with an always-visible Cancel button;
// the Host enforces hard step, token, wall-clock and output budgets and kills the
// worker tree when any limit is reached or the plugin unloads. No API calls happen
// unless the human explicitly runs /fixme.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { DIR, promptFor, MODEL_ID } from '../../../.harness/lead/tier05.mjs';

const AGENT = path.resolve(import.meta.dirname, '../../../.harness/claude-agent.mjs');
// The human explicitly chose Extra high for Tier 0.5, which is the API's `xhigh`
// effort (a distinct level from both `high` and `max`). Never silently upgrade it.
export const SAFE_EFFORT = 'xhigh';
// Zero artificial budgets: 0 means unbounded for steps/tokens/time. max_tokens is
// required by the API; 128000 is Claude Opus 5.6's documented maximum per response
// (https://platform.claude.com/docs/en/models/opus-5-6/overview), not a lowered guess.
export const DEFAULT_LIMITS = Object.freeze({ maxSteps: 0, maxOutputTokens: 128000, maxTotalTokens: 0, maxWallMs: 0 });

export function createTier05Safe(ctx, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(options.tier05Limits || {}) };
  const agent = options.tier05AgentScript || AGENT;
  const stateDir = options.tier05StateDir || DIR;
  let current = null;
  let hardTimer = null;
  let lastUiPoll = 0;
  const UI_HEARTBEAT_MS = 5000;
  const snapshot = () => {
    if (!current) return { version: 2, generatedAt: Date.now(), active: false, activation: null };
    const a = current;
    // Keep every state of this activation visible to the client until the human
    // dismisses it (or reload clears memory). Errors/cancellations must never vanish silently.
    return { version: 2, generatedAt: Date.now(), active: true, activation: {
      id: a.id, state: a.state, startedAt: a.startedAt, endedAt: a.endedAt || null, root: a.root, model: MODEL_ID, effort: SAFE_EFFORT, unlimited: limits.maxSteps === 0 && limits.maxTotalTokens === 0 && limits.maxWallMs === 0,
      tokens: { ...a.tokens }, steps: a.steps, maxSteps: limits.maxSteps, budget: { used: a.tokens.input + a.tokens.output, total: limits.maxTotalTokens, wallMs: limits.maxWallMs },
      logTail: a.log.slice(-12000), error: a.error || null, report: a.state === 'completed' ? a.answer.slice(-12000) : null, pid: a.pid || null,
      messages: (a.humanMessages || []).slice(-50), canMessage: a.state === 'running', phase: a.phase || 'starting', phaseAt: a.phaseAt || a.startedAt, lastProgressAt: a.lastProgressAt || a.startedAt,
    } };
  };
  const persist = (a) => { try { fs.writeFileSync(path.join(a.dir, 'done.json'), JSON.stringify({ id: a.id, ended: new Date(a.endedAt || Date.now()).toISOString(), exitCode: a.exitCode ?? null, state: a.state, why: a.error || a.stopReason || 'finished', limits, tokens: a.tokens, steps: a.steps }, null, 2), 'utf8'); } catch {} };
  function killTree(a) {
    if (!a.child || a.child.exitCode !== null) return;
    // Kill the WHOLE tree while the parent PID is still alive: a worker's
    // PowerShell tool children do not disappear merely because Node closes.
    if (process.platform === 'win32' && a.pid) { try { spawnSync('taskkill', ['/PID', String(a.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }); } catch {} }
    try { if (a.child.exitCode === null) a.child.kill(); } catch {}
  }
  function stop(reason, state = 'cancelled') {
    const a = current; if (!a || a.state !== 'running') return false;
    a.stopReason = reason; a.stopState = state; killTree(a);
    a.state = state; a.endedAt = Date.now(); a.exitCode = -1; a.error = reason; persist(a); return true;
  }
  function start(invocation) {
    if (current && current.state === 'running') return { ok: false, text: `Tier 0.5 ${current.id} is already active. Cancel it first.` };
    // Zero-token safety gate: never launch paid Opus work unless the real Client UI
    // has polled the state route recently. The 18:23 activation spent 86,469 tokens
    // while its dock was inactive and the human saw nothing; this makes that impossible.
    if (Date.now() - lastUiPoll > UI_HEARTBEAT_MS) return { ok: false, text: 'Tier 0.5 UI is not connected: no live state poll in the last 5 seconds. No worker was started and no API tokens were spent. Reload the DSH window and confirm the Tier 0.5 dock is present before trying again.' };
    let root = path.resolve(process.env.HARNESS_ROOT || 'C:/Games/Experimental Harness');
    try { const wd = ctx.get?.('workingDirectory') || ctx.workingDirectory; const candidate = wd?.get?.(invocation?.agent?.session ?? invocation?.agent?.id ?? invocation?.agent); if (typeof candidate === 'string' && candidate.trim()) root = candidate; } catch {}
    const id = `fixme-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;
    const dir = path.join(stateDir, id); fs.mkdirSync(dir, { recursive: true });
    const promptFile = path.join(dir, 'prompt.md');
    const directive = String(invocation?.rawInput || '').trim();
    fs.writeFileSync(promptFile, `${promptFor({ root, text: `/fixme ${directive}`.trim(), id })}\n\nRUNTIME TRUTH: You are running through a direct Anthropic Messages API call using the supplied API key, not Claude Desktop and not a Claude Code or Claude subscription allowance. Do not inspect or report Claude subscription/weekly allowance as a constraint on this run. Your own token usage is the direct API usage reported in [claude-agent] step lines. Work on the human's actual problem and produce changes/results.\n\n${limits.maxSteps || limits.maxTotalTokens || limits.maxWallMs ? `CURRENT CIRCUIT BREAKERS: up to ${limits.maxSteps} steps, ${limits.maxTotalTokens} processed tokens, ${Math.round(limits.maxWallMs / 60000)} minutes wall clock. Do not stop merely because you anticipate a limit; keep observations concise and act early.` : 'NO artificial step, token, or wall-clock cap is set. Work until the task is actually solved and verified; only the API per-response output ceiling and context window apply.'}\n\nLIVE HUMAN CHANNEL: The human can keep using DSH and send you direct messages while you work. They arrive between your steps as user messages tagged [HUMAN TIER 0 DIRECT MESSAGE], possibly with screenshots as image blocks. They are authoritative steering: read and follow them, adjust your plan, and never ignore them because of your original prompt.\n`, 'utf8');
    const a = { id, state: 'starting', startedAt: Date.now(), endedAt: 0, root, tokens: { input: 0, output: 0, thinking: 0 }, steps: 0, log: '', answer: '', error: '', stopReason: '', stopState: '', dir, child: null, pid: 0, exitCode: null, humanMessages: [], phase: 'starting', phaseAt: Date.now(), lastProgressAt: Date.now() };
    fs.writeFileSync(path.join(dir, 'human.jsonl'), '', 'utf8');
    current = a;
    let child;
    try {
      child = spawn(options.nodeExecutable || process.execPath, [agent, 'opus', SAFE_EFFORT, String(limits.maxOutputTokens), String(limits.maxSteps || 100000), promptFile, root, '--write', '--shell'], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TIER05_INBOX: dir } });
    } catch (error) { a.state = 'error'; a.error = `could not start worker: ${error?.message || error}`; a.endedAt = Date.now(); persist(a); return { ok: false, text: `Tier 0.5 ${id}: ${a.error}` }; }
    a.child = child; a.pid = child.pid; a.state = 'running';
    const append = (text) => { a.log = (a.log + text).slice(-60000); try { fs.appendFileSync(path.join(dir, 'transcript.log'), text, 'utf8'); } catch {} };
    let out = '', partial = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => {
      append(chunk); partial += chunk;
      const lines = partial.split(/\r?\n/); partial = lines.pop() || '';
      for (const line of lines) {
        if (/^Anthropic \d+:/.test(line)) a.error = line.slice(0, 1000);
        if (/^\[claude-agent\] waiting step \d+\/\d+.* model response/.test(line)) { a.phase = 'waiting_model'; a.phaseAt = Date.now(); }
        const m = /^\[claude-agent\] step (\d+)\/\d+/.exec(line);
        if (m) {
          const field = (name) => { const hit = new RegExp(`(?:^| )${name}=(\\d+)`).exec(line); return hit ? Number(hit[1]) : 0; };
          a.steps = Math.max(a.steps, Number(m[1]) || 0);
          a.tokens.input += field('in'); a.tokens.output += field('out'); a.tokens.thinking += field('thinking');
          a.phase = 'processing'; a.phaseAt = Date.now(); a.lastProgressAt = Date.now();
        }
        if (a.state === 'running' && limits.maxTotalTokens > 0 && a.tokens.input + a.tokens.output > limits.maxTotalTokens) stop(`token budget exceeded (${a.tokens.input + a.tokens.output} > ${limits.maxTotalTokens})`, 'budget-stopped');
        if (a.state === 'running' && limits.maxSteps > 0 && a.steps > limits.maxSteps) stop(`step budget exceeded (${a.steps} > ${limits.maxSteps})`, 'budget-stopped');
      }
    });
    if (limits.maxWallMs > 0) { hardTimer = setTimeout(() => { if (current === a) stop(`wall-clock budget exceeded (${Math.round(limits.maxWallMs / 1000)} s)`, 'budget-stopped'); }, limits.maxWallMs); hardTimer.unref?.(); }
    child.on('error', (error) => { a.error = error?.message || String(error); });
    child.on('close', (code) => {
      if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
      if (a.state !== 'running') return; // stopped by Cancel/budget; stop() already set final state
      a.exitCode = code; a.endedAt = Date.now(); a.answer = out.trim();
      if (code === 0 && a.answer) { a.state = 'completed'; try { fs.writeFileSync(path.join(dir, 'report.md'), `# Tier 0.5 controller report\n\nActivation: ${id}\nRoot: ${root}\nModel: ${MODEL_ID}, effort ${SAFE_EFFORT}\nLimits: ${JSON.stringify(limits)}\nTokens: ${JSON.stringify(a.tokens)}\n\n--- CONTROLLER FINAL ANSWER ---\n\n${a.answer}\n`, 'utf8'); } catch {} }
      else { a.state = 'error'; a.error = a.error || (code === 0 ? 'worker exited without a final answer' : `worker exited with code ${code}`); }
      persist(a);
    });
    try { fs.appendFileSync(path.join(stateDir, 'launches.jsonl'), `${JSON.stringify({ id, at: new Date(a.startedAt).toISOString(), root, model: MODEL_ID, effort: SAFE_EFFORT, state: 'running', via: 'deepseek-harness-command-safe', limits, dir })}\n`, 'utf8'); } catch {}
    return { ok: true, text: `Tier 0.5 active — Opus 5.6 Extra high (xhigh), capped at ${limits.maxSteps} steps / ${limits.maxTotalTokens} tokens / ${Math.round(limits.maxWallMs / 60000)} min. A compact non-blocking strip with a direct message box appears in the composer dock. Activation ${id}.` };
  }
  function message(text, attachments = []) {
    const a = current; const raw = String(text ?? '').trim();
    if (!a || a.state !== 'running') return { ok: false, code: 409, text: 'No running Tier 0.5 controller to message.' };
    if (!Array.isArray(attachments)) return { ok: false, code: 400, text: 'Attachments must be an array.' };
    if (attachments.length > 4) return { ok: false, code: 400, text: 'At most four screenshots per message.' };
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    const clean = []; let totalBytes = 0;
    for (const item of attachments) {
      const mediaType = String(item?.mediaType || ''); const data = String(item?.data || '');
      if (!allowed.has(mediaType)) return { ok: false, code: 400, text: 'Screenshots must be PNG, JPEG, WebP or GIF.' };
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { ok: false, code: 400, text: 'Invalid image encoding.' };
      const bytes = Math.floor(data.length * 3 / 4); if (bytes > 4.5 * 1024 * 1024) return { ok: false, code: 400, text: 'Each screenshot must be 4.5 MB or smaller.' };
      totalBytes += bytes; if (totalBytes > 8 * 1024 * 1024) return { ok: false, code: 400, text: 'Screenshots total more than 8 MB.' };
      clean.push({ name: String(item?.name || 'screenshot').slice(0, 120), mediaType, data });
    }
    if (!raw && !clean.length) return { ok: false, code: 400, text: 'Message is empty.' };
    if (raw.length > 16000) return { ok: false, code: 400, text: 'Message exceeds 16,000 characters.' };
    const entry = { role: 'human', at: Date.now(), text: raw, attachments: clean.map((x) => ({ name: x.name, mediaType: x.mediaType })) };
    fs.appendFileSync(path.join(a.dir, 'human.jsonl'), `${JSON.stringify({ at: entry.at, text: raw, attachments: clean })}\n`, 'utf8');
    a.humanMessages.push(entry);
    const line = `\n[HUMAN TIER 0 → CONTROLLER] ${raw}${clean.length ? ` [+${clean.length} screenshot${clean.length === 1 ? '' : 's'}: ${clean.map((x) => x.name).join(', ')}]` : ''}\n`;
    a.log = (a.log + line).slice(-60000);
    try { fs.appendFileSync(path.join(a.dir, 'transcript.log'), line, 'utf8'); } catch {}
    return { ok: true, ...snapshot() };
  }
  const commands = (() => { try { return ctx.get?.('commands') || ctx.commands; } catch { return undefined; } })();
  if (commands?.register) {
    const dispose = commands.register({
      name: 'fixme', description: 'Tier 0.5 red-alert controller (human only). Opus 5.6 max, hard caps, always-cancellable, non-blocking.',
      input: { hint: 'Optional direction for the controller' },
      handler: (invocation) => { try { const r = start(invocation); return { kind: r.ok ? 'success' : 'error', text: r.text }; } catch (error) { return { kind: 'error', text: `Tier 0.5 failed to start: ${String(error?.message || error)}` }; } },
    });
    ctx.effect(() => dispose, 'agnostic-harness: safe /fixme command');
  }
  let webServer; try { webServer = ctx.get?.('webServer') || ctx.webServer; } catch {}
  if (webServer?.register) {
    ctx.effect(() => webServer.register({ kind: 'exact', path: '/api/agnostic-harness/tier05/state', auth: 'required', handler(req, res) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
      lastUiPoll = Date.now();
      const body = JSON.stringify(snapshot()); res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) }); res.end(req.method === 'HEAD' ? undefined : body);
    } }), 'agnostic-harness: tier 0.5 state');
    ctx.effect(() => webServer.register({ kind: 'exact', path: '/api/agnostic-harness/tier05/cancel', auth: 'required', handler(req, res) {
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
      const stopped = stop('cancelled by the human');
      const body = JSON.stringify({ ok: true, stopped, ...snapshot() }); res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) }); res.end(body);
    } }), 'agnostic-harness: tier 0.5 cancel');
    ctx.effect(() => webServer.register({ kind: 'exact', path: '/api/agnostic-harness/tier05/message', auth: 'required', handler: async (req, res) => {
      const send = (status, value) => { const body = JSON.stringify(value); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) }); res.end(body); };
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
      try {
        let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 12000000) throw new Error('request too large'); }
        const parsed = JSON.parse(raw || '{}'); const result = message(parsed.text, parsed.attachments || []);
        if (!result.ok) { const { ok, code, text } = result; send(code || 400, { ok, text }); return; }
        send(200, result);
      } catch (error) { send(400, { ok: false, text: `Could not deliver message: ${error?.message || error}` }); }
    } }), 'agnostic-harness: tier 0.5 live message');
  }
  const uiWatch = setInterval(() => { if (current?.state === 'running' && Date.now() - lastUiPoll > 15000) stop('UI heartbeat lost for 15 seconds', 'ui-lost'); }, 2000);
  uiWatch.unref?.();
  ctx.effect(() => () => { try { clearInterval(uiWatch); if (current?.state === 'running') { current.stopReason = 'plugin unloading'; killTree(current); } } catch {} }, 'agnostic-harness: tier 0.5 cleanup');
  return { snapshot, start, message, stop: () => stop('cancelled by the human'), limits, effort: SAFE_EFFORT };
}
