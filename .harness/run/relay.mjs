// The small door between a mind's own process and DeepSeek. It listens on this computer only, for this one process, and lives
// as long as the process that opened it: once that is gone, nobody can spend anything any more. The key stays on this side of
// it, so neither the mind nor anything it runs ever holds it. What each step took is counted here, from DeepSeek's own answers.
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

// What DeepSeek's page about this format doesn't name, or what only says who sits at this computer.
const LEFT_OUT = ['context_management', 'metadata'];
const FATAL = { 401: 'DeepSeek refuses the key', 403: 'DeepSeek refuses the key', 402: 'the balance at DeepSeek is used up' };
const TYPES = { 400: 'invalid_request_error', 401: 'authentication_error', 402: 'billing_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large', 422: 'invalid_request_error', 429: 'rate_limit_error', 503: 'overloaded_error', 529: 'overloaded_error' };
// Two of these can be compared whatever somebody sent, and the time it takes tells nothing.
const mark = (t) => crypto.createHash('sha256').update(String(t)).digest();
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
// The four numbers of one answer, however often and in however many parts they are said.
const add = (sum, u) => { if (u) for (const [k, from] of [['input', 'input_tokens'], ['read', 'cache_read_input_tokens'], ['write', 'cache_creation_input_tokens'], ['output', 'output_tokens']]) sum[k] = Math.max(sum[k], Number(u[from]) || 0); };

// key, address: where to. seats: { own, below }, who answers the mind itself and whoever it starts. used({ who, seat, ... }) is
// told what each answer took, trouble({ status, fatal, why }) what went wrong, and allowed() may refuse a step with a reason.
export async function open({ key, address, seats, used = () => {}, trouble = () => {}, allowed = () => '' }) {
  const token = crypto.randomBytes(24).toString('hex'), way = new URL(address), over = way.protocol === 'https:' ? https : http, line = new over.Agent({ keepAlive: true }), going = new Set(); let shut = '';
  const say = (res, status, message, fatal, after) => { if (res.headersSent) { res.destroy(); return; } res.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': fatal ? 'false' : 'true', ...(after ? { 'retry-after': after } : {}) }); res.end(JSON.stringify({ type: 'error', error: { type: TYPES[status] || 'api_error', message } })); };
  const fail = (res, status, why, fatal = false, after = '') => { trouble({ status, why, fatal }); say(res, status, why, fatal, after); };
  function pass(req, res, raw) {
    const b = parse(raw.toString('utf8')); if (!b) { say(res, 400, 'That was not JSON.', true); return; }
    const who = req.headers['x-claude-code-agent-id'] || '', name = who ? seats.below : seats.own, no = shut || allowed();
    if (no) { fail(res, 402, no, true); return; }
    b.model = name; for (const k of LEFT_OUT) delete b[k];
    const body = Buffer.from(JSON.stringify(b)), sum = { input: 0, read: 0, write: 0, output: 0 }; let told = false, whole = false;
    const count = () => { if (!told && (sum.input || sum.read || sum.output)) { told = true; used({ who, seat: name, ...sum }); } };
    const out = over.request({ agent: line, method: 'POST', protocol: way.protocol, hostname: way.hostname, port: way.port || undefined, path: '/anthropic/v1/messages', headers: { 'content-type': 'application/json', 'content-length': body.length, 'x-api-key': key, 'anthropic-version': req.headers['anthropic-version'] || '2023-06-01', accept: req.headers.accept || '*/*' } });
    going.add(out); out.on('close', () => going.delete(out)); out.setNoDelay(true);
    res.on('close', () => { if (whole) return; whole = true; out.destroy(); count(); });
    out.on('error', (e) => { if (res.destroyed || whole) return; count(); if (shut) { say(res, 402, shut, true); return; } fail(res, 502, `DeepSeek can't be reached (${e.code || e.message})`); });
    out.on('response', (r) => {
      const { statusCode: status } = r;
      if (status !== 200) {
        const parts = []; let size = 0;
        r.on('data', (d) => { size += d.length; if (size < 65536) parts.push(d); });
        // What DeepSeek says about a refused key repeats a part of it, so its own words stay here.
        r.on('end', () => { whole = true; const m = parse(Buffer.concat(parts).toString('utf8'))?.error?.message; fail(res, status, FATAL[status] || `DeepSeek answered ${status}${m ? `: ${String(m).replaceAll(key, '***').slice(0, 500)}` : ''}`, !!FATAL[status], r.headers['retry-after']); });
        return;
      }
      if (!/event-stream/.test(r.headers['content-type'] || '')) {
        const parts = []; r.on('data', (d) => parts.push(d));
        r.on('end', () => { whole = true; const m = parse(Buffer.concat(parts).toString('utf8').trim()); if (!m) { fail(res, 502, 'DeepSeek sent an answer that nobody can read'); return; } add(sum, m.usage); count(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...m, model: name })); });
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.flushHeaders();
      // Whole lines go through as they come. Two kinds are looked at: what tells the use, and an error that comes in the middle,
      // which DeepSeek may send without its name.
      let rest = Buffer.alloc(0), ended = false;
      const each = (l) => {
        if (!l.startsWith('data:')) return l;
        const m = parse(l.slice(5)); if (!m) return l;
        if (m.type === 'message_start') { add(sum, m.message?.usage); return `data: ${JSON.stringify({ ...m, message: { ...m.message, model: name } })}`; }
        if (m.type === 'message_delta') add(sum, m.usage);
        if (m.type === 'message_stop') ended = true;
        if (m.error) { ended = true; trouble({ status: 500, fatal: false, why: `DeepSeek broke off: ${String(m.error.message || m.error.type || '').slice(0, 300)}` }); if (!m.type) return `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'DeepSeek broke off', ...m.error } })}`; }
        return l;
      };
      r.on('data', (d) => { const all = Buffer.concat([rest, d]), end = all.lastIndexOf(10) + 1; rest = all.subarray(end); if (end) res.write(all.subarray(0, end).toString('utf8').split('\n').map(each).join('\n')); });
      r.on('end', () => { whole = true; if (rest.length) res.write(each(rest.toString('utf8'))); count(); if (ended) res.end(); else { trouble({ status: 502, fatal: false, why: 'DeepSeek broke off in the middle of an answer' }); res.destroy(); } });
      r.on('error', () => { if (!whole) { count(); trouble({ status: 502, fatal: false, why: 'the line to DeepSeek broke' }); res.destroy(); } });
    });
    out.end(body);
  }
  const server = http.createServer((req, res) => {
    const parts = []; req.on('data', (d) => parts.push(d)); req.on('error', () => {});
    req.on('end', () => {
      const raw = Buffer.concat(parts), given = req.headers.authorization?.replace(/^Bearer /, '') || req.headers['x-api-key'] || '';
      if (!crypto.timingSafeEqual(mark(given), mark(token))) { say(res, 401, 'This door is for one process alone.', true); return; }
      // DeepSeek counts nothing in advance, so that is guessed here.
      if (/\/count_tokens/.test(req.url)) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ input_tokens: Math.ceil(raw.length / 4) })); return; }
      if (req.method === 'POST' && /\/messages(?:\?|$)/.test(req.url)) pass(req, res, raw); else { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); }
    });
  });
  server.requestTimeout = 0; server.headersTimeout = 0; server.keepAliveTimeout = 0;
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${server.address().port}`, token,
    // From here on nothing goes through, and what is under way ends.
    shut: (why) => { shut ||= why; for (const o of going) o.destroy(); },
    close: () => { shut ||= 'it is over'; for (const o of going) o.destroy(); line.destroy(); server.close(); server.closeAllConnections(); } };
}
