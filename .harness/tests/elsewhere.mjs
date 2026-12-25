// Two stand-ins, so that no test needs an account, a key or a cent. As a program this file is the app: it reads the task from
// its input, tells the harness its events, asks whoever answers it, and says how it went. As a thread it is DeepSeek.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parentPort, Worker, workerData } from 'node:worker_threads';

const FILE = import.meta.filename, KEY = `sk-${process.pid}-only-for-the-tests`;
const flat = (c) => (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('\n'));

// tasks: what to answer to whom, by a word in their first message: [step, ...], and the last one counts on. A step is a text,
// { tool, input }, { status, message } or { hold: true }. balance: { status, body }. heard() is every request, in order.
export async function deepseek(t, p, tasks = {}, balance = { status: 200, body: { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '7.50' }] } }) {
  const log = path.join(p.app, `deepseek-${Math.random().toString(36).slice(2)}.jsonl`), w = new Worker(FILE, { workerData: { server: true, log, tasks, balance } });
  const port = await new Promise((ok, no) => { w.once('message', ok); w.once('error', no); }); p.ends.push(() => w.terminate());
  Object.assign(p.env, { HARNESS_APP: FILE, HARNESS_DEEPSEEK_URL: `http://127.0.0.1:${port}`, DEEPSEEK_API_KEY: KEY });
  const heard = (word = '') => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => (word ? r.first?.includes(word) : true)); } catch { return []; } };
  return { key: KEY, heard, tell: (m) => w.postMessage(m) };
}
export const until = async (fn, what = String(fn), ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => { setTimeout(r, 40); })) { const r = await fn(); if (r) return r; } throw new Error(`That never came: ${what}`); };
// The app starts these beside the conversation. over is their end: { code, out }.
export function beside(p, what, event) {
  const c = spawn(process.execPath, ['.harness/h.mjs', what], { cwd: p.dir, env: { ...process.env, ...p.env } }); let out = '', ended = false;
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  const over = new Promise((done) => { c.on('close', (code) => { ended = true; done({ code, out: out.trim() }); }); });
  c.stdin.end(JSON.stringify({ session_id: p.session, transcript_path: p.transcript, cwd: p.dir, permission_mode: 'default', ...event }));
  p.ends.push(async () => { if (!ended) c.kill('SIGKILL'); await over; }); return { over, kill: () => c.kill('SIGKILL'), pid: c.pid };
}

function server({ log, tasks, balance: first }) {
  let balance = first; const counts = {}, held = new Set();
  const s = http.createServer((req, res) => {
    const parts = []; req.on('data', (d) => parts.push(d)); req.on('end', () => {
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); }, auth = req.headers.authorization || req.headers['x-api-key'];
      if (req.url === '/user/balance') { fs.appendFileSync(log, `${JSON.stringify({ url: req.url, auth })}\n`); if (balance.hang) return; send(balance.status, balance.body || {}); return; }
      const b = JSON.parse(Buffer.concat(parts).toString()), all = b.messages.map((m) => flat(m.content)), word = Object.keys(tasks).find((k) => all[0].includes(k)), n = counts[word] || 0, step = word ? tasks[word][Math.min(n, tasks[word].length - 1)] : 'DONE. Looked at `a.js:1`.'; counts[word] = n + 1;
      fs.appendFileSync(log, `${JSON.stringify({ url: req.url, auth, first: all[0], last: all.at(-1), n: all.length, model: b.model, keys: Object.keys(b) })}\n`);
      if (step.hold) { held.add(res); res.on('close', () => held.delete(res)); return; }
      if (step.status) { send(step.status, { error: { message: step.message || 'no' } }); return; }
      send(200, { type: 'message', id: `m${n}`, role: 'assistant', model: b.model, content: step.tool ? [{ type: 'tool_use', id: `t${n}`, name: step.tool, input: step.input }] : [{ type: 'text', text: step }], usage: { input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 100 } });
    });
  });
  parentPort.on('message', (m) => { if (m.balance) balance = m.balance; if (m.tasks) Object.assign(tasks, m.tasks); if (m.anew) counts[m.anew] = 0; });
  s.listen(0, '127.0.0.1', () => parentPort.postMessage(s.address().port));
}

