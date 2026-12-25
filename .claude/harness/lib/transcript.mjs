// Reads Claude Code transcripts: what an agent was asked, which tools it called, and what it cost.
import fs from 'node:fs';
import path from 'node:path';

export const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : textOf(b.content))).filter(Boolean).join('\n'));

// The whole lines of a file from a byte offset on, and the offset after them. A line still being written waits for next time.
export function tail(file, from = 0) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { text: '', next: from }; }
  try {
    const size = fs.fstatSync(fd).size;
    const start = size < from ? 0 : from;
    const b = Buffer.alloc(size - start);
    let got = 0;
    while (got < b.length) { const n = fs.readSync(fd, b, got, b.length - got, start + got); if (!n) break; got += n; }
    const end = b.lastIndexOf(10, got - 1) + 1;
    return { text: b.toString('utf8', 0, end), next: start + end };
  } finally { fs.closeSync(fd); }
}
export function* parseLines(text) {
  for (const line of text.split('\n')) {
    if (line[0] !== '{') continue;
    try { yield JSON.parse(line); } catch { /* a damaged line */ }
  }
}
export const events = (file, from = 0) => parseLines(tail(file, from).text);

// Tool calls in order, each with whether it succeeded, plus the first prompt.
export function readCalls(file) {
  const calls = [];
  const byId = new Map();
  let prompt = '';
  for (const e of events(file)) {
    const content = e.message?.content;
    if (e.type === 'user' && !prompt && !e.isMeta) { const t = textOf(content); if (t && !(Array.isArray(content) && content.some((b) => b.type === 'tool_result'))) prompt = t; }
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b.type === 'tool_use') { const c = { id: b.id, name: b.name, input: b.input || {}, ok: null, result: '' }; calls.push(c); byId.set(b.id, c); }
      if (b.type === 'tool_result') { const c = byId.get(b.tool_use_id); if (c) { c.ok = !b.is_error; c.result = textOf(b.content); } }
    }
  }
  return { prompt, calls };
}

// Token use per message id. The same message can be written several times, so each id counts once, at its highest values.
export function usageOf(source) {
  const byId = new Map();
  for (const e of typeof source === 'string' ? events(source) : source) {
    const u = e.type === 'assistant' && e.message?.usage;
    if (!u) continue;
    const m = byId.get(e.message.id) || { model: e.message.model, input: 0, read: 0, write: 0, output: 0, at: e.timestamp };
    m.input = Math.max(m.input, u.input_tokens || 0); m.read = Math.max(m.read, u.cache_read_input_tokens || 0);
    m.write = Math.max(m.write, u.cache_creation_input_tokens || 0); m.output = Math.max(m.output, u.output_tokens || 0);
    byId.set(e.message.id, m);
  }
  return byId;
}

export const agentFile = (transcript, agentId) => path.join(transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${agentId}.jsonl`);
export const isAgentFile = (f) => /[\\/](?:subagents|workflows)[\\/]|[\\/]agent-/.test(f);
