// The process that stays: it answers every event and every question of a whole conversation in a few milliseconds, because
// nothing has to be started, opened or read again. It only holds the connection; the thinking happens in run/brain.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { CODE, HOME, now, read, release, STATE, writeJson } from '../core/util.mjs';
import { seated } from '../core/seats.mjs';
import { value } from '../core/values.mjs';
import { isOff } from '../off.mjs';
import { blind } from './blind.mjs';
import { logError } from './memo.mjs';
import { asking } from './passes.mjs';

export const TOOL = {
  name: 'h',
  description: 'The harness: finds code in the whole project, remembers, checks, leads. q holds one command per line; ask everything you already know you need in ONE call, answers come in the same order. text holds longer text for the last line (a program, a review, a character, a brief to check).\ndo: a program as the text that takes many steps by itself and returns only the result; h help do first | find <name> | show <Owner.Name or file:10-40> | uses <name> | outline <file> | path <part of a name> | tree <type> | map [folder] | pack "<task>" | more <id> [words] | check - | lessons <words> | learn "<rule>" --id <x> --when "<...>" --proof "<...>" | try, why, guess, dream | minds, recall <Name> "<words>" | usage | help lists all, help <command> explains one.',
  inputSchema: { type: 'object', properties: { q: { type: 'string', description: 'One command per line' }, text: { type: 'string', description: 'Longer text for the last command' } }, required: ['q'] },
};
const LIVE = path.join(HOME, 'state', 'live'), starts = (dir) => fs.existsSync(path.join(dir, 'run', 'brain.mjs'));
// The code that answers from now on. A published version never changes; where the files themselves run, a mark tells when they did:
// the renewed mark and a stamp of every code file, so a change of any file (also one only imported by another) starts a new thread.
const KEEP = /\.(mjs|js|json)$/, KEPT_OUT = new Set(['state', 'ledger', 'lessons', 'tests', 'node_modules']);
// The list of code files is kept between calls and walked again only when a folder changed (a file added, removed or renamed changes its folder's time).
// A change of a file's own content shows in its time and size, which are read on every call.
let listed = null;
const mtime = (f) => fs.promises.stat(f).then((st) => st.mtimeMs, () => -1);
async function list(dir) {
  const files = [], dirs = [];
  const walk = async (d) => {
    const mt = await mtime(d); dirs.push([d, mt]);
    for (const e of await fs.promises.readdir(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!(d === dir && KEPT_OUT.has(e.name))) await walk(f); } else if (KEEP.test(e.name)) files.push(f);
    }
  };
  await walk(dir);
  return { dir, files, dirs };
}
async function stamp(dir) {
  try {
    const same = listed && listed.dir === dir && (await Promise.all(listed.dirs.map(([d]) => mtime(d)))).every((m, i) => m === listed.dirs[i][1]);
    if (!same) listed = await list(dir);
    const sts = await Promise.all(listed.files.map((f) => fs.promises.stat(f)));
    return createHash('sha1').update(listed.files.map((f, i) => `${path.relative(dir, f)}:${sts[i].mtimeMs}:${sts[i].size}`).join('\n')).digest('hex');
  } catch { return 'busy'; }
}
async function newest() {
  const v = process.env.HARNESS_LIVE === 'work' ? '' : (read(path.join(LIVE, 'current')) || '').trim(), dir = path.join(LIVE, v);
  if (v && starts(dir)) return { dir, mark: v };
  const home = process.env.HARNESS_LIVE === 'work' ? CODE : HOME;
  return { dir: home, mark: `${read(path.join(LIVE, 'renewed')) || 'files'} ${await stamp(home)}` };
}
// What can take over when not even the newest one starts: the files themselves, then the versions that ran before.
const others = (dir) => { let old = []; try { old = fs.readdirSync(LIVE).map((d) => path.join(LIVE, d)).filter(starts).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); } catch { /* nothing was published yet */ } return [HOME, ...old].filter((d) => d !== dir); };

