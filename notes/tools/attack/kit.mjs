// Shared by the attacks: a throwaway project made by the harness's own test helper, from the checkout named in ROOT.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { pathToFileURL } from 'node:url';
export const ROOT = path.resolve(process.env.CHECKOUT || '/home/user/work/harness');
export const { project, asked, step, refusal, context, VALUES } = await import(pathToFileURL(path.join(ROOT, '.harness/tests/helper.mjs')).href);
export const util = await import(pathToFileURL(path.join(ROOT, '.harness/core/util.mjs')).href);
const after = [];
export const make = (files, o) => project({ after: (f) => after.push(f) }, files, o);
export const clean = async () => { for (const f of after.splice(0)) try { await f(); } catch (e) { console.log('cleanup', e.code); } };
export const rows = (p, f) => { try { return fs.readFileSync(p.at(f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { BROKEN: l.slice(0, 80) }; } }); } catch { return []; } };
export const MSG = '.harness/ledger/human/messages.jsonl';
// One event in a process of its own, as the app starts it; resolves with what it said.
export const hook = (p, event, input = {}, { env = {}, kill = 0, session = 's1' } = {}) => new Promise((done) => {
  const t = path.join(p.app, 'projects', 'p', `${session}.jsonl`), c = spawn(process.execPath, ['.harness/h.mjs', 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env, ...env } }); let out = '', err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.stdin.on('error', () => {});
  if (kill) setTimeout(() => c.kill('SIGKILL'), kill);
  c.on('exit', (code, signal) => done({ code, signal, out, err })); c.stdin.end(JSON.stringify({ session_id: session, transcript_path: t, cwd: p.dir, hook_event_name: event, ...input }));
});
export const say = (name, ok, detail = '') => console.log(`${ok ? 'holds ' : 'BREAKS'} ${name}${detail ? `: ${detail}` : ''}`);
