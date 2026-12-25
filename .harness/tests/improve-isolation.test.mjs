// The test run of a change in improve runs the way a gate's test run does: a harness variable of the caller does not reach the test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runOut } from '../grow/improve.mjs';

test('a test run of improve does not inherit the harness home of its caller', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-isolation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  fs.writeFileSync(path.join(dir, 'home.test.mjs'), "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('the harness home of the caller is not set here', () => { assert.equal(process.env.HARNESS_HOME, undefined); });\n");
  const was = process.env.HARNESS_HOME;
  t.after(() => { if (was === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = was; });
  process.env.HARNESS_HOME = dir;
  const out = runOut(dir, 'home.test.mjs');
  assert.equal(out.ran, 1, 'the test ran');
  assert.equal(out.passed, 1, 'the caller harness home did not reach the test');
});
