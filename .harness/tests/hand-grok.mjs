// Grok stand-in. Usage and prompt calls both record their arguments locally.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), home = process.env.HOME;
const balanceFile = path.join(home, 'usage.json'), balance = JSON.parse(fs.readFileSync(balanceFile, 'utf8'));
const calls = path.join(home, 'calls.jsonl');
const call = { args, cwd: process.cwd(), env: Object.keys(process.env), plugins: fs.readFileSync('.grok/config.toml', 'utf8') };
if (args[0] === 'usage') console.log(JSON.stringify(balance));
else {
  const task = /^Read the task in (.+)\. Read, search/.exec(args.at(-1))?.[1];
  call.prompt = fs.readFileSync(task, 'utf8');
  call.files = fs.readdirSync('.', { recursive: true }).map((f) => f.replaceAll('\\', '/')).sort();
  balance.usedPercent += 6;
  fs.writeFileSync(balanceFile, JSON.stringify(balance));
  console.log('local banner');
  console.log(JSON.stringify({ sessionId: args.includes('-r') ? args[args.indexOf('-r') + 1] : 'grok-session',
    result: 'DONE. Inspected the source.', usage: { input_tokens: 70, cache_read_input_tokens: 30, output_tokens: 11 } }, null, 2));
}
fs.appendFileSync(calls, JSON.stringify(call) + '\n');
