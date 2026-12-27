// Direct Anthropic API worker with a small tool loop. No Claude desktop app and no Claude CLI.
// node integrations/deepseek-harness/lib/claude-agent.mjs <model> <effort|none> <maxTokens> <maxSteps> <prompt-file> [root ...] [--write] [--shell]
// Models: opus -> claude-opus-5-6, sonnet -> claude-sonnet-5-6, haiku -> claude-haiku-5-5 (or pass a full id).
// Without --write/--shell the worker is read-only. With them it can edit only inside the given roots.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { converse } from './anthropic.mjs';

const [want = 'sonnet', effortArg = 'medium', maxTokArg = '2048', maxStepsArg = '10', promptFile, ...rest] = process.argv.slice(2);
if (!promptFile) { console.error('usage: claude-agent.mjs <model> <effort|none> <maxTokens> <maxSteps> <prompt-file> [root ...] [--write] [--shell]'); process.exit(1); }
const flags = new Set(rest.filter((x) => x.startsWith('--')));
const roots = (rest.filter((x) => !x.startsWith('--')).length ? rest.filter((x) => !x.startsWith('--')) : [process.cwd()]).map((r) => path.resolve(r));
const allowWrite = flags.has('--write'), allowShell = flags.has('--shell');
const maxTokens = Number(maxTokArg), maxSteps = Number(maxStepsArg), effort = effortArg === 'none' ? undefined : effortArg;
const inside = (p) => roots.some((root) => { const rel = path.relative(root, p); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); });
const clip = (s, n) => s.length > n ? `${s.slice(0, n)}\n...[truncated ${s.length - n} chars]` : s;
// Tier 0.5 mode: bound each observation and keep its diagnostic tail, instead of
// dumping tens of KB of raw logs into every following request. Other users of this
// helper keep the original behavior.
const tierMode = Boolean(process.env.TIER05_INBOX);
const OBSERVATION_CHARS = tierMode ? 9000 : 30000;
const boundObservation = (s, n = OBSERVATION_CHARS) => {
  if (!tierMode || s.length <= n) return clip(s, n);
  const head = Math.floor(n * 0.62), tail = Math.floor(n * 0.30);
  return `${s.slice(0, head)}\n...[Tier 0.5 compacted ${s.length - head - tail} middle chars; tail follows]\n${s.slice(-tail)}`;
};

const tools = [
  { name: 'read_file', description: 'Read a UTF-8 text file. Returns line-numbered text.', input_schema: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'integer', description: '1-based first line' }, limit: { type: 'integer', description: 'maximum lines, default 300' } }, required: ['path'] } },
  { name: 'read_image', description: 'Load an image file (PNG/JPEG/WebP/GIF, up to 4.5 MB) so you can actually see it and judge it. Returns the image itself.', input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
];
if (allowWrite) tools.push({ name: 'write_file', description: 'Create or overwrite a UTF-8 text file inside an allowed root.', input_schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } });
if (allowShell) tools.push({ name: 'run_shell', description: 'Run a PowerShell command in the first allowed root and return stdout, stderr and exit code.', input_schema: { type: 'object', properties: { command: { type: 'string' }, timeout_ms: { type: 'integer' } }, required: ['command'] } });

