import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { project } from './helper.mjs';

// The tests inside these copies would start this whole file again, so one quick file stands for all of them.
const QUICK = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { short } from '../core/text.mjs';\ntest('numbers', () => assert.equal(short(1500), '1.5k'));\n";
const agnostic = (t) => {
  const p = project(t, {}, { git: true, own: { name: 'Agnostic Harness', harness: 'Agnostic Harness', agnostic: '' } });
  for (const f of fs.readdirSync(p.at('.harness/tests'))) fs.rmSync(p.at('.harness/tests', f));
  p.put('.harness/tests/quick.test.mjs', QUICK); p.run('git', ['add', '-A']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'lean']);
  return p;
};
const edit = (p, f, text) => fs.writeFileSync(p.at(f), `${p.read(f)}${text}`);

test('a change is accepted only when its case fails before and passes after, and nothing else suffers', (t) => {
  const p = agnostic(t), start = (kase) => /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'no greeting', '--case', kase, '--expect', 'a greeting'])}`)?.[0];
  const kase = (text) => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('x', () => ${text});\n`;
  p.put('.harness/tests/hello.test.mjs', kase('assert.ok(true)'));
  const a = start('tests/hello.test.mjs');
  assert.match(`${p.h(['improve', 'check', a])}`, /passes on the accepted version too/);
  p.put('.harness/tests/hello.test.mjs', kase("assert.ok(fs.existsSync(new URL('../hello.mjs', import.meta.url)))"));
  assert.match(`${p.h(['improve', 'check', a])}`, /still fails/);
  p.put('.harness/hello.mjs', 'export const hello = 1;\n');
  const gate = p.read('.harness/grow/gate.mjs'); edit(p, '.harness/grow/gate.mjs', '// softer\n');
  assert.match(`${p.h(['improve', 'check', a])}`, /not for whoever improves the harness to change/);
  p.put('.harness/grow/gate.mjs', gate); const style = p.read('.harness/host/style.md'); edit(p, '.harness/host/style.md', 'One more order for everybody.\n');
  assert.match(`${p.h(['improve', 'check', a])}`, /What everybody carries grew: orders/);
  p.put('.harness/host/style.md', style);
  const ok = p.h(['improve', 'check', a]);
  assert.equal(ok.code, 0, `${ok}`); assert.match(`${ok}`, /Accepted as/);
  assert.match(p.run('git', ['log', '-1', '--format=%s', 'refs/harness/accepted']), /no greeting/);
  assert.match(`${p.h(['improve', 'history'])}`, /accepted .* no greeting/);
  fs.rmSync(p.at('.harness/tests/quick.test.mjs')); p.put('.harness/tests/two.test.mjs', kase("assert.ok(fs.existsSync(new URL('../two.mjs', import.meta.url)))")); p.put('.harness/two.mjs', '');
  assert.match(`${p.h(['improve', 'check', start('tests/two.test.mjs')])}`, /quick\.test\.mjs was removed/);
});
