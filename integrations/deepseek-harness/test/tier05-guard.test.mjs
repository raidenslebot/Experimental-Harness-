// Offline safety regression tests for the second Tier 0.5 design. Uses a fake worker only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createTier05Safe, DEFAULT_LIMITS, SAFE_EFFORT } from '../lib/tier05-guard.mjs';

const fake = path.resolve(import.meta.dirname, 'tier05-fake-worker.mjs');
function harness(t, limits = {}, pollUi = true) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aha-tier05-test-'));
  t.after(() => { try { fs.rmSync(stateDir, { recursive: true, force: true }); } catch {} });
  const commands = [], routes = new Map(), effects = [];
  const ctx = {
    get(name) { if (name === 'commands') return { register(d) { commands.push(d); return () => {}; } }; if (name === 'webServer') return { register(r) { routes.set(r.path, r); return () => {}; } }; return undefined; },
    effect(fn) { effects.push(fn()); },
  };
  const m = createTier05Safe(ctx, { tier05StateDir: stateDir, tier05AgentScript: fake, tier05Limits: limits });
  if (pollUi) { const res = invoke({}, 'GET'); routes.get('/api/agnostic-harness/tier05/state').handler({ method: 'GET' }, res); assert.equal(res.status, 200); }
  return { m, commands, routes, effects, stateDir };
}
async function until(fn, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('condition timed out'); }
function invoke(res, method, body) { res.status = 200; res.headers = {}; res.writeHead = (s, h) => { res.status = s; res.headers = h; return res; }; res.end = (b) => { res.body = b || ''; }; res.method = method; return res; }