function tool(name, input) {
  try {
    const abs = input?.path ? (path.isAbsolute(String(input.path)) ? path.resolve(String(input.path)) : path.resolve(roots[0], String(input.path))) : '';
    if (abs && !inside(abs)) return `ERROR: outside allowed roots: ${roots.join('; ')}`;
    if (name === 'read_image') {
      const b = fs.readFileSync(abs), ext = path.extname(abs).toLowerCase();
      const media_type = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png';
      if (b.length > 4.5 * 1024 * 1024) return `ERROR: image is ${b.length} bytes; use a sheet/preview below 4.5 MB`;
      return { blocks: [{ type: 'image', source: { type: 'base64', media_type, data: b.toString('base64') } }, { type: 'text', text: `Image from ${abs} (${b.length} bytes, ${media_type}); read it visually.` }] };
    }
    if (name === 'read_file') {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/), at = Math.max(1, Number(input.offset) || 1), count = Math.max(1, Number(input.limit) || (tierMode ? 120 : 300));
      return boundObservation(lines.slice(at - 1, at - 1 + count).map((l, i) => `${at + i}: ${l}`).join('\n'));
    }
    if (name === 'write_file') {
      if (!allowWrite) return 'ERROR: this worker is read-only';
      fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, String(input.content ?? ''), 'utf8');
      return `Wrote ${Buffer.byteLength(String(input.content ?? ''), 'utf8')} bytes to ${abs}`;
    }
    if (name === 'run_shell') {
      if (!allowShell) return 'ERROR: this worker has no shell';
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', String(input.command ?? '')], { cwd: roots[0], encoding: 'utf8', timeout: Math.min(Number(input.timeout_ms) || 120000, 600000), windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
      return boundObservation(`exit=${r.status}${r.error ? ` error=${r.error.message}` : ''}\n${r.stdout || ''}${r.stderr ? `\n[stderr]\n${r.stderr}` : ''}`) || `exit=${r.status}`;
    }
    return `ERROR: unknown tool ${name}`;
  } catch (e) { return `ERROR: ${e?.message || e}`; }
}

