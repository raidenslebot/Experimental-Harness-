// Local Anthropic /v1/messages capture proxy for frame slice-1 probes (private server, no Claude spend).
// Scripted tool_use replies are chosen from the last user message text; every request is saved to <outdir>/NNN.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.argv[2] || 47931);
const outdir = process.argv[3] || path.join(import.meta.dirname, 'capture');
fs.mkdirSync(outdir, { recursive: true });
let counter = 0;

const ev = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

function textReply(model, text = 'ok') {
  return [
    ev('message_start', { type: 'message_start', message: { model, id: 'msg_proxy_' + Date.now(), type: 'message', role: 'assistant', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 }, output_tokens: 1 } } }),
    ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    ev('content_block_stop', { type: 'content_block_stop', index: 0 }),
    ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { input_tokens: 100, output_tokens: 1 } }),
    ev('message_stop', { type: 'message_stop' }),
  ].join('');
}

function toolReply(model, name, input, id) {
  const json = JSON.stringify(input);
  return [
    ev('message_start', { type: 'message_start', message: { model, id: 'msg_proxy_' + Date.now(), type: 'message', role: 'assistant', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 }, output_tokens: 1 } } }),
    ev('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } }),
    ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: json } }),
    ev('content_block_stop', { type: 'content_block_stop', index: 0 }),
    ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { input_tokens: 100, output_tokens: 1 } }),
    ev('message_stop', { type: 'message_stop' }),
  ].join('');
}

function blocks(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}
function lastUser(body) {
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  // The frame desk is the last message of a request but is not what the user said: skip it.
  const isDesk = (m) => /^FRAME DESK/.test(blocks(m?.content).map((b) => (b?.type === 'text' ? String(b.text || '') : '')).join('').trimStart());
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i]?.role === 'user' && !isDesk(msgs[i])) return msgs[i];
  return null;
}
function decide(body) {
  const u = lastUser(body);
  const bs = blocks(u?.content);
  const hasToolResult = bs.some((b) => b && b.type === 'tool_result');
  if (hasToolResult) return { text: 'ok' };
  const text = bs.filter((b) => b?.type === 'text').map((b) => String(b.text || '')).join('\n');
  const id = 'toolu_probe_' + Date.now();
  if (text.includes('READ_BIG_FILE')) return { tool: 'read', input: { path: 'big.txt' }, id };
  if (text.includes('RUN_SHELL_BIG')) return { tool: 'shell', input: { command: "node -e \"process.stdout.write('y'.repeat(40000))\"" }, id };
  if (text.includes('READ_KEY')) return { tool: 'read', input: { path: 'C:/Users/x/.claude/.cgc/deepseek-key' }, id };
  if (text.includes('B2_SUBAGENT')) return { tool: 'subagent', input: { agent: 'worker', description: 'probe', prompt: 'Reply OK', model: 'anthropic/claude-opus-5-6' }, id };
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  const hasAssistant = msgs.some((m) => m?.role === 'assistant');
  if (text.includes('DUTY_ROOT')) return { text: 'D-0001 used in the final answer.\nI will run the checks next.\nThe proof is not verified yet.' };
  if (text.includes('DUTY_CHILD')) return { text: 'Child report: widget built.' };
  return { text: 'ok' };
}

const headerKeys = ['anthropic-version', 'anthropic-beta', 'content-type', 'accept', 'x-opencode-session-id', 'x-opencode-parent-session-id'];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = { _unparsed: raw.slice(0, 500) }; }
    const n = ++counter;
    const headers = {};
    for (const k of headerKeys) if (req.headers[k] !== undefined) headers[k] = req.headers[k];
    fs.writeFileSync(path.join(outdir, String(n).padStart(3, '0') + '.json'), JSON.stringify({ n, t: new Date().toISOString(), method: req.method, url: req.url, headers, body }, null, 1));
    if (req.method === 'POST' && /\/messages(\?|$)/.test(req.url)) {
      const d = decide(body);
      const model = body?.model || 'claude-opus-5-6';
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(d.tool ? toolReply(model, d.tool, d.input, d.id) : textReply(model, d.text));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'proxy: ' + req.method + ' ' + req.url } }));
  });
});
server.listen(port, '127.0.0.1', () => console.log('PROXY_READY ' + port));
