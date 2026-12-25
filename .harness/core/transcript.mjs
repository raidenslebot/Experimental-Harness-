// Reads the app's own record of a conversation: what a mind was asked, which tools it called, and what each step cost.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, sha, STATE, writeJson } from './util.mjs';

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
// The same in parts, however large the file is: a conversation of months is longer than any text the program can hold. Every
// part ends with a whole line. A single line beyond what anybody could have written is stepped over.
const PART = 2 ** 23, LONGEST = 2 ** 27;
export function* parts(file, from = 0) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return; }
  try {
    const size = fs.fstatSync(fd).size, b = Buffer.allocUnsafe(PART); let at = size < from ? 0 : from, held = [], long = 0;
    while (at < size) {
      const got = fs.readSync(fd, b, 0, PART, at); if (!got) return;
      const end = b.lastIndexOf(10, got - 1) + 1; at += got;
      if (!end) { long += got; if (long <= LONGEST) held.push(Buffer.from(b.subarray(0, got))); else held = []; continue; }
      const all = Buffer.concat([...held, b.subarray(0, end)]);
      yield { text: all.toString('utf8', long > LONGEST ? all.indexOf(10) + 1 : 0), next: at - got + end };
      held = got > end ? [Buffer.from(b.subarray(end, got))] : []; long = got - end;
    }
  } finally { fs.closeSync(fd); }
}
export function* parseLines(text) {
  for (const line of text.split('\n')) {
    if (line[0] !== '{') continue;
    try { yield JSON.parse(line); } catch { /* a damaged line */ }
  }
}
// read: is told how far everything has been read.
export function* events(file, from = 0, read = () => {}) { for (const p of parts(file, from)) { yield* parseLines(p.text); read(p.next); } }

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

// What is known about one conversation, kept in memory and brought up to date by reading only what was added. Where every
// event is a process of its own, what a large one held is also kept on disk, so that nobody reads all of it twice.
const followed = new Map(), MOST = 200, LARGE = 2 ** 25, WHOLE = 2000;
const fresh = () => ({ from: 0, prompt: '', calls: [], byCall: new Map(), steps: new Map(), last: null, compactions: 0, title: '' });
const kept = (file) => path.join(STATE, 'followed', `${sha(path.resolve(file)).slice(0, 16)}.json`);
// The first line never changes; a file that begins differently is another conversation.
const head = (file) => { const b = Buffer.alloc(4096), fd = fs.openSync(file, 'r'); try { return sha(b.toString('latin1', 0, fs.readSync(fd, b, 0, 4096, 0))); } finally { fs.closeSync(fd); } };
function known(file, size) {
  if (size < LARGE) return null;
  const k = readJson(kept(file), null); if (!k || !(k.from <= size) || k.head !== head(file)) return null;
  const steps = new Map(k.steps.map((x) => [x.id, x]));
  return { ...fresh(), from: k.from, prompt: k.prompt, compactions: k.compactions, title: k.title, calls: k.calls, byCall: new Map(k.calls.slice(-WHOLE).map((c) => [c.id, c])), steps, last: steps.get(k.last) || null };
}
export function follow(file) {
  let f = followed.get(file), size = 0; try { size = fs.statSync(file).size; } catch { /* not there yet */ }
  if (f && size < f.from) f = null;
  f ||= known(file, size) || fresh();
  followed.delete(file); followed.set(file, f);
  if (followed.size > MOST) followed.delete(followed.keys().next().value);
  const from = f.from;
  for (const p of parts(file, f.from)) { for (const e of parseLines(p.text)) take(f, e); f.from = p.next; }
  if (f.from - from > LARGE) try { writeJson(kept(file), { head: head(file), from: f.from, prompt: f.prompt, compactions: f.compactions, title: f.title, last: f.last?.id, steps: [...f.steps.values()], calls: f.calls.map((c) => slim({ ...c })) }); } catch { /* then it is read again next time */ }
  return f;
}
// Of an old call it is enough to know what was asked; what came back stays in the file.
const slim = (c) => { c.result = ''; const i = c.input; if (JSON.stringify(i).length > 1000) c.input = Object.fromEntries(Object.entries(i).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v.slice(0, 400)])); return c; };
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
      if (f.calls.length > WHOLE) { const old = f.calls[f.calls.length - WHOLE - 1]; f.byCall.delete(old.id); slim(old); }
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
