// Test double for Tier 0.5. Makes NO network/API calls and touches no project files.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const mode = process.env.FAKE_T05_MODE || 'success';
if (process.env.FAKE_T05_ARGSFILE) fs.writeFileSync(process.env.FAKE_T05_ARGSFILE, JSON.stringify(process.argv.slice(2)), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const step = (n, input, output) => process.stderr.write(`[claude-agent] step ${n}/12 claude-opus-5-6 stop=tool_use in=${input} fresh=${input} cache_read=0 cache_write=0 out=${output} thinking=5 1ms\n`);
if (mode === 'success') {
  for (let n = 1; n <= 3; n++) { step(n, 100, 10); await sleep(25); }
  process.stdout.write('FAKE CONTROLLER FINAL\n');
} else {
  step(1, 100, 10);
  // A stand-in for the real worker's PowerShell tool children.
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  if (process.env.FAKE_T05_PIDFILE) fs.writeFileSync(process.env.FAKE_T05_PIDFILE, String(grandchild.pid), 'utf8');
  setInterval(() => {}, 1000);
}
