// The process that stays: it answers every event and every question of a whole conversation in a few milliseconds, because
// nothing has to be started, opened or read again. It only holds the connection; the thinking happens in run/brain.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { CODE, HOME, now, read, STATE, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { blind } from './blind.mjs';
import { logError } from './memo.mjs';

export const TOOL = {
  name: 'h',
  description: 'The harness: finds code in the whole project, remembers, checks, leads. q holds one command per line; ask everything you already know you need in ONE call, answers come in the same order. text holds longer text for the last line (a program, a review, a character, a brief to check).\ndo: a program as the text that takes many steps by itself and returns only the result; h help do first | find <name> | show <Owner.Name or file:10-40> | uses <name> | outline <file> | path <part of a name> | tree <type> | map [folder] | pack "<task>" | more <id> [words] | check - | lessons <words> | learn "<rule>" --id <x> --when "<...>" --proof "<...>" | try, why, guess, dream | minds, recall <Name> "<words>" | usage | help lists all, help <command> explains one.',
  inputSchema: { type: 'object', properties: { q: { type: 'string', description: 'One command per line' }, text: { type: 'string', description: 'Longer text for the last command' } }, required: ['q'] },
};
const LIVE = path.join(HOME, 'state', 'live'), starts = (dir) => fs.existsSync(path.join(dir, 'run', 'brain.mjs'));
// The code that answers from now on. A published version never changes; where the files themselves run, a mark tells when they did.
function newest() {
  const v = process.env.HARNESS_LIVE === 'work' ? '' : (read(path.join(LIVE, 'current')) || '').trim(), dir = path.join(LIVE, v);
  return v && starts(dir) ? { dir, mark: v } : { dir: process.env.HARNESS_LIVE === 'work' ? CODE : HOME, mark: read(path.join(LIVE, 'renewed')) || 'files' };
}
// What can take over when not even the newest one starts: the files themselves, then the versions that ran before.
const others = (dir) => { let old = []; try { old = fs.readdirSync(LIVE).map((d) => path.join(LIVE, d)).filter(starts).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs); } catch { /* nothing was published yet */ } return [HOME, ...old].filter((d) => d !== dir); };

let brain = null, starting = null, failed = '', count = 0;
function wake({ dir, mark }) {
  const w = new Worker(path.join(dir, 'run', 'brain.mjs'), { env: { ...process.env, HARNESS_HOME: HOME }, stdout: true }), b = { dir, mark, w, open: new Map(), heard: Date.now() };
  // Whatever the thread prints must not get between the answers.
  w.stdout.on('data', (d) => process.stderr.write(d));
  b.ready = new Promise((ok, no) => {
    w.on('message', (m) => { b.heard = Date.now(); if (m.ready) { ok(b); return; } const c = b.open.get(m.id); if (c) { b.open.delete(m.id); c.done(m); } if (b.old && !b.open.size) w.terminate(); });
    const lost = (e) => {
      if (b.gone) return;
      b.gone = true; no(e); if (brain === b) brain = null;
      if (!b.old || b.open.size) logError(e, 'serve');
      // Everyone it still owed an answer asks again. The one it was busy with goes last, in case it was that one's doing.
      const [first, ...rest] = b.open.values(); b.open.clear(); for (const c of [...rest, first]) c?.lost();
    };
    w.on('error', lost); w.on('exit', (code) => lost(new Error(`the thread ended with ${code}`)));
  });
  b.ready.catch(() => {});
  return b;
}
const retire = (b) => { if (b) { b.old = true; if (!b.open.size) b.w.terminate(); } };
async function ready() {
  const v = newest();
  if (brain && [brain.mark, failed].includes(v.mark)) return brain;
  starting ||= (async () => {
    try { const b = await wake(v).ready; retire(brain); brain = b; failed = ''; } catch (e) {
      // A version that can't even start never replaces one that works.
      failed = v.mark;
      for (const dir of brain ? [] : others(v.dir)) try { brain = await wake({ dir, mark: v.mark }).ready; break; } catch { /* the next one */ }
      if (!brain) throw e;
    } finally { starting = null; }
  })();
  await starting; return brain;
}
// Without an answer, what could change something is refused; everything else goes on.
const nothing = (kind, data, why) => (kind === 'event' ? JSON.stringify(blind(data, why)) : 'The harness had to start again. Ask once more.');
async function ask(kind, data, again = true) {
  const b = await ready();
  return new Promise((done) => {
    count += 1; const id = count, since = Date.now(), most = value('serve.patience');
    // Nobody waits for an event that takes too long. If nothing at all was heard since, the thread hangs and is replaced.
    const timer = kind === 'event' && most && setTimeout(() => { b.open.delete(id); logError(new Error(`${data.hook_event_name} ${data.tool_name || ''} took longer than ${most} s`), 'serve'); done({ ok: true, text: nothing(kind, data, `it took longer than ${most} s`) }); if (b.heard <= since) b.w.terminate(); }, most * 1000);
    // A question may take its time, as long as the thread still answers a sign of life in between. Whoever asks does nothing else
    // until the answer comes, so no event would ever show that the thread hangs.
    const watch = kind === 'ask' && most && setInterval(() => ask('event', { hook_event_name: 'Alive' }).catch(() => {}), most * 1000);
    const end = (r) => { clearTimeout(timer); clearInterval(watch); done(r); };
    b.open.set(id, { done: end, lost: () => end(again ? ask(kind, data, false) : { ok: kind === 'event', text: nothing(kind, data, 'its process ended') }) });
    b.w.postMessage({ id, kind, data });
  });
}

const callers = new Map();
async function answer(m) {
  const { method, params = {} } = m;
  if (method === 'initialize') return { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'h', version: (read(path.join(CODE, 'VERSION')) || '0').trim() } };
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'ping') return {};
  if (method === 'tools/call') {
    const a = params.arguments || {};
    if (params.name === 'event') {
      if (a.tool_name === 'mcp__h__h' && a.tool_use_id) { callers.set(a.tool_use_id, { id: a.agent_id || '', role: a.agent_type || '', session: a.session_id || '', transcript: a.transcript_path || '', cwd: a.cwd || '' }); if (callers.size > 500) callers.delete(callers.keys().next().value); }
      const r = await ask('event', a); return { content: [{ type: 'text', text: r.text }] };
    }
    if (params.name === 'h') { const id = params._meta?.['claudecode/toolUseId'], who = callers.get(id) || {}; callers.delete(id); const r = await ask('ask', { q: a.q, text: a.text, who }); return { content: [{ type: 'text', text: r.text }], ...(r.ok ? {} : { isError: true }) }; }
  }
  return null;
}
export function serve() {
  const beat = () => { try { writeJson(path.join(STATE, 'serve.json'), { pid: process.pid, at: now(), code: brain?.dir || '' }); } catch { /* the folder is busy */ } };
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
  return new Promise((done) => { process.stdin.on('end', () => done(0)); process.stdin.on('close', () => done(0)); }).then(() => process.exit(0));
}