const prompt = fs.readFileSync(promptFile, 'utf8');
const messages = [{ role: 'user', content: prompt }];
const total = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, thinking_tokens: 0 };
const add = (u) => { if (!u) return; total.input_tokens += Number(u.input_tokens) || 0; total.output_tokens += Number(u.output_tokens) || 0; total.cache_read_input_tokens += Number(u.cache_read_input_tokens) || 0; total.cache_creation_input_tokens += Number(u.cache_creation_input_tokens) || 0; total.thinking_tokens += Number(u.output_tokens_details?.thinking_tokens) || 0; };
// Live steering for Tier 0.5 only: the Host appends the human's messages to
// human.jsonl; deliver every unread line as a user text block in the very next
// model step. The human never has to cancel or restart the worker to talk to it.
const inboxFile = process.env.TIER05_INBOX ? path.join(process.env.TIER05_INBOX, 'human.jsonl') : null;
let inboxOffset = 0;
function drainHumanMessages() {
  if (!inboxFile || !fs.existsSync(inboxFile)) return;
  const all = fs.readFileSync(inboxFile, 'utf8');
  if (all.length <= inboxOffset) return;
  const chunk = all.slice(inboxOffset), lastNl = chunk.lastIndexOf('\n');
  if (lastNl < 0) return;
  inboxOffset += lastNl + 1;
  for (const line of chunk.slice(0, lastNl).split('\n')) {
    if (!line.trim()) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    const text = String(msg?.text ?? '').trim();
    const pictures = Array.isArray(msg?.attachments) ? msg.attachments.filter((x) => x && /^image\/(png|jpeg|webp|gif)$/.test(x.mediaType || '') && typeof x.data === 'string' && x.data.length < 7000000).slice(0, 4) : [];
    if (!text && !pictures.length) continue;
    const blocks = [{ type: 'text', text: `[HUMAN TIER 0 DIRECT MESSAGE — sent while you were working; authoritative steering]\n${text || '(See attached screenshot(s).)'}` }];
    for (const pic of pictures) blocks.push({ type: 'image', source: { type: 'base64', media_type: pic.mediaType, data: pic.data } });
    const last = messages[messages.length - 1];
    if (last && last.role === 'user' && Array.isArray(last.content)) last.content.push(...blocks);
    else messages.push({ role: 'user', content: blocks });
    console.error(`[claude-agent] human message received and delivered to controller: ${clip(text || '(screenshot)', 300)}${pictures.length ? ` [+${pictures.length} screenshot(s)]` : ''}`);
  }
}
let answer = '', modelId = want;
for (let step = 1; step <= maxSteps; step++) {
  drainHumanMessages();
  if (tierMode) fs.writeSync(2, `[claude-agent] waiting step ${step}/${maxSteps} for Opus model response\n`);
  // One ephemeral prompt-cache breakpoint at the end of the growing prefix. Earlier
  // turns/tools become cache reads on the next step instead of full-price input.
  // Markers are applied only to this request copy so they never accumulate past
  // Anthropic's per-request breakpoint limit.
  let requestMessages = messages;
  if (tierMode) {
    requestMessages = structuredClone(messages);
    const last = requestMessages[requestMessages.length - 1];
    if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }];
    if (Array.isArray(last.content) && last.content.length) last.content[last.content.length - 1].cache_control = { type: 'ephemeral' };
  }
  const r = await converse({ model: want, effort, messages: requestMessages, maxTokens, tools });
  if (!r.ok) { fs.writeSync(2, `Anthropic ${r.status}: ${r.error}\n`); process.exit(1); }
  modelId = r.model; add(r.usage);
  const processedInput = (Number(r.usage?.input_tokens) || 0) + (Number(r.usage?.cache_read_input_tokens) || 0) + (Number(r.usage?.cache_creation_input_tokens) || 0);
  console.error(`[claude-agent] step ${step}/${maxSteps} ${r.model} stop=${r.stop_reason} in=${processedInput} fresh=${r.usage?.input_tokens ?? 0} cache_read=${r.usage?.cache_read_input_tokens ?? 0} cache_write=${r.usage?.cache_creation_input_tokens ?? 0} out=${r.usage?.output_tokens} thinking=${r.usage?.output_tokens_details?.thinking_tokens ?? 0} ${r.ms}ms`);
  const uses = r.content.filter((b) => b.type === 'tool_use');
  const text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (uses.length) {
    messages.push({ role: 'assistant', content: r.content });
    const results = [];
    for (const u of uses) {
      const out = tool(u.name, u.input || {}), textOut = typeof out === 'string';
      console.error(`[claude-agent] tool ${u.name} ${JSON.stringify(u.input || {}).slice(0, 200)} -> ${textOut ? out.replace(/\s+/g, ' ').slice(0, 180) : `[${out.blocks.length} content blocks: image loaded]`}`);
      results.push({ type: 'tool_result', tool_use_id: u.id, content: textOut ? out : out.blocks, is_error: textOut && out.startsWith('ERROR:') });
    }
    messages.push({ role: 'user', content: results });
    if (text.trim()) console.error(`[claude-agent] interim text: ${clip(text.trim(), 1000)}`);
    continue;
  }
  if (!text.trim() && r.stop_reason === 'max_tokens') {
    // A long Extra-high reasoning pass can exhaust one response's output ceiling
    // before emitting any text/tool call. That is not a terminal failure: keep the
    // conversation and continue in the next response instead of killing the run.
    console.error(`[claude-agent] response ${step} reached max_tokens during thinking only; continuing the same run in a new response`);
    if (Array.isArray(r.content) && r.content.length) messages.push({ role: 'assistant', content: r.content });
    messages.push({ role: 'user', content: [{ type: 'text', text: '[CONTINUATION REQUIRED] Your previous response exhausted its per-response output ceiling during reasoning and emitted no action. Continue the same task from where you left off. Now take the next concrete tool action or give the final answer; do not restart your analysis.' }] });
    continue;
  }
  answer = text;
  break;
}
if (!answer.trim()) { console.error('[claude-agent] no final answer within max steps'); console.error(`__USAGE__ ${JSON.stringify({ model: modelId, steps: maxSteps, total })}`); process.exit(3); }
process.stdout.write(`${answer}\n`);
console.error(`__USAGE__ ${JSON.stringify({ model: modelId, effort: effort || null, steps: messages.filter((m) => m.role === 'assistant').length, total })}`);
