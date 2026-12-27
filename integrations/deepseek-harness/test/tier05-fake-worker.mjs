// Test double for Tier 0.5. Makes NO network/API calls and touches no project files.
const mode = process.env.FAKE_T05_MODE || 'success';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const step = (n, input, output) => process.stderr.write(`[claude-agent] step ${n}/12 claude-opus-5-6 stop=tool_use in=${input} out=${output} thinking=5 1ms\n`);
if (mode === 'success') {
  for (let n = 1; n <= 3; n++) { step(n, 100, 10); await sleep(25); }
  process.stdout.write('FAKE CONTROLLER FINAL\n');
} else {
  step(1, 100, 10);
  setInterval(() => {}, 1000);
}
