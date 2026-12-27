// Direct Anthropic Messages API access for the Harness. It is independent of the Claude
// desktop app and the Claude Code CLI: one HTTPS request in, one answer and its real usage out.
// The human's key is read from their environment (or their user registry on Windows) and is
// never written, printed or returned.
import { execFileSync } from 'node:child_process';

export const KEY = 'ANTHROPIC_API_KEY';
export const MODELS = Object.freeze({ opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' });
// "Extra high" is the distinct API value `xhigh` (between high and max).
export const EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);
// Human Tier 0 order, 2026-12-26: every model gets the 1,000,000-token context window and
// automatic compaction begins at 600,000 tokens. Harness roles use compact.* = 600000.
export const CONTEXT_WINDOW = 1_000_000;
export const AUTOCOMPACT_AT = 600_000;
export const address = () => (/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.HARNESS_ANTHROPIC_URL || '') ? process.env.HARNESS_ANTHROPIC_URL : 'https://api.anthropic.com');
export const inRegistry = (text) => /^\s*ANTHROPIC_API_KEY\s+REG_(?:EXPAND_)?SZ\s+(\S+)\s*$/m.exec(text || '')?.[1] || '';
let kept = { at: -Infinity, key: '' };
function registry() {
  if (performance.now() - kept.at > 1e4) {
    let found = '';
    try { found = inRegistry(execFileSync('reg', ['query', 'HKCU\\Environment', '/v', KEY], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })); } catch {}
    kept = { at: performance.now(), key: found };
  }
  return kept.key;
}
export const key = (env = process.env) => (env[KEY] || '').trim() || (process.platform === 'win32' ? registry() : '');
export const model = (name = 'sonnet') => MODELS[name] || String(name);

async function call(pathname, init, k) {
  const r = await fetch(`${address()}${pathname}`, { ...init, headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(init.timeout || 120000) });
  const t = await r.text();
  let body = null; try { body = JSON.parse(t); } catch {}
  return { status: r.status, ok: r.status >= 200 && r.status < 300, body, raw: t };
}

export async function listModels() {
  const k = key(); if (!k) throw new Error(`No key: set the user environment variable ${KEY}.`);
  const r = await call('/v1/models?limit=100', { method: 'GET' }, k);
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${String(r.body?.error?.message || r.raw).replaceAll(k, '***').slice(0, 500)}`);
  return (r.body?.data || []).map((m) => ({ id: m.id, display_name: m.display_name }));
}

// One raw Messages API turn, with optional tool definitions. Content blocks are returned
// unmodified so thinking signatures and tool_use blocks can be sent back on the next turn.
export async function converse({ model: want = 'sonnet', system, messages, prompt, maxTokens = 1024, effort, temperature, cacheSystem = false, tools, timeout = 600000 }) {
  const k = key(); if (!k) throw new Error(`No key: set the user environment variable ${KEY}.`);
  const id = model(want);
  if (effort && !EFFORTS.includes(effort)) throw new Error(`effort must be one of ${EFFORTS.join(', ')}`);
  const body = { model: id, max_tokens: maxTokens, messages: messages || [{ role: 'user', content: String(prompt ?? '') }] };
  if (system) body.system = cacheSystem && typeof system === 'string' ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : system;
  if (effort) body.output_config = { effort };
  if (typeof temperature === 'number') body.temperature = temperature;
  if (tools && tools.length) body.tools = tools;
  const sent = Date.now(), r = await call('/v1/messages', { method: 'POST', body: JSON.stringify(body), timeout }, k);
  if (!r.ok) return { ok: false, status: r.status, model: id, error: String(r.body?.error?.message || r.raw).replaceAll(k, '***').slice(0, 1000) };
  return { ok: true, status: r.status, model: r.body.model || id, content: r.body.content || [], stop_reason: r.body.stop_reason, usage: r.body.usage, ms: Date.now() - sent };
}

// One complete text exchange. A thinking-only response that hit max_tokens is reported as
// truncated, never as an empty successful answer. Usage is Anthropic's own count.
export async function ask({ model: want = 'sonnet', system, messages, prompt, maxTokens = 1024, effort, temperature, cacheSystem = false, timeout = 600000 }) {
  const r = await converse({ model: want, system, messages, prompt, maxTokens, effort, temperature, cacheSystem, timeout });
  if (!r.ok) return r;
  const text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const truncated = r.stop_reason === 'max_tokens' && !text.trim();
  return { ok: !truncated, truncated, status: r.status, model: r.model, text, stop_reason: r.stop_reason, usage: r.usage, ms: r.ms, ...(truncated ? { error: `No visible answer: the entire ${maxTokens}-token output budget was used before the reply (stop_reason=max_tokens). Retry with a larger max_tokens.` } : {}) };
}
