// A commit alone publishes nothing: the harness says so where it matters, and committed work can still be accepted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { node } from '../grow/gate.mjs';
import { project } from './helper.mjs';

const commit = (p, what) => { p.run('git', ['add', '-A', '--', '.harness', ':!.harness/state', ':!.harness/ledger']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', what]); return p.run('git', ['rev-parse', 'HEAD']).trim(); };
const publish = (p) => { const r = node(p.dir, ['--input-type=module', '-e', `const { publish } = await import(${JSON.stringify(pathToFileURL(p.at('.harness/grow/live.mjs')).href)}); console.log(publish(process.cwd()));`], { env: p.env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const agnostic = (t) => {
  const p = project(t, {}, { git: true, own: { name: 'Agnostic Harness', harness: 'Agnostic Harness', agnostic: '' } });
  for (const f of fs.readdirSync(p.at('.harness/tests'))) fs.rmSync(p.at('.harness/tests', f));
  p.put('.harness/tests/quick.test.mjs', "import { test } from 'node:test';\ntest('quick', () => {});\n");
  commit(p, 'start');
  return p;
};

test('when commits are ahead of the version that answers, a missing command and the doctor say so', (t) => {
  const p = agnostic(t), live = publish(p), said = (args) => `${p.h(args)}`, ahead = new RegExp(`The version that answers is ${live}\\. 1 commit that changed \\.harness since then is not in it`);
  assert.doesNotMatch(said(['nonsense']), /version that answers/);
  p.put('.harness/know/hello.mjs', 'export const hello = 1;\n'); commit(p, 'work');
  assert.match(said(['nonsense']), ahead);
  assert.match(said(['doctor']), ahead);
  publish(p);
  assert.doesNotMatch(said(['doctor']), /version that answers/);
});
test('work that was committed before it was examined is accepted and goes live', (t) => {
  const p = agnostic(t); p.run('git', ['update-ref', 'refs/harness/accepted', 'HEAD']); publish(p);
  p.put('.harness/tests/hello.test.mjs', "import assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport { test } from 'node:test';\ntest('x', () => assert.ok(fs.existsSync(new URL('../hello.mjs', import.meta.url))));\n");
  const id = /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'no greeting', '--case', 'tests/hello.test.mjs', '--expect', 'a greeting'])}`)[0];
  p.put('.harness/hello.mjs', 'export const hello = 1;\n');
  const head = commit(p, 'a greeting');
  assert.match(`${p.h(['improve', 'check', id])}`, /Accepted as/);
  assert.equal(p.run('git', ['rev-parse', 'refs/harness/accepted']).trim(), head);
  assert.equal(p.read('.harness/state/live/current').trim(), head.slice(0, 12));
});
