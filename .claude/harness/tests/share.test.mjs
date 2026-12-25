import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './helper.mjs';

const agnostic = (t) => project(t, {}, { git: true, own: { name: 'Agnostic Harness', harness: 'Agnostic Harness', agnostic: '' } });
// The tests inside these copies would start this whole file again.
const lean = (p) => { for (const f of fs.readdirSync(p.at('.claude/harness/tests'))) if (!['guard.test.mjs', 'helper.mjs'].includes(f)) fs.rmSync(p.at('.claude/harness/tests', f)); p.run('git', ['add', '-A']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'lean']); return p; };
function guest(t, home) {
  const p = project(t, { 'package.json': '{"scripts":{"test":"x"}}', 'README.md': 'A clock.\n' });
  fs.rmSync(p.at('.claude'), { recursive: true, force: true });
  p.put('.claude/settings.json', JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'own.sh' }] }] } }));
  const r = home.h(['install', p.dir, '--name', 'Clock Harness']);
  assert.equal(r.code, 0, `${r}`);
  return p;
}
const lib = '.claude/harness/lib/trim.mjs', edit = (p, f, text) => fs.writeFileSync(p.at(f), `${p.read(f)}${text}`);

test('the harness goes into a project and leaves what the project already had', (t) => {
  const p = guest(t, lean(agnostic(t)));
  const s = JSON.parse(p.read('.claude/settings.json'));
  assert.equal(s.model, 'opus'); assert.equal(s.hooks.Stop.length, 2); assert.ok(s.hooks.PreToolUse);
  const own = JSON.parse(p.read('.claude/harness/project.json'));
  assert.equal(own.harness, 'Clock Harness'); assert.match(own.verify.join(' '), /npm run test/);
  assert.match(`${p.h(['sync', '--dry'])}`, /Would send: nothing\nWould fetch: nothing/);
});
test('an improvement made in a project reaches the Agnostic Harness, and one made there comes back', (t) => {
  const home = lean(agnostic(t)), p = guest(t, home);
  edit(p, lib, '// Better here.\n');
  assert.match(`${p.h(['sync'])}`, /Adopted by the Agnostic Harness: harness\/lib\/trim\.mjs/);
  assert.match(home.read(lib), /Better here/);
  edit(home, '.claude/harness/lib/notes.mjs', '// Better there.\n');
  home.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qam', 'x']); home.run('git', ['update-ref', 'refs/harness/accepted', 'HEAD']);
  edit(p, lib, '// And better again.\n');
  const r = `${p.h(['sync'])}`;
  assert.match(r, /Fetched from the Agnostic Harness: harness\/lib\/notes\.mjs/); assert.match(home.read(lib), /better again/i);
  assert.match(p.read('.claude/harness/lib/notes.mjs'), /Better there/);
  assert.match(`${p.h(['sync'])}`, /level/);
});
test('nothing private and nothing broken gets into the shared harness', (t) => {
  const home = lean(agnostic(t)), p = guest(t, home);
  const own = JSON.parse(p.read('.claude/harness/project.json')); own.privateTerms = ['Tourbillon']; p.put('.claude/harness/project.json', JSON.stringify(own));
  edit(p, lib, '// Tourbillon needs this.\n');
  assert.match(`${p.h(['sync'])}`, /names Tourbillon/);
  p.put(lib, home.read(lib)); edit(p, '.claude/harness/lib/guard.mjs', 'const broken = ;\n');
  assert.match(`${p.h(['sync'])}`, /refuses .*guard\.mjs/s);
  assert.doesNotMatch(home.read('.claude/harness/lib/guard.mjs'), /broken/);
});
test('a change is accepted only when its case fails before and passes after, and nothing else suffers', (t) => {
  const p = lean(agnostic(t)), start = (kase) => /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'no greeting', '--case', kase, '--expect', 'a greeting'])}`)?.[0];
  const kase = (text) => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('x', () => ${text});\n`;
  p.put('.claude/harness/tests/hello.test.mjs', kase('assert.ok(true)'));
  const a = start('tests/hello.test.mjs');
  assert.match(`${p.h(['improve', 'check', a])}`, /passes on the accepted version too/);
  p.put('.claude/harness/tests/hello.test.mjs', kase("assert.ok(fs.existsSync(new URL('../hello.mjs', import.meta.url)))"));
  assert.match(`${p.h(['improve', 'check', a])}`, /still fails/);
  p.put('.claude/harness/hello.mjs', 'export const hello = 1;\n');
  const gate = p.read('.claude/harness/lib/gate.mjs'); edit(p, '.claude/harness/lib/gate.mjs', '// softer\n');
  assert.match(`${p.h(['improve', 'check', a])}`, /not for the improving agent/);
  p.put('.claude/harness/lib/gate.mjs', gate); const rule = p.read('.claude/rules/harness.md'); edit(p, '.claude/rules/harness.md', 'One more order for everybody.\n');
  assert.match(`${p.h(['improve', 'check', a])}`, /Always-on text grew/);
  p.put('.claude/rules/harness.md', rule);
  const ok = p.h(['improve', 'check', a]);
  assert.equal(ok.code, 0, `${ok}`); assert.match(`${ok}`, /Accepted as/);
  assert.match(p.run('git', ['log', '-1', '--format=%s', 'refs/harness/accepted']), /no greeting/);
  assert.match(`${p.h(['improve', 'history'])}`, /accepted .* no greeting/);
  fs.rmSync(p.at('.claude/harness/tests/guard.test.mjs')); p.put('.claude/harness/tests/two.test.mjs', kase("assert.ok(fs.existsSync(new URL('../two.mjs', import.meta.url)))")); p.put('.claude/harness/two.mjs', '');
  assert.match(`${p.h(['improve', 'check', start('tests/two.test.mjs')])}`, /guard\.test\.mjs was removed/);
});
