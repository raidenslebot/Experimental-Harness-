// Every file the harness keeps, damaged in every way a power cut or a hand can damage it, one at a time, and then an ordinary
// turn: a message, a look, a command, the end of the turn, and the commands that read everything.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { make, clean, hook, say } from './kit.mjs';
import { asked } from './kit.mjs';
const p = make({ 'a.txt': 'one\n', 'src/door.mjs': 'export class Door { open() { return 1; } }\n' }, { git: true }), sh = (dir, args, input = '') => new Promise((done) => { const c = spawn(process.execPath, ['.harness/h.mjs', ...args], { cwd: dir, env: { ...process.env, ...p.env } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('exit', (code) => done({ code, out })); c.stdin.on('error', () => {}); c.stdin.end(input); });
const h = (args, input) => sh(p.dir, args, input);
await h(['repair']); p.lines(p.transcript, [asked('Make the door open.')]);
await hook(p, 'SessionStart', { source: 'startup' }); await hook(p, 'UserPromptSubmit', { prompt: 'Make the door open.' }); await hook(p, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') } }); await hook(p, 'PostToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') }, tool_response: { file: { content: 'one' } } }); await hook(p, 'Stop', { last_assistant_message: 'Done.' }); await hook(p, 'Interrupt', { source: 'user' });
const id = /P-\w+/.exec((await h(['try', 'start', 'the door sticks', '--target', 'opens', '--measure', 'push'])).out)[0];
for (let i = 0; i < 2; i += 1) await h(['try', 'log', id, `change ${i}`, '--score', String(10 + 10 * i), '--by', 'push', '--gaps', 'x']);
for (const a of [['why', id, 'rust', '--root'], ['guess', 'add', 'it is the hinge', '--test', 'oil it'], ['decide', 'oil first', '--why', 'cheap'], ['learn', 'Oil the hinge before the lock.', '--id', 'oil', '--when', 'a door sticks', '--proof', 'a.txt:1', '--scope', 'user'], ['note', 'a.txt', 'one line'], ['now'], ['focus', 'work', 'the door'], ['usage', 'set', '40', '--resets', '23:00'], ['index'], ['gold', 'oil'], ['human']]) { const r = await h(a, a[0] === 'now' ? 'the door is next' : ''); if (r.code) console.log(a.join(' '), r.out.slice(0, 200)); }
await hook(p, 'PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_1', tool_input: { subagent_type: 'worker', description: 'x', prompt: 'y' } }); await hook(p, 'SubagentStart', { agent_id: 'a1', agent_type: 'worker' });
await hook(p, 'PreCompact', { trigger: 'auto' });
const all = fs.readdirSync(p.at('.harness'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(p.dir, path.join(e.parentPath, e.name))).filter((f) => /^\.harness\/(state\/(?!seen|live)|ledger|lessons|project\.json|shared\.json)/.test(f)).concat('.claude/settings.json', '.mcp.json', path.relative(p.dir, p.transcript));
console.log(`${all.length} files:`, all.join(' '));
const ways = { cut: (b) => b.subarray(0, Math.floor(b.length * 0.6)), empty: () => Buffer.alloc(0), zeros: (b) => Buffer.alloc(b.length), tail: (b) => Buffer.concat([b.subarray(0, Math.floor(b.length * 0.6)), Buffer.alloc(b.length - Math.floor(b.length * 0.6))]), noise: (b) => Buffer.from(Array.from({ length: Math.min(b.length, 5000) }, (_, i) => (i * 7919) % 256)), gone: null, null: () => Buffer.from('null\n'), list: () => Buffer.from('[]\n'), wrong: () => Buffer.from('{"at":5,"id":7,"text":null,"t":[],"session":{},"files":"x","interrupts":"y"}\n') };
const only = process.argv[2] && new RegExp(process.argv[2]), jobs = []; for (const f of all) for (const [w, fn] of Object.entries(ways)) if (!only || only.test(f)) jobs.push([f, w, fn]);
const found = []; let n = 0;
async function one([f, w, fn]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-dmg-')), app = `${dir}-home`, file = f.startsWith('..') ? path.join(app, path.relative(p.app, path.resolve(p.dir, f))) : path.join(dir, f); n += 1;
  fs.cpSync(p.dir, dir, { recursive: true }); fs.cpSync(p.app, app, { recursive: true }); fs.rmSync(path.join(dir, '.harness/state/errors.log'), { force: true });
  if (fn) fs.writeFileSync(file, fn(fs.readFileSync(file))); else fs.rmSync(file);
  const q = { ...p, dir, app, env: { ...p.env, CLAUDE_CONFIG_DIR: app } }, bad = [], t = (e, r) => { if (r.code || r.err) bad.push(`${e}: code ${r.code} ${r.err.slice(0, 160)}`); try { const j = r.out ? JSON.parse(r.out) : {}; if (/hit an error|failed|could not/i.test(j.systemMessage || '')) bad.push(`${e} says: ${j.systemMessage.slice(0, 200)}`); if (/harness (?:itself )?failed|unchecked|could not/i.test(j.hookSpecificOutput?.permissionDecisionReason || '')) bad.push(`${e} refuses: ${j.hookSpecificOutput.permissionDecisionReason.slice(0, 200)}`); return j; } catch { bad.push(`${e} answers no JSON: ${r.out.slice(0, 100)}`); return {}; } };
  fs.appendFileSync(path.join(app, 'projects', 'p', 's1.jsonl'), '');
  t('message', await hook(q, 'UserPromptSubmit', { prompt: 'Now paint it.' })); t('look', await hook(q, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: path.join(dir, 'a.txt') } })); t('command', await hook(q, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm x' } }));
  const s = t('stop', await hook(q, 'Stop', { last_assistant_message: 'Done.', stop_hook_active: true })); if (s.decision === 'block' && /failed|error/i.test(s.reason)) bad.push(`stop is blocked: ${s.reason.slice(0, 100)}`);
  t('start', await hook(q, 'SessionStart', { source: 'resume' }));
  const log = (() => { try { return fs.readFileSync(path.join(dir, '.harness/ledger/human/messages.jsonl'), 'utf8'); } catch { return ''; } })(); if (!log.includes('Now paint it.')) bad.push('the message is not on record');
  const { env } = p; p.env = q.env; for (const a of [['now'], ['human'], ['minds'], ['usage'], ['values'], ['lessons'], ['try', 'brief', id], ['stats'], ['doctor'], ['find', 'Door']]) { const r = await sh(dir, a); if (/harness itself failed|TypeError|ReferenceError|at file:/.test(r.out)) bad.push(`h ${a.join(' ')}: ${/failed in[^\n]*|TypeError[^\n]*/.exec(r.out)?.[0].slice(0, 200)}`); }
  p.env = env;
  const log2 = (() => { try { return fs.readFileSync(path.join(dir, '.harness/state/errors.log'), 'utf8').trim().split('\n').filter((l) => !/set aside/.test(l)).map((l) => l.slice(21, 200)); } catch { return []; } })();
  for (const l of new Set(log2)) bad.push(`log: ${l}`);
  if (bad.length) found.push({ f, w, bad: [...new Set(bad)] });
  for (const d of [dir, app]) fs.rmSync(d, { recursive: true, force: true });
}
const t0 = Date.now(); await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await one(jobs.shift()); }));
console.log(`${n} cases in ${Math.round((Date.now() - t0) / 1000)} s, ${found.length} with something to say`);
for (const { f, w, bad } of found.sort((a, b) => (a.f + a.w < b.f + b.w ? -1 : 1))) console.log(`${f} [${w}]\n   ${bad.slice(0, 5).join('\n   ')}`);
await clean();
