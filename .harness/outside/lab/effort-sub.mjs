// At which effort does a helper inside a conversation work, and can it be changed while it lives? node effort-sub.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { startMock } from './mock2.mjs';
const nap = (s) => new Promise((r) => { setTimeout(r, s * 1000); });
async function go(name, { def = {}, call = {}, session = 'medium', edit, flags, settings }) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'esub-')), p = path.join(top, 'p'), log = path.join(top, 'log'), file = path.join(p, '.claude/agents/mind.md'); fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (d) => fs.writeFileSync(file, `---\nname: mind\ndescription: A mind.\ntools: Bash\n${Object.entries(d).map(([k, v]) => `${k}: ${v}\n`).join('')}---\nYou are a MIND.\n`); write(def);
  const mock = await startMock({ scenario: { roles: { main: 'BOSS', mind: 'MIND' }, main: [{ tool: 'Agent', input: { description: 'one', subagent_type: 'mind', run_in_background: false, prompt: 'MIND one', ...call } }, { say: 'READY' }, { tool: 'SendMessage', input: { to: '${AGENT0}', message: 'and now two', summary: 'two' } }, { tool: 'Bash', input: { command: 'sleep 3' } }, { say: 'OK' }], mind: [{ say: 'M1' }, { say: 'M2' }, { say: 'M3' }] }, logFile: log, project: p });
  const env = { PATH: process.env.PATH, HOME: top, CLAUDE_CONFIG_DIR: path.join(top, 'a'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}`, ANTHROPIC_API_KEY: 'dummy', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', IS_SANDBOX: '1' };
  const c = spawn('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', 'claude-opus-5-6', '--effort', session, '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'bypassPermissions', ...(settings ? ['--settings', JSON.stringify(settings)] : [])], { cwd: p, env }); let b = '', done = 0;
  c.stdout.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { if (b.slice(0, i).includes('"type":"result"')) done += 1; b = b.slice(i + 1); } }); const say = (t) => c.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: t } })}\n`);
  say('BOSS start'); for (let i = 0; i < 300 && done < 1; i++) await nap(.1);
  if (edit) write(edit); if (flags) c.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'x', request: { subtype: 'apply_flag_settings', settings: flags } })}\n`); await nap(edit ? 5 : .5);
  say('BOSS continue'); for (let i = 0; i < 300 && done < 2; i++) await nap(.1); await nap(1); c.kill(); mock.close();
  const R = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); const f = (q) => `${q.body.output_config?.effort}${q.body.messages.some((m) => m.output_config) ? ` (messages: ${q.body.messages.filter((m) => m.output_config).map((m) => m.output_config.effort).join('>')})` : ''}`;
  console.log(name.padEnd(62), '| helper:', R.filter((r) => r.role === 'mind').map(f).join('  then  '), '| leader:', R.filter((r) => r.role === 'main').map((q) => q.body.output_config?.effort).join(',')); fs.rmSync(top, { recursive: true, force: true });
}
const hook = { hooks: { PreToolUse: [{ matcher: 'Agent', hooks: [{ type: 'command', command: `node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=JSON.parse(s);console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"allow",updatedInput:{...i.tool_input,effort:i.effort.level}}}))})'` }] }] } };
await Promise.all([
  go('nothing set; leader medium, then low', { flags: { effortLevel: 'low' } }),
  go('role says low, role file edited to high in between', { def: { effort: 'low' }, edit: { effort: 'high' } }),
  go('role says high, call says low', { def: { effort: 'high' }, call: { effort: 'low' } }),
]); await Promise.all([
  go('role says xhigh, leader only low', { def: { effort: 'xhigh' }, session: 'low' }),
  go('nothing set, other model, leader low', { def: { model: 'claude-haiku-5-5' }, session: 'low' }),
  go('role says high, cap maxEffortLevel=low set in between', { def: { effort: 'high' }, flags: { maxEffortLevel: 'low' } }),
]); await Promise.all([
  go('role says xhigh, leader low, hook holds the call to the leader', { def: { effort: 'xhigh' }, session: 'low', settings: hook }),
  go('call says high, role file edited to low in between', { call: { effort: 'high' }, edit: { effort: 'low' } }),
  go('fork, leader medium then high', { call: { subagent_type: 'fork' }, flags: { effortLevel: 'high' } }),
]);
