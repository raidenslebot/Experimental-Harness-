// What does a change of effort cost a warm conversation? node effort-live.mjs <claude program> [model...]
// Runs in the foreground without any tools, one conversation per model, and ends with its last answer.
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
const [program, ...models] = process.argv.slice(2), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-'));
const facts = `Remember this list. Note ${crypto.randomUUID()}.\n` + Array.from({ length: 1500 }, (_, i) => `Shelf ${i} holds ${(i * 7919) % 1000} jars, painted ${['red', 'green', 'blue', 'white'][(i * 31) % 4]}.`).join('\n') + '\nAnswer with OK only.';
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
function open(model, extra) {
  const child = spawn(program, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', model, '--setting-sources', '', '--strict-mcp-config', '--tools', '', ...extra], { cwd: dir, env, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const waiting = []; let rest = '', shut = false; child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { let e; try { e = JSON.parse(rest.slice(0, i)); } catch { e = {}; } rest = rest.slice(i + 1); if (e.type === 'result') waiting.shift()?.(e); } });
  child.on('close', () => { shut = true; for (const w of waiting) w({ is_error: true, result: 'ended early' }); });
  return {
    level: (effortLevel) => child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: crypto.randomUUID(), request: { subtype: 'apply_flag_settings', settings: { effortLevel } } })}\n`),
    ask: async (what, text) => { const e = await new Promise((r) => { waiting.push(r); child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`); }), u = e.usage || {}; console.log(JSON.stringify({ model, what, read: u.cache_read_input_tokens, written: u.cache_creation_input_tokens, fresh: u.input_tokens, out: u.output_tokens, ...(e.is_error ? { error: String(e.result).slice(0, 200) } : {}) })); },
    end: () => new Promise((r) => { if (shut) r(); else { child.on('close', r); child.stdin.end(); } }),
  };
}
for (const model of models.length ? models : ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6']) {
  const id = crypto.randomUUID(); let c = open(model, ['--session-id', id, '--effort', 'medium']);
  await c.ask('first, medium', facts); await c.ask('unchanged, medium', 'How many jars are on shelf 12? Number only.');
  c.level('low'); await c.ask('down to low', 'And on shelf 13? Number only.'); c.level('high'); await c.ask('up to high', 'And on shelf 14? Number only.'); await c.end();
  c = open(model, ['--resume', id, '--effort', 'low']); await c.ask('process ended, resumed at low', 'And on shelf 15? Number only.'); await c.end();
  c = open(model, ['--resume', id, '--fork-session', '--effort', 'xhigh']); await c.ask('copy of it at xhigh', 'And on shelf 16? Number only.'); await c.end();
}
