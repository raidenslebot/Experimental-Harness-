// A full disk: run with TMPDIR on a small file system. Everything is filled to the last byte, then messages, stops, edits and a review come in.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { make, clean, hook, rows, say, MSG, asked, refusal } from './kit.mjs';
const p = make({ 'a.txt': 'a\n' }), json = (r) => { try { return JSON.parse(r.out); } catch { return r.out ? { text: r.out } : null; } };
p.lines(p.transcript, [asked('before')]); await hook(p, 'UserPromptSubmit', { prompt: 'before' }); p.h(['repair']);
const fill = path.join(os.tmpdir(), 'fill'), free = () => { const s = fs.statfsSync(os.tmpdir()); return s.bavail * s.bsize; };
const fd = fs.openSync(fill, 'w'); try { for (;;) fs.writeSync(fd, Buffer.alloc(65536)); } catch (e) { console.log('disk is full:', e.code); } try { for (;;) fs.writeSync(fd, Buffer.alloc(1)); } catch { /* full */ } fs.closeSync(fd);
const files = () => Object.fromEntries(['ledger/values.jsonl', 'ledger/human/messages.jsonl', 'state/human-around.json', 'state/human-pending.json', 'state/voice.json'].map((f) => { try { return [f, fs.readFileSync(p.at('.harness', f), 'utf8')]; } catch { return [f, null]; } }));
const was = files(), from = Date.now();
const r = await hook(p, 'UserPromptSubmit', { prompt: 'during' }); const took = Date.now() - from;
console.log('message:', took, 'ms, code', r.code, '| tells:', JSON.stringify(json(r)?.systemMessage || '').slice(0, 300), '| err', r.err.slice(0, 200));
say('a message on a full disk says that it was not recorded', /not|could|full|ENOSPC/i.test(json(r)?.systemMessage || ''));
const s = await hook(p, 'Stop', { last_assistant_message: 'Done.' }); console.log('stop:', s.code, s.out.slice(0, 300), s.err.slice(0, 200)); say('stop is not blocked by the disk', !/"decision":"block"/.test(s.out) || /review/.test(s.out));
const i = await hook(p, 'Interrupt', { source: 'user', reason: 'stop' }); console.log('interrupt:', i.code, i.out.slice(0, 200), i.err.slice(0, 200));
const e = await hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm fill' } }); console.log('freeing space:', e.out.slice(0, 400)); 
import { spawnSync } from 'node:child_process';
const off = spawnSync(process.execPath, [p.at('.harness/off.mjs'), 'said'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'harness off' }), encoding: 'utf8', env: { ...process.env, ...p.env } }); console.log('off:', off.stdout.slice(0, 400), off.stderr.slice(0, 200));
const e2 = await hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm fill' } }); say('"harness off" works on a full disk', !/deny/.test(e2.out), e2.out.slice(0, 100)); say('and leaves the settings whole', (() => { try { JSON.parse(p.read('.claude/settings.json')); return true; } catch { return false; } })());
fs.rmSync(p.at('.harness/state/silent.json'), { force: true });
const now = files(); for (const f of Object.keys(was)) { let ok = now[f] === was[f]; if (!ok) try { ok = now[f].split('\n').filter(Boolean).every((l) => f.endsWith('.jsonl') ? JSON.parse(l) : true) && (f.endsWith('.jsonl') || JSON.parse(now[f])); } catch { ok = false; } say(`whole after a full disk: ${f}`, !!ok, ok ? '' : JSON.stringify(now[f])?.slice(-80)); }
console.log('locks left:', fs.readdirSync(p.at('.harness/state')).filter((f) => /lock|tmp/.test(f)));
fs.rmSync(fill); p.lines(p.transcript, [asked('during')]); const t0 = Date.now(); await hook(p, 'UserPromptSubmit', { prompt: 'after' }); p.lines(p.transcript, [asked('after')]); for (let k = 0; k < 3; k++) await hook(p, 'Stop', { last_assistant_message: 'Done.' });
const texts = rows(p, MSG).map((m) => m.text || 'BROKEN'); say('with room again nothing is missing', ['before', 'during', 'after'].every((x) => texts.filter((y) => y === x).length === 1), `${texts.join(', ')} after ${Date.now() - t0} ms`);
console.log(p.errors().split('\n').slice(-6).join('\n')); await clean();
