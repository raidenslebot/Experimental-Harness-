// The door between a mind's own process and DeepSeek: what goes through, what stays out, and what is counted.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { open } from '../run/relay.mjs';

const KEY = 'sk-the-real-one', wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// answer(req, res, body) plays DeepSeek. Everything the relay told is in used and trouble.
async function door(t, answer, more = {}) {
  const heard = [], used = [], trouble = [];
  const s = http.createServer((req, res) => { const p = []; req.on('data', (d) => p.push(d)); req.on('end', () => { const body = JSON.parse(Buffer.concat(p).toString()); heard.push({ url: req.url, headers: req.headers, body }); answer(req, res, body, heard.length); }); });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  const d = await open({ key: KEY, address: `http://127.0.0.1:${s.address().port}`, seats: { own: 'deepseek-v4-pro', below: 'deepseek-flash' }, used: (u) => used.push(u), trouble: (x) => trouble.push(x), ...more });
  t.after(() => { d.close(); s.closeAllConnections(); s.close(); });
  const ask = (body = {}, headers = {}, path = '/v1/messages?beta=true') => fetch(`${d.url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${d.token}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ model: 'x[1m]', messages: [{ role: 'user', content: 'Hi' }], ...body }) });
  return { ...d, ask, heard, used, trouble, server: s };
}
const whole = (res, usage = { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 }) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'message', id: 'm', role: 'assistant', model: 'whoever', content: [{ type: 'text', text: 'Hello' }], usage })); };
const sse = (res) => res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' }), ev = (name, d) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...d })}\n\n`;
const START = ev('message_start', { message: { id: 'm', model: 'whoever', usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } }), DELTA = ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 42 } }), STOP = ev('message_stop', {});

