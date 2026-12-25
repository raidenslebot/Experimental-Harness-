// Reads the app's own record of a conversation: what a mind was asked, which tools it called, and what each step cost.
import fs from 'node:fs';
import path from 'node:path';
import { read, write } from './store.mjs';
import { STATE } from './places.mjs';
import { beat } from './pulse.mjs';
import { noteOn, seat, seatOfRecord } from './seats.mjs';
import { sha } from './text.mjs';

export const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : textOf(b.content))).filter(Boolean).join('\n'));

// A conversation can grow larger than any text the program can hold, so its record is read in pieces, one whole line at a time.
// "at" says from which byte on, and afterwards where the last whole line ended. A line still being written waits for next time.
const PIECE = 2 ** 22, LONGEST = 2 ** 28;
export function* linesFrom(file, at = {}) {
  const from = at.from || 0; Object.assign(at, { next: from, size: 0 });
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return; }
  try {
    at.size = fs.fstatSync(fd).size; if (at.size < from) at.next = 0;
    const b = Buffer.allocUnsafe(Math.min(PIECE, Math.max(1, at.size - at.next))); let pos = at.next, held = [], size = 0;
    while (pos < at.size) {
      const n = fs.readSync(fd, b, 0, Math.min(b.length, at.size - pos), pos); if (!n) break; beat();
      const piece = b.subarray(0, n); let start = 0;
      for (let end = piece.indexOf(10); end >= 0; end = piece.indexOf(10, start)) {
        const last = piece.subarray(start, end), whole = size + last.length <= LONGEST ? (size ? Buffer.concat([...held, last]) : last).toString('utf8') : '';
        held = []; size = 0; start = end + 1; at.next = pos + start;
        if (whole) yield whole;
      }
      if (start < n) { size += n - start; if (size <= LONGEST) held.push(Buffer.from(piece.subarray(start))); else held = []; }
      pos += n;
    }
  } finally { fs.closeSync(fd); }
}
export function* parseLines(lines) {
  for (const line of typeof lines === 'string' ? lines.split('\n') : lines) {
    if (line[0] !== '{') continue;
    try { yield JSON.parse(line); } catch { /* a damaged line */ }
  }
}
export const events = (file, at) => parseLines(linesFrom(file, at));
// The end of a record, at most this many bytes of it.
export function tail(file, most) {
  let size = 0; try { size = fs.statSync(file).size; } catch { return []; }
  return [...linesFrom(file, { from: Math.max(0, size - most) })];
}
const stamp = (e) => Date.parse(e.timestamp) || 0;
export function begunAt(file) { for (const e of events(file)) if (stamp(e)) return stamp(e); return 0; }
// From which byte on a record holds everything since a moment. Records only grow, so the place is found by halving, and
// what lies hours back in a long conversation is never read again. Lines can be written a little out of order: hence the margin.
const MARGIN = 6e5;
export function placeOf(file, since) {
  let low = 0, high = 0; try { high = fs.statSync(file).size; } catch { return 0; }
  if (!(since > MARGIN)) return 0;
  while (high - low > PIECE) {
    const middle = Math.floor((low + high) / 2), at = { from: middle }; let first = true, found = 0, start = 0;
    for (const line of linesFrom(file, at)) {
      // The first one is the rest of a line.
      if (!first) { let e = null; try { e = JSON.parse(line); } catch { /* a damaged line */ } if (e && stamp(e)) { found = stamp(e); break; } }
      first = false; start = at.next; if (start >= high) break;
    }
    if (found && found < since - MARGIN) low = start; else high = middle;
  }
  return low;
}

// What one request took: fresh input, input read from the cache, input written to it (for five minutes or an hour), output.
const used = (u) => ({ input: u.input_tokens || 0, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0, hour: u.cache_creation?.ephemeral_1h_input_tokens || 0, output: u.output_tokens || 0 });
const higher = (a, b) => { for (const k of ['input', 'read', 'write', 'hour', 'output']) a[k] = Math.max(a[k], b[k]); return a; };
// Use per message id. The same message can be written several times, so each id counts once, at its highest values.
export function addUse(byId, e) {
  if (e.type !== 'assistant' || !e.message?.usage) return;
  const m = byId.get(e.message.id) || { model: e.message.model, input: 0, read: 0, write: 0, hour: 0, output: 0, at: e.timestamp };
  byId.set(e.message.id, higher(m, used(e.message.usage)));
}
export function usageOf(source) { const byId = new Map(); for (const e of typeof source === 'string' ? events(source) : source) addUse(byId, e); return byId; }

// Whoever works in a process of their own has a record of their own, and it doesn't lie below the one of the conversation.
export const agentFile = (transcript, id) => seat(id)?.record || path.join(transcript.replace(/\.jsonl$/, ''), 'subagents', `agent-${id}.jsonl`);
export const isAgentFile = (f) => /[\\/](?:subagents|workflows)[\\/]|[\\/]agent-/.test(f) || !!seatOfRecord(f);