async function app() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? '' : process.argv[i + 1]; }, uuid = arg('--session-id') || arg('--resume'), dir = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'p'), record = path.join(dir, `${uuid}.jsonl`);
  const env = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')).env, say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`), messages = [], line = (l) => fs.appendFileSync(record, `${JSON.stringify({ timestamp: new Date().toISOString(), ...l })}\n`);
  fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'starts.jsonl'), `${JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env), cwd: process.cwd() })}\n`);
  if (arg('--resume')) for (const l of fs.readFileSync(record, 'utf8').trim().split('\n').map((x) => JSON.parse(x))) messages.push({ role: l.message.role, content: l.message.content });
  const event = (name, more = {}) => { const r = spawnSync(process.execPath, ['.harness/h.mjs', 'hook'], { input: JSON.stringify({ session_id: uuid, transcript_path: record, cwd: process.cwd(), hook_event_name: name, ...more }), encoding: 'utf8', env: process.env }); try { return JSON.parse(r.stdout); } catch { return null; } };
  const told = (r) => r?.hookSpecificOutput?.additionalContext || '', put = (role, content) => { messages.push({ role, content }); line({ type: role, message: { role, content } }); };
  const answers = new Map(); let stopped = null, n = 0, begun = told(event('SessionStart', { source: arg('--resume') ? 'resume' : 'startup' }));
  async function turn(text) {
    stopped = new AbortController(); const heard = told(event('UserPromptSubmit', { prompt: text }));
    put('user', [begun, heard, text].filter(Boolean).join('\n')); begun = '';
    for (let again = false; ;) {
      let r; try { r = await fetch(`${env.ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST', signal: stopped.signal, headers: { authorization: `Bearer ${env.ANTHROPIC_AUTH_TOKEN}` }, body: JSON.stringify({ model: arg('--model'), metadata: { user_id: 'x' }, messages }) }); } catch (e) { say({ type: 'result', subtype: 'error_during_execution', is_error: true, result: e.message }); return; }
      const b = await r.json(); if (r.status !== 200) { event('StopFailure', { error: 'x', last_assistant_message: b.error.message }); say({ type: 'result', subtype: 'success', is_error: true, result: b.error.message }); return; }
      n += 1; messages.push({ role: 'assistant', content: b.content }); line({ type: 'assistant', message: { ...b, id: `${uuid}-${n}` } });
      const c = b.content[0];
      if (c.type === 'tool_use') {
        const no = event('PreToolUse', { tool_name: c.name, tool_input: c.input, tool_use_id: c.id })?.hookSpecificOutput?.permissionDecisionReason;
        const ask = no ? null : await new Promise((ok) => { answers.set(c.id, ok); say({ type: 'control_request', request_id: c.id, request: { subtype: 'can_use_tool', tool_name: c.name, input: c.input } }); });
        put('user', no || (ask.behavior === 'allow' ? 'It ran.' : ask.message)); continue;
      }
      const back = event('Stop', { last_assistant_message: c.text, stop_hook_active: again }); again = true;
      if (back?.decision === 'block') { put('user', back.reason); continue; }
      say({ type: 'result', subtype: 'success', is_error: false, result: c.text }); return;
    }
  }
  let rest = '', queue = Promise.resolve();
  process.stdin.setEncoding('utf8'); process.stdin.on('data', (d) => {
    rest += d; const all = rest.split('\n'); rest = all.pop();
    for (const m of all.map((l) => JSON.parse(l))) if (m.type === 'user') queue = queue.then(() => turn(m.message.content)); else if (m.type === 'control_response') answers.get(m.response.request_id)?.(m.response.response); else if (m.request?.subtype === 'interrupt') stopped?.abort();
  });
  process.stdin.on('end', () => { queue.then(() => process.exit(0)); });
}
if (workerData?.server) server(workerData); else if (process.argv[1] && path.resolve(process.argv[1]) === FILE) app();