test('the key is put on here, the names are DeepSeek\'s, and what tells who sits here stays out', async (t) => {
  const d = await door(t, (q, r) => whole(r)), r = await d.ask({ metadata: { user_id: 'account-and-computer' }, context_management: { edits: [] }, max_tokens: 9, tools: [{ name: 'Read' }] }, { 'x-claude-code-agent-id': '', 'anthropic-beta': 'a,b', 'user-agent': 'somebody' });
  assert.equal(r.status, 200); const [h] = d.heard; assert.equal(h.url, '/anthropic/v1/messages'); assert.equal(h.headers['x-api-key'], KEY); assert.equal(h.headers.authorization, undefined);
  assert.deepEqual(h.body, { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'Hi' }], max_tokens: 9, tools: [{ name: 'Read' }] }); assert.doesNotMatch(JSON.stringify(h), /account-and-computer|somebody/);
  assert.doesNotMatch(JSON.stringify(h.headers), new RegExp(d.token)); assert.equal((await r.json()).model, 'deepseek-v4-pro');
  await d.ask({}, { 'x-claude-code-agent-id': 'w1' }); assert.equal(d.heard[1].body.model, 'deepseek-flash'); assert.deepEqual(d.used, [{ who: '', seat: 'deepseek-v4-pro', input: 10, read: 5, write: 0, output: 3 }, { who: 'w1', seat: 'deepseek-flash', input: 10, read: 5, write: 0, output: 3 }]);
});
test('nobody else on this computer gets through', async (t) => {
  const d = await door(t, (q, r) => whole(r));
  for (const authorization of ['', 'Bearer ', 'Bearer x', `Bearer ${'0'.repeat(48)}`, `Bearer ${KEY}`, `Bearer ${'ü'.repeat(48)}`.normalize('NFC').replace(/ü/g, '\u00fc')]) { const r = await d.ask({}, { authorization }); assert.equal(r.status, 401, authorization); assert.equal(r.headers.get('x-should-retry'), 'false'); }
  assert.equal((await fetch(d.url)).status, 401); assert.equal(d.heard.length, 0); assert.equal(d.url.startsWith('http://127.0.0.1:'), true);
  assert.equal((await d.ask({}, { authorization: '', 'x-api-key': d.token })).status, 200, 'the app may send it either way');
});
test('an answer comes through piece by piece as it is written, letters cut in half included', async (t) => {
  const text = 'Grüße, 世界', cut = Buffer.from(ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })), at = cut.indexOf(Buffer.from('世')) + 1; let go;
  const d = await door(t, async (q, r) => { sse(r); r.write(': keep-alive\n\n'); r.write(START); await new Promise((ok) => { go = ok; }); r.write(cut.subarray(0, at)); await wait(20); r.write(cut.subarray(at)); r.write(DELTA); r.end(STOP); });
  const r = await d.ask({ stream: true }), read = r.body.getReader(); let got = ''; const dec = new TextDecoder();
  while (!/message_start/.test(got)) got += dec.decode((await read.read()).value, { stream: true });
  assert.match(got, /: keep-alive/); assert.match(got, /"model":"deepseek-v4-pro"/, 'the first piece is there while the rest is not written yet'); assert.equal(d.used.length, 0); go();
  for (let x = await read.read(); !x.done; x = await read.read()) got += dec.decode(x.value, { stream: true });
  assert.match(got, new RegExp(text)); assert.match(got, /message_stop/); assert.deepEqual(d.used, [{ who: '', seat: 'deepseek-v4-pro', input: 100, read: 900, write: 0, output: 42 }]); assert.deepEqual(d.trouble, []);
});
test('what is refused for good is told once and in our own words, and what passes is tried again', async (t) => {
  let status = 401; const d = await door(t, (q, r) => { r.writeHead(status, { 'content-type': 'application/json', ...(status === 429 ? { 'retry-after': '7' } : {}) }); r.end(JSON.stringify({ error: { message: `Your key ${KEY} says no` } })); });
  const ask = async (s) => { status = s; const r = await d.ask(); return { status: r.status, retry: r.headers.get('x-should-retry'), after: r.headers.get('retry-after'), text: await r.text() }; };
  for (const [s, why] of [[401, 'DeepSeek refuses the key'], [403, 'DeepSeek refuses the key'], [402, 'the balance at DeepSeek is used up']]) { const r = await ask(s); assert.equal(r.status, s); assert.equal(r.retry, 'false'); assert.match(r.text, new RegExp(why)); assert.doesNotMatch(r.text, /sk-the/); }
  const busy = await ask(429); assert.equal(busy.retry, 'true'); assert.equal(busy.after, '7'); assert.match(busy.text, /rate_limit_error.*DeepSeek answered 429: Your key \*\*\* says no/); assert.match((await ask(503)).text, /overloaded_error/); assert.match((await ask(400)).text, /invalid_request_error/); assert.match((await ask(500)).text, /api_error/);
  assert.deepEqual(d.trouble.map((x) => [x.status, x.fatal]), [[401, true], [403, true], [402, true], [429, false], [503, false], [400, false], [500, false]]); assert.doesNotMatch(JSON.stringify(d.trouble), /sk-the/); assert.equal(d.used.length, 0);
});
test('an answer that breaks off, comes as nonsense or never comes is no answer, and what it took is counted all the same', async (t) => {
  let how = ''; const d = await door(t, (q, r) => {
    if (how === 'cut') { sse(r); r.write(START); setTimeout(() => r.destroy(), 20); } else if (how === 'short') { sse(r); r.end(START); } else if (how === 'inside') { sse(r); r.end(`${START}data: {"error":{"message":"Internal"}}\n\n`); } else if (how === 'nonsense') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<html>'); } else r.destroy();
  });
  const ask = async (h) => { how = h; const r = await d.ask({ stream: true }); return { status: r.status, text: await r.text().catch((e) => `broken: ${e.message}`) }; };
  assert.match((await ask('cut')).text, /broken/); assert.match((await ask('short')).text, /broken/); assert.match((await ask('inside')).text, /event: error\ndata: \{"type":"error","error":\{"type":"api_error","message":"Internal"\}\}/); assert.equal((await ask('nonsense')).status, 502); const gone = await ask('gone'); assert.equal(gone.status, 502); assert.match(gone.text, /can't be reached/);
  assert.equal(d.used.length, 3); assert.deepEqual(d.used.map((u) => u.read), [900, 900, 900]); assert.equal(d.trouble.length, 5); assert.ok(d.trouble.every((x) => !x.fatal));
});
test('once it is shut nothing goes through any more, and what is under way ends', async (t) => {
  let ended = 0; const d = await door(t, (q, r) => { sse(r); r.write(START); r.on('close', () => { ended += 1; }); }), r = await d.ask({ stream: true }), read = r.body.getReader(); await read.read();
  d.shut('the human said stop'); await assert.rejects(async () => { for (;;) if ((await read.read()).done) return; }); for (let n = 0; n < 50 && !ended; n += 1) await wait(10); assert.equal(ended, 1, 'DeepSeek writes for nobody any more');
  const after = await d.ask(); assert.equal(after.status, 402); assert.equal(after.headers.get('x-should-retry'), 'false'); assert.match(await after.text(), /the human said stop/); assert.equal(d.heard.length, 1); assert.equal(d.used.length, 1);
});
test('whoever hangs up is not answered on, and a limit of the harness holds before the step', async (t) => {
  let ended = 0, no = ''; const d = await door(t, (q, r) => { sse(r); r.write(START); r.on('close', () => { ended += 1; }); }, { allowed: () => no }), c = new AbortController();
  const r = await fetch(`${d.url}/v1/messages`, { method: 'POST', signal: c.signal, headers: { authorization: `Bearer ${d.token}` }, body: '{"messages":[]}' }); await r.body.getReader().read(); c.abort(); for (let n = 0; n < 50 && !ended; n += 1) await wait(10); assert.equal(ended, 1); assert.equal(d.used.length, 1);
  no = 'the day has cost enough'; const x = await d.ask(); assert.equal(x.status, 402); assert.match(await x.text(), /the day has cost enough/); assert.equal(d.heard.length, 1); assert.deepEqual(d.trouble.map((y) => y.fatal), [true]);
});
test('what DeepSeek has no answer for is answered here', async (t) => {
  const d = await door(t, (q, r) => whole(r)); const n = await (await d.ask({}, {}, '/v1/messages/count_tokens')).json(); assert.ok(n.input_tokens > 5 && n.input_tokens < 100); assert.equal((await d.ask({}, {}, '/api/event_logging')).status, 200); assert.equal(d.heard.length, 0);
  const r = await fetch(`${d.url}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${d.token}` }, body: 'no json' }); assert.equal(r.status, 400); assert.equal(d.heard.length, 0);
});
