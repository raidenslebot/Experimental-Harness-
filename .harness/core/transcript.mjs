// Reads the app's own record of a conversation: what a mind was asked, which tools it called, and what each step cost.
import fs from 'node:fs';
import path from 'node:path';

export const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : textOf(b.content))).filter(Boolean).join('\n'));

// The whole lines of a file from a byte offset on, and the offset after them. A line still being written waits for next time.
export function tail(file, from = 0) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { text: '', next: from, size: 0 }; }
  try {
    const size = fs.fstatSync(fd).size, start = size < from ? 0 : from, b = Buffer.alloc(size - start);
    let got = 0;
    while (got < b.length) { const n = fs.readSync(fd, b, got, b.length - got, start + got); if (!n) break; got += n; }
    const end = b.lastIndexOf(10, got - 1) + 1;
    return { text: b.toString('utf8', 0, end), next: start + end, size };
  } finally { fs.closeSync(fd); }
}
export function* parseLines(text) {
  for (const line of text.split('\n')) {
    if (line[0] !== '{') continue;
    try { yield JSON.parse(line); } catch { /* a damaged line */ }
  }
}
export const events = (file, from = 0) => parseLines(tail(file, from).text);

// What one request took: fresh input, input read from the cache, input written to it (for five minutes or an hour), output.
const used = (u) => ({ input: u.input_tokens || 0, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0, hour: u.cache_creation?.ephemeral_1h_input_tokens || 0, output: u.output_tokens || 0 });
const higher = (a, b) => { for (const k of ['input', 'read', 'write', 'hour', 'output']) a[k] = Math.max(a[k], b[k]); return a; };
// Use per message id. The same message can be written several times, so each id counts once, at its highest values.
export function usageOf(source) {
  const byId = new Map();
  for (const e of typeof source === 'string' ? events(source) : source) {
    if (e.type !== 'assistant' || !e.message?.usage) continue;
    const m = byId.get(e.message.id) || { model: e.message.model, input: 0, read: 0, write: 0, hour: 0, output: 0, at: e.timestamp };
    byId.set(e.message.id, higher(m, used(e.message.usage)));
  }
  return byId;
}

// What is known about one conversation, kept in memory and brought up to date by reading only what was added.
const followed = new Map(), MOST = 200;
const fresh = () => ({ from: 0, prompt: '', calls: [], byCall: new Map(), steps: new Map(), last: null, compactions: 0, title: '' });
export function follow(file) {
  let f = followed.get(file);
  const { text, next, size } = tail(file, f?.from || 0);
  if (!f || size < f.from) { f = fresh(); if (size && !text && next) return f; }
  followed.delete(file); followed.set(file, f);
  if (followed.size > MOST) followed.delete(followed.keys().next().value);
  if (text) for (const e of parseLines(text)) take(f, e);
  f.from = next;
  return f;
}
function take(f, e) {
  const content = e.message?.content, at = Date.parse(e.timestamp) || 0;
  if (e.type === 'system' && e.subtype === 'compact_boundary') f.compactions += 1;
  if (e.type === 'user' && !f.prompt && !e.isMeta) { const t = textOf(content); if (t && !(Array.isArray(content) && content.some((b) => b.type === 'tool_result'))) f.prompt = t; }
  if (e.type === 'assistant' && e.message?.usage) {
    const s = f.steps.get(e.message.id) || { id: e.message.id, model: e.message.model, input: 0, read: 0, write: 0, hour: 0, output: 0, at, calls: 0 };
    higher(s, used(e.message.usage)); s.at = Math.max(s.at, at);
    f.steps.set(s.id, s);
    f.last = s;
  }
  if (!Array.isArray(content)) return;
  for (const b of content) {
    if (b.type === 'tool_use' && !f.byCall.has(b.id)) {
      const c = { id: b.id, step: e.message.id, at, name: b.name, input: b.input || {}, ok: null, result: '', done: 0 };
      f.calls.push(c); f.byCall.set(b.id, c);
      const s = f.steps.get(e.message.id); if (s) s.calls += 1;
    }
    if (b.type === 'tool_result') { const c = f.byCall.get(b.tool_use_id); if (c && c.ok === null) { c.ok = !b.is_error; c.result = textOf(b.content); c.done = at; } }
  }
}
export const forgetTranscripts = () => followed.clear();

export const agentFile = (transcript, id) => path.join(transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${id}.jsonl`);
export const isAgentFile = (f) => /[\\/](?:subagents|workflows)[\\/]|[\\/]agent-/.test(f);
// The app's note on a mind: { agentType, toolUseId, parentAgentId, spawnDepth, model, isFork, description }.
export function agentMeta(transcript, id) {
  try { return JSON.parse(fs.readFileSync(agentFile(transcript, id).replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { return null; }
}