let brain = null, starting = null, failed = '', broke = '', count = 0;
const threads = new Set(), wait = (ms) => new Promise((done) => { setTimeout(done, ms).unref(); });
// A start may take this many times the patience for one event, because on a busy computer it is the slowest step of all.
const START = 30;
function wake({ dir, mark }, reload = false) {
  const pulse = new SharedArrayBuffer(4), w = new Worker(path.join(dir, 'run', 'brain.mjs'), { env: { ...process.env, HARNESS_HOME: HOME }, stdout: true, workerData: { pulse, reload } }), b = { dir, mark, w, open: new Map(), pulse: new Int32Array(pulse), beats: 0, owes: 0 };
  const most = value('serve.patience'), late = most ? setTimeout(() => w.terminate(), START * most * 1000) : null;
  threads.add(w);
  // Whatever the thread prints must not get between the answers.
  w.stdout.on('data', (d) => process.stderr.write(d));
  b.ready = new Promise((ok, no) => {
    w.on('message', (m) => { b.owes = 0; if (m.ready) { clearTimeout(late); b.holder = m.holder; ok(b); return; } b.open.get(m.id)?.end(m); if (b.old && !b.open.size) w.terminate(); });
    const lost = (e) => {
      if (b.gone) return;
      b.gone = true; clearTimeout(late); threads.delete(w); no(e); if (brain === b) brain = null;
      if (!b.old || b.open.size) logError(e, 'serve');
      // What it held is free again. Nobody else could know that it is gone, because its process lives on.
      try { release(b.holder); } catch (error) { logError(error, 'serve'); }
      const left = [...b.open.values()]; b.open.clear(); again(left);
    };
    w.on('error', lost); w.on('exit', (code) => lost(new Error(`the thread ended with ${code}`)));
  });
  b.ready.catch(() => {});
  return b;
}
const retire = (b) => { if (b) { b.old = true; if (!b.open.size) b.w.terminate(); } };
async function ready() {
  const v = await newest();
  if (brain && [brain.mark, failed].includes(v.mark)) return brain;
  starting ||= (async () => {
    try { const b = await wake(v, !!brain).ready; retire(brain); brain = b; failed = ''; broke = ''; } catch (e) {
      // A version that can't even start never replaces one that works, and says why it did not load.
      failed = v.mark; broke = `${e?.name || 'Error'}: ${String(e?.message || e).split('\n')[0]}`;
      for (const dir of brain ? [] : others(v.dir)) try { brain = await wake({ dir, mark: v.mark }).ready; break; } catch { /* the next one */ }
      if (!brain) throw e;
    } finally { starting = null; }
  })();
  await starting; return brain;
}
// Without an answer, what could change something is refused; everything else goes on.
const nothing = (kind, data, why) => (kind === 'event' ? JSON.stringify(isOff() ? {} : blind(data, why)) : 'The harness had to start again. Ask once more.');
// From the first message without an answer on, a thread owes a sign of life.
function post(b, m) { if (!b.owes) { b.owes = performance.now(); b.beats = Atomics.load(b.pulse, 0); } b.w.postMessage(m); }
// It hangs if it has owed one since then, and no long work gave a sign in between.
function hangs(b, since) {
  if (!b.owes || b.owes > since) return false;
  const n = Atomics.load(b.pulse, 0); if (n === b.beats) return true;
  b.beats = n; b.owes = performance.now(); return false;
}
async function hand(q) {
  let b; try { b = await ready(); } catch (e) { q.fail(e); return; }
  if (q.over) return;
  count += 1; q.tries += 1; q.b = b; q.id = count; b.open.set(count, q); post(b, { id: count, kind: q.kind, data: q.data }); q.since = q.kind === 'event' ? performance.now() : 0;
}
// A thread is gone, and everyone it still owed an answer asks again: one after the other, so that whoever brought it down
// takes nobody along, and first of all those it was not busy with. Nobody waits for a slow one longer than for an event.
async function again([first, ...rest]) {
  for (const q of [...rest, first]) if (q && !q.over) { if (q.tries > 1) q.end({ ok: q.kind === 'event', text: nothing(q.kind, q.data, 'its process ended') }); else { hand(q); await Promise.race([q.settled, wait((value('serve.patience') || 1) * 1000)]); } }
}
function ask(kind, data) {
  const q = { kind, data, tries: 0, since: 0 }, most = value('serve.patience') * 1000; let timer = null;
  q.settled = new Promise((done, no) => {
    const over = (fn) => (x) => { if (q.over) return; q.over = true; clearTimeout(timer); q.b?.open.delete(q.id); fn(x); };
    q.end = over(done); q.fail = over(no);
    // Nobody waits for an event that takes too long. A question may take its time, as long as its thread still answers a sign of
    // life in between: whoever asks does nothing else until the answer comes, so no event would ever show that it hangs.
    const look = () => { const { b } = q; if (b && !b.gone) { if (hangs(b, q.since)) b.w.terminate(); else if (kind === 'ask') { post(b, { id: 0, kind: 'alive' }); q.since = performance.now(); } } };
    if (most) timer = kind === 'ask' ? setInterval(look, most) : setTimeout(() => { look(); logError(new Error(`${data.hook_event_name} ${data.tool_name || ''} took longer than ${most / 1000} s`), 'serve'); q.end({ ok: true, text: nothing(kind, data, `it took longer than ${most / 1000} s`) }); }, most);
  });
  hand(q); return q.settled;
}

