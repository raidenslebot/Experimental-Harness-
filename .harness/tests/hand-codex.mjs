// Codex stand-in. It understands only the arguments and events used by hand.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const at = (flag) => args[args.indexOf(flag) + 1];
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const prompt = Buffer.concat(chunks).toString();
const mode = fs.existsSync('mode.txt') ? fs.readFileSync('mode.txt', 'utf8').trim() : '';
const sessions = path.join(process.env.CODEX_HOME, 'sessions', 'test');
const session = args[1] === 'resume' ? args[2] : 'test-session';
const log = path.join(process.env.CODEX_HOME, 'calls.jsonl');
fs.appendFileSync(log, JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env), prompt }) + '\n');
if (mode === 'hold') {
  for (let i = 0; i < 250 && !fs.existsSync('release.txt'); i++) await new Promise((resolve) => setTimeout(resolve, 20));
}
if (mode === 'exit') process.exit(2);
const say = (row) => console.log(JSON.stringify(row));
const report = mode === 'blocked' ? 'BLOCKED. Need a fixture.' : mode === 'partial' ? 'PARTIAL. One check remains.'
  : mode === 'bad-report' ? 'DONE. Inspected `src/missing.js:3`.' : 'DONE. Read the task.';
fs.writeFileSync(at('-o'), report);
if (mode === 'shell') say({ type: 'error', message: 'CreateProcessWithLogonW failed: 1909' });
say({ type: 'thread.started', thread_id: session });
say({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 20, output_tokens: 10 } });
const rollout = path.join(sessions, 'rollout-test.jsonl');
const last = JSON.parse(fs.readFileSync(rollout, 'utf8').trim().split('\n').at(-1)).payload.rate_limits;
last.primary.used_percent += 4;
last.secondary.used_percent += 1;
fs.appendFileSync(rollout, JSON.stringify({ payload: { rate_limits: last } }) + '\n');
