// A relative delete target is judged from the root and from the working directory of the command, and the stricter answer counts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { project } from './helper.mjs';

const WORK = pathToFileURL(path.resolve(import.meta.dirname, '../run/systems/work.mjs')).href;
// The places are read when the guard loads, so the harness home and the root are set for a child process.
const CHILD = `const { before } = await import(process.env.WORK);
let s = ''; for await (const d of process.stdin) s += d;
const e = JSON.parse(s);
console.log(JSON.stringify(await before({ tool: 'Bash', command: e.command, args: { command: e.command }, role: 'main', cwd: e.cwd, own: false })));`;

test('a relative delete target that the root refuses is refused from a deeper working directory too', (t) => {
  const p = project(t);
  // The harness home sits two levels above the root: root is a/b/c, home is a/.harness.
  const home = p.at('a', '.harness'), root = p.at('a', 'b', 'c'), deep = p.at('a', 'b', 'c', 'd', 'e');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(root, { recursive: true }); fs.mkdirSync(deep, { recursive: true });
  const ask = (command, cwd) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD], { input: JSON.stringify({ command, cwd }), encoding: 'utf8', env: { ...process.env, ...p.env, WORK, HARNESS_HOME: home, HARNESS_ROOT: root } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').at(-1) || 'null');
  };
  const command = 'rm -r ../../.harness';
  // From the root, ../../.harness is the harness home: refused.
  assert.ok(ask(command, root)?.deny, 'the root check must refuse the harness home');
  // From a deeper directory the same text names another folder, so the working directory alone does not see the harness home; the root check still refuses it with its own reason, so that reason must stand.
  assert.match(ask(command, deep)?.deny || '', /what the harness remembers/, 'a deeper working directory must not loosen the refusal');
});
