// How often removing a test's folder fails while the harness's process is still running in it, as the tests do it.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { pathToFileURL } from 'node:url';
const [root, n = '10'] = process.argv.slice(2), { project } = await import(pathToFileURL(path.resolve(root, '.harness/tests/helper.mjs')).href); let failed = 0, codes = {};
for (let i = 0; i < +n; i++) {
  const after = [], p = project({ after: (f) => after.push(f) });
  const c = spawn(process.execPath, ['.harness/h.mjs', 'serve'], { cwd: p.dir, env: { ...process.env, ...p.env } }), ended = new Promise((d) => c.on('exit', d)); let got = 0, resolve; const enough = new Promise((r) => { resolve = r; });
  c.stdout.on('data', (d) => { got += String(d).split('\n').length - 1; if (got >= 3) resolve(); });
  for (let k = 0; k < 40; k++) c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: k, method: 'tools/call', params: { name: 'event', arguments: { session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name: k % 2 ? 'UserPromptSubmit' : 'PostToolUse', prompt: `words ${k}`, tool_name: 'Bash', tool_input: '{"command":"ls"}' } } })}\n`);
  await enough;
  for (const f of after) try { await f(); } catch (e) { failed++; codes[e.code] = (codes[e.code] || 0) + 1; }
  c.stdin.end(); await ended; for (const d of [p.dir, p.app]) fs.rmSync(d, { recursive: true, force: true });
}
console.log({ runs: +n, 'folder could not be removed, so the process was never told to end': failed, codes });
