// Keeps n processes busy for s seconds.
import { spawn } from 'node:child_process';
const [n, s] = process.argv.slice(2).map(Number);
for (let i = 0; i < n; i++) spawn(process.execPath, ['-e', `const u=Date.now()+${s * 1000};while(Date.now()<u);`], { stdio: 'ignore' });
