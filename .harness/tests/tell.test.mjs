// A folder taken into use is named once per process, and only when another harness reaches into it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('a folder with another harness in it is named once on stderr when it is taken into use', async (t) => {
  const { tell } = await import(pathToFileURL(path.join(import.meta.dirname, '..', 'prove', 'reach.mjs')).href);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'h-test-home-')), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'h-test-tell-'));
  t.after(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(folder, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(folder, '.claude'));
  fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "C:/tools/otherharness/hook.js" stop' }] }] } }));
  const was = process.env.CLAUDE_CONFIG_DIR, write = process.stderr.write, said = []; process.env.CLAUDE_CONFIG_DIR = home;
  process.stderr.write = (s) => { said.push(String(s)); return true; };
  try { tell(folder); tell(folder); } finally { process.stderr.write = write; if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = was; }
  assert.equal(said.length, 1); assert.match(said[0], /Another harness reaches into .*by otherharness/);
});