// What is known about one conversation, kept in memory and brought up to date by reading only what was added. Of tier 1's own
// conversation, which can go on for weeks, only what somebody asks for later is kept: which files, which commands, what it cost.
const followed = new Map(), MOST = 200;
const fresh = (file) => ({ from: 0, prompt: '', calls: [], byCall: new Map(), steps: new Map(), last: null, compactions: 0, title: '', heard: [], said: '', slim: !isAgentFile(file) });
export function follow(file, each = null) {
  if (!fs.existsSync(file)) { followed.delete(file); return fresh(file); }
  const known = each ? null : followed.get(file) || recall(file), at = { from: known?.from || 0 }; let f = known || fresh(file);
  const lines = linesFrom(file, at);
  for (let l = lines.next(); !l.done; l = lines.next()) {
    // Shorter than it was: another conversation under the same name.
    if (at.size < at.from && f === known) f = fresh(file);
    for (const e of parseLines([l.value])) { take(f, e); each?.(e); }
  }
  if (at.size < at.from && f === known) f = fresh(file);
  f.from = at.next;
  followed.delete(file); followed.set(file, f);
  if (followed.size > MOST) followed.delete(followed.keys().next().value);
  remember(file, f);
  return f;
}
// Where every event is answered by a process of its own, a long conversation would be read from its beginning each time. So
// what was found in it is written down whenever enough was added, together with its last bytes, by which it is known again.
const WORTH = 2 ** 23, SIGN = 256;
const memo = (file) => path.join(STATE, 'followed', `${sha(path.resolve(file))}.json`);
function ending(file, to) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return ''; }
  try { const n = Math.min(SIGN, to), b = Buffer.alloc(n); return fs.readSync(fd, b, 0, n, to - n) === n ? sha(b) : ''; } finally { fs.closeSync(fd); }
}
function remember(file, f) {
  if (!f.slim || f.from - (f.saved || 0) < WORTH) return;
  const { byCall, steps, last, ...rest } = f;
  f.saved = f.from;
  try { write(memo(file), JSON.stringify({ ...rest, saved: f.from, sign: ending(file, f.from), steps: [...steps.values()], last: last?.id || '' })); } catch { /* it costs time, nothing else */ }
}
function recall(file) {
  let size = 0; try { size = fs.statSync(file).size; } catch { return null; }
  if (size < WORTH || isAgentFile(file)) return null;
  let m = null; try { m = JSON.parse(read(memo(file)) || 'null'); } catch { /* it is made again */ }
  if (!m || m.from > size || m.sign !== ending(file, m.from)) return null;
  const steps = new Map(m.steps.map((s) => [s.id, s]));
  return { ...m, steps, last: steps.get(m.last) || null, byCall: new Map(m.calls.map((c) => [c.id, c])) };
}
const CUT = 1000, KEPT = ['file_path', 'notebook_path', 'command'];
const slim = (input) => Object.fromEntries(KEPT.filter((k) => typeof input?.[k] === 'string').map((k) => [k, input[k].slice(0, CUT)]));
function take(f, e) {
  const content = e.message?.content, at = Date.parse(e.timestamp) || 0;
  if (e.type === 'system' && e.subtype === 'compact_boundary') f.compactions += 1;
  if (e.type === 'user' && !e.isMeta && !(f.slim && f.prompt)) { const t = textOf(content); if (t && !e.isCompactSummary && !(Array.isArray(content) && content.some((b) => b.type === 'tool_result'))) { if (!f.prompt) f.prompt = t; else f.heard.push({ at, text: t }); } }
  // A message that reached somebody in the middle of their work. What the app copies over from the lead's own conversation at every
  // wake-up was never said to them: it is marked forwardedIntent, and each condensing brought all of those copies back.
  if (!f.slim && e.type === 'attachment' && e.attachment?.type === 'queued_command' && e.attachment.commandMode !== 'task-notification') { const t = textOf(e.attachment.prompt); if (t && !e.attachment.forwardedIntent) f.heard.push({ at, text: t }); }
  if (!f.slim && e.type === 'assistant') { const t = (Array.isArray(content) ? content : []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(); if (t) f.said = t; }
  if (e.type === 'assistant' && e.message?.usage) {
    const s = f.steps.get(e.message.id) || { id: e.message.id, model: e.message.model, input: 0, read: 0, write: 0, hour: 0, output: 0, at, calls: 0 };
    higher(s, used(e.message.usage)); s.at = Math.max(s.at, at);
    f.steps.set(s.id, s);
    f.last = s;
  }
  if (!Array.isArray(content)) return;
  for (const b of content) {
    if (b.type === 'tool_use' && !f.byCall.has(b.id)) {
      const c = { id: b.id, step: e.message.id, at, name: b.name, input: f.slim ? slim(b.input) : b.input || {}, ok: null, result: '', done: 0 };
      f.calls.push(c); f.byCall.set(b.id, c);
      const s = f.steps.get(e.message.id); if (s) s.calls += 1;
    }
    if (b.type === 'tool_result') { const c = f.byCall.get(b.tool_use_id); if (c && c.ok === null) { c.ok = !b.is_error; if (!f.slim) c.result = textOf(b.content); c.done = at; } }
  }
}
export const forgetTranscripts = () => followed.clear();

// The app's note on a mind: { agentType, toolUseId, parentAgentId, spawnDepth, model, isFork, description }.
export function agentMeta(transcript, id) {
  if (seat(id)) return noteOn(id);
  try { return JSON.parse(fs.readFileSync(agentFile(transcript, id).replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { return null; }
}