const callers = new Map();
async function answer(m) {
  const { method, params = {} } = m;
  if (method === 'initialize') return { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'h', version: (read(path.join(CODE, 'VERSION')) || '0').trim() } };
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'ping') return {};
  if (method === 'tools/call') {
    const a = params.name === 'event' ? seated(params.arguments || {}) : params.arguments || {};
    if (params.name === 'event') {
      if (a.tool_name === 'mcp__h__h' && a.tool_use_id) { callers.set(a.tool_use_id, { id: a.agent_id || '', role: a.agent_type || '', session: a.session_id || '', transcript: a.transcript_path || '', cwd: a.cwd || '' }); if (callers.size > 500) callers.delete(callers.keys().next().value); }
      const r = await ask('event', a); return { content: [{ type: 'text', text: r.text }] };
    }
    if (params.name === 'h') { const id = params._meta?.['claudecode/toolUseId']; let who = (id && callers.get(id)) || {}; callers.delete(id); if (!who.transcript) who = asking(id, who); const r = await ask('ask', { q: a.q, text: a.text, who }), late = broke ? `The new code did not load, so the version before answers. Why: ${broke}. Mend the file and the next call takes it.\n\n` : ''; return { content: [{ type: 'text', text: late + r.text }], ...(r.ok ? {} : { isError: true }) }; }
  }
  return null;
}
export function serve() {
  // Where the harness was taken out, a conversation that is still open doesn't bring its folder back.
  const beat = () => { try { if (fs.existsSync(path.join(HOME, 'h.mjs'))) writeJson(path.join(STATE, 'serve.json'), { pid: process.pid, at: now(), code: brain?.dir || '' }); } catch { /* the folder is busy */ } };
  const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  beat(); setInterval(beat, 30000).unref(); ready().then(beat, (e) => logError(e, 'serve'));
  let rest = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    rest += d; const all = rest.split('\n'); rest = all.pop();
    for (const l of all) {
      if (!l.trim()) continue;
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.id === undefined || !m.method) continue;
      answer(m).then((r) => send(r ? { id: m.id, result: r } : { id: m.id, error: { code: -32601, message: 'Unknown method' } }), (e) => { logError(e, `serve ${m.method}`); send(m.method === 'tools/call' ? { id: m.id, result: { content: [{ type: 'text', text: m.params?.name === 'event' ? nothing('event', m.params.arguments || {}, e) : `The harness itself failed: ${e?.message || e}` }], isError: m.params?.name !== 'event' } } : { id: m.id, error: { code: -32603, message: String(e?.message || e) } }); });
    }
  });
  return new Promise((done) => { process.stdin.on('end', () => done(0)); process.stdin.on('close', () => done(0)); }).then(leave);
}
// The conversation is over. A thread that waits for another program just then can't be ended, and the process would wait with it.
async function leave() {
  // Ended on purpose, so it is no error, and nobody else takes over.
  if (brain) brain.gone = true;
  const all = await Promise.race([Promise.all([...threads].map((w) => w.terminate())), new Promise((done) => { setTimeout(done, 500); })]);
  if (all) process.exit(0); else process.kill(process.pid, 'SIGKILL');
}