test('registers a human /fixme command, read-only state route and authenticated cancel route; no overlay', (t) => {
  const { commands, routes } = harness(t);
  assert.equal(commands.length, 1); assert.equal(commands[0].name, 'fixme');
  assert.ok(routes.has('/api/agnostic-harness/tier05/state')); assert.ok(routes.has('/api/agnostic-harness/tier05/cancel')); assert.ok(routes.has('/api/agnostic-harness/tier05/message'));
  assert.equal(routes.get('/api/agnostic-harness/tier05/cancel').auth, 'required');
  assert.equal(routes.get('/api/agnostic-harness/tier05/message').auth, 'required');
  assert.equal(DEFAULT_LIMITS.maxTotalTokens, 0); assert.equal(DEFAULT_LIMITS.maxWallMs, 0); assert.equal(DEFAULT_LIMITS.maxSteps, 0); assert.equal(DEFAULT_LIMITS.maxOutputTokens, 128000);
  assert.equal(SAFE_EFFORT, 'xhigh');
});
test('refuses to launch any paid worker when the real UI has not polled; no launch row or state is created', (t) => {
  const { commands, stateDir } = harness(t, {}, false);
  const reply = commands[0].handler({ rawInput: 'must-not-launch' });
  assert.equal(reply.kind, 'error'); assert.match(reply.text, /No worker was started and no API tokens were spent/);
  assert.equal(fs.existsSync(path.join(stateDir, 'launches.jsonl')), false);
  assert.deepEqual(fs.readdirSync(stateDir), []);
});
test('fake worker completes under budget and produces a persisted report', async (t) => {
  process.env.FAKE_T05_MODE = 'success'; const argsfile = path.join(os.tmpdir(), `aha-tier05-args-${process.pid}-${Date.now()}.json`); process.env.FAKE_T05_ARGSFILE = argsfile; t.after(() => { try { fs.rmSync(argsfile, { force: true }); } catch {} });
  const { m, commands, routes, stateDir } = harness(t);
  const reply = commands[0].handler({ rawInput: 'success-test' }); assert.equal(reply.kind, 'success');
  await until(() => m.snapshot().activation.state === 'completed');
  const a = m.snapshot().activation;
  assert.equal(a.effort, 'xhigh'); const args = JSON.parse(fs.readFileSync(argsfile, 'utf8')); assert.equal(args[0], 'opus'); assert.equal(args[1], 'xhigh');
  assert.deepEqual(a.tokens, { input: 300, output: 30, thinking: 15 }); assert.equal(a.steps, 3); assert.match(a.report, /FAKE CONTROLLER FINAL/);
  const res = invoke({}, 'GET'); routes.get('/api/agnostic-harness/tier05/state').handler({ method: 'GET' }, res);
  assert.equal(res.status, 200); assert.equal(JSON.parse(res.body).activation.state, 'completed');
  const done = JSON.parse(fs.readFileSync(path.join(stateDir, a.id, 'done.json'), 'utf8'));
  assert.equal(done.state, 'completed'); assert.equal(done.tokens.input, 300); assert.match(fs.readFileSync(path.join(stateDir, a.id, 'report.md'), 'utf8'), /FAKE CONTROLLER FINAL/);
});
test('human Cancel stops a running worker immediately and persist state cancelled', async (t) => {
  process.env.FAKE_T05_MODE = 'hang'; const pidfile = path.join(os.tmpdir(), `aha-tier05-grandchild-${process.pid}-${Date.now()}.txt`); process.env.FAKE_T05_PIDFILE = pidfile; t.after(() => { try { fs.rmSync(pidfile, { force: true }); } catch {} });
  const { m, commands, routes, stateDir } = harness(t);
  commands[0].handler({ rawInput: 'hang-test' }); await until(() => m.snapshot().activation.steps >= 1);
  await until(() => fs.existsSync(pidfile) && fs.readFileSync(pidfile, 'utf8').trim() !== '');
  const grandchildPid = Number(fs.readFileSync(pidfile, 'utf8'));
  t.after(() => { try { process.kill(grandchildPid); } catch {} });
  const a = m.snapshot().activation; assert.equal(a.state, 'running');
  const res = invoke({}, 'POST'); routes.get('/api/agnostic-harness/tier05/cancel').handler({ method: 'POST' }, res);
  assert.equal(res.status, 200); const body = JSON.parse(res.body); assert.equal(body.stopped, true); assert.equal(body.activation.state, 'cancelled'); assert.equal(body.active, true); assert.equal(body.activation.canMessage, false);
  const done = JSON.parse(fs.readFileSync(path.join(stateDir, a.id, 'done.json'), 'utf8'));
  assert.equal(done.state, 'cancelled'); assert.match(done.why, /cancelled by the human/);
  await until(() => { try { process.kill(grandchildPid, 0); return false; } catch { return true; } }, 3000);
});
test('token budget kills the worker tree before another model step', async (t) => {
  process.env.FAKE_T05_MODE = 'hang'; const { m, commands } = harness(t, { maxTotalTokens: 50 });
  commands[0].handler({ rawInput: 'budget-test' }); await until(() => m.snapshot().activation.state === 'budget-stopped');
  const a = m.snapshot().activation; assert.match(a.error, /token budget exceeded/); assert.equal(a.steps, 1);
});
test('wall-clock budget stops a hung worker', async (t) => {
  process.env.FAKE_T05_MODE = 'hang'; const { m, commands } = harness(t, { maxWallMs: 250 });
  commands[0].handler({ rawInput: 'wall-test' }); await until(() => m.snapshot().activation.state === 'budget-stopped');
  assert.match(m.snapshot().activation.error, /wall-clock budget exceeded/);
});
test('GET-only state route, POST-only cancel route', (t) => {
  const { routes } = harness(t); const a = invoke({}, 'POST'); routes.get('/api/agnostic-harness/tier05/state').handler({ method: 'POST' }, a); assert.equal(a.status, 405);
  const b = invoke({}, 'GET'); routes.get('/api/agnostic-harness/tier05/cancel').handler({ method: 'GET' }, b); assert.equal(b.status, 405);
});
test('human can talk to the running controller without cancelling it', async (t) => {
  process.env.FAKE_T05_MODE = 'hang'; process.env.FAKE_T05_PIDFILE = ''; const { m, commands, routes, stateDir } = harness(t);
  t.after(() => { try { m.stop(); } catch {} });
  commands[0].handler({ rawInput: 'message-test' }); await until(() => m.snapshot().activation.steps >= 1);
  const id = m.snapshot().activation.id;
  const req = Readable.from([JSON.stringify({ text: 'Stop investigating X. Fix Y first, then report.' })]); req.method = 'POST';
  const res = invoke({}, 'POST'); await routes.get('/api/agnostic-harness/tier05/message').handler(req, res);
  assert.equal(res.status, 200); const body = JSON.parse(res.body); assert.equal(body.ok, true, res.body); assert.equal(body.activation.canMessage, true);
  assert.equal(body.activation.messages.at(-1).text, 'Stop investigating X. Fix Y first, then report.');
  const lines = fs.readFileSync(path.join(stateDir, id, 'human.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 1); assert.equal(lines[0].text, 'Stop investigating X. Fix Y first, then report.');
  assert.equal(m.snapshot().activation.canMessage, true); assert.match(m.snapshot().activation.logTail, /HUMAN TIER 0/);
  const img = { name: 'panel.png', mediaType: 'image/png', data: 'iVBORw0KGgo=' };
  const sent = m.message('', [img]); assert.equal(sent.ok, true); assert.equal(sent.activation.messages.at(-1).attachments[0].name, 'panel.png');
  assert.equal(sent.activation.messages.at(-1).attachments[0].data, undefined); // metadata only back to UI; base64 stays in inbox/worker
  const stored = fs.readFileSync(path.join(stateDir, id, 'human.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(stored.at(-1).attachments[0].data, img.data);
  assert.equal(m.message('', [{ name: 'x.exe', mediaType: 'application/octet-stream', data: 'AA==' }]).ok, false);
  assert.equal(m.message('x', [img, img, img, img, img]).ok, false);
  m.stop();
});
