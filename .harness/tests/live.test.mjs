// The version that answers is always one that passed; what somebody is working on right now can't break anybody else's work.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { node } from '../grow/gate.mjs';
import { project } from './helper.mjs';

const commit = (p, what) => { p.run('git', ['add', '-A', '--', '.harness', ':!.harness/state']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', what]); return p.run('git', ['rev-parse', 'HEAD']).trim(); };
const publish = (p) => { const r = node(p.dir, ['--input-type=module', '-e', `const { publish } = await import(${JSON.stringify(pathToFileURL(p.at('.harness/grow/live.mjs')).href)}); console.log(publish(process.cwd()));`], { env: p.env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const say = (p, word) => p.put('.harness/know/hello.mjs', `export const hello = '${word}';\n`);

test('what is being worked on runs only after it was accepted, and the one before stays at hand', (t) => {
  const p = project(t, {}, { git: true, own: { harness: 'Agnostic Harness', name: 'Agnostic Harness' } }), live = () => fs.readdirSync(p.at('.harness/state/live')).sort();
  const first = commit(p, 'one') && publish(p);
  assert.match(first, /^[0-9a-f]{12}$/); assert.equal(p.read('.harness/state/live/current').trim(), first);
  p.put('.harness/run/commands.mjs', 'this is not code {');
  assert.equal(p.h(['help']).code, 0, 'the accepted version answers');
  assert.notEqual(node(p.dir, ['.harness/h.mjs', 'help'], { env: { ...p.env, HARNESS_LIVE: 'work' } }).status, 0, 'and the broken one only on request');
  p.run('git', ['checkout', '-q', '--', '.harness']); say(p, 'two'); const second = commit(p, 'two') && publish(p);
  assert.notEqual(second, first); assert.deepEqual(live(), [first, second, 'current'].sort(), 'the one before stays');
  say(p, 'three'); const third = commit(p, 'three') && publish(p);
  assert.deepEqual(live(), [second, third, 'current'].sort(), 'older ones go');
  assert.equal(publish(p), third, 'publishing the same version again changes nothing');
  fs.rmSync(p.at('.harness/state/live', third), { recursive: true });
  assert.equal(p.h(['help']).code, 0, 'a version that got lost is no reason to stop');
});
test('without a history there is nothing to publish, and the files themselves run', (t) => {
  const p = project(t);
  assert.equal(publish(p), ''); assert.equal(p.exists('.harness/state/live'), false); assert.equal(p.h(['help']).code, 0);
});
