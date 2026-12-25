// A command that takes its text from a pipe ends when the pipe stays open and empty. The test has its own timeout.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

test('a command with an open, empty pipe ends with a clear message', async () => {
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, '..', 'h.mjs'), 'values', 'set'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const code = await new Promise((done) => {
    const t = setTimeout(() => { child.kill(); done('timeout'); }, 30000);
    child.on('exit', (c) => { clearTimeout(t); done(c); });
  });
  assert.notEqual(code, 'timeout', 'the command waited for an open pipe that stayed empty');
  assert.match(out, /lines of the form/);
});
