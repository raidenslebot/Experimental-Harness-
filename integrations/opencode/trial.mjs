// A real call of /fixme on the running OpenCode server, with a message and a picture sent while it works. Costs money.
// node trial.mjs <opencode program> <project folder> <picture> "<order>" "<message>"
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [program, root, picture, order, message] = process.argv.slice(2);
function api(method, where, data) {
  const r = spawnSync(program, ['api', method, where, ...(data ? ['--data', JSON.stringify(data)] : [])], { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64e6 });
  if (r.status) throw new Error(`${method} ${where}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  try { return JSON.parse(r.stdout).data ?? {}; } catch { return {}; }
}
const started = Date.now(), at = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const parent = api('post', '/api/session', { title: 'trial: /fixme', agent: 'build', model: { providerID: 'deepseek', id: 'deepseek-flash', variant: 'low' }, location: { directory: root } });
console.log(at(), 'conversation', parent.id);
api('post', `/api/session/${parent.id}/command`, { name: 'fixme', text: order });
console.log(at(), '/fixme accepted');

let child = null;
while (!child && Date.now() - started < 60000) { child = [].concat(api('get', `/api/session?parentID=${parent.id}`)).find((s) => s.parentID === parent.id); if (!child) await pause(500); }
if (!child) throw new Error('No session of its own appeared.');
console.log(at(), 'tier 0.5 has its own conversation', child.id, child.agent, JSON.stringify(child.model));
api('post', `/api/session/${child.id}/prompt`, { text: message, files: [{ uri: pathToFileURL(path.resolve(picture)).href }], delivery: 'steer' });
console.log(at(), 'message with a picture sent while it works');
api('post', `/api/experimental/session/${child.id}/wait`);
const end = api('get', `/api/session/${child.id}`);
console.log(at(), 'finished; cost', end.cost, JSON.stringify(end.tokens));
for (const m of [].concat(api('get', `/api/session/${child.id}/message`))) {
  const text = m.text ?? (m.content || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n');
  if (text) console.log(`--- ${m.type}: ${text.slice(0, m.type === 'user' ? 260 : 1600)}`);
}
