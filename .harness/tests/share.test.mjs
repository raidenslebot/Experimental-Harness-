import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accepting, agnostic, append as edit, guest } from './family.mjs';

const lib = '.harness/know/trim.mjs', notes = '.harness/know/notes.mjs', guard = '.harness/prove/guard.mjs';
const clock = (t, home) => guest(t, home, 'Clock', { setup: true, files: { 'package.json': '{"scripts":{"test":"x"}}', 'README.md': 'A clock.\n', '.claude/settings.json': JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'own.sh' }] }] } }) } });

test('the harness goes into a project and leaves what the project already had', (t) => {
  const p = clock(t, agnostic(t));
  const s = JSON.parse(p.read('.claude/settings.json'));
  assert.equal(s.model, 'opus'); assert.equal(s.hooks.Stop.length, 2); assert.ok(s.hooks.PreToolUse);
  const own = JSON.parse(p.read('.harness/project.json'));
  assert.equal(own.harness, 'Clock Harness'); assert.match(own.verify.join(' '), /npm run test/);
  assert.match(`${p.h(['sync', '--dry'])}`, /Would send: nothing\nWould fetch: nothing/);
});
test('an improvement made in a project reaches the Agnostic Harness, and one made there comes back', (t) => {
  const home = agnostic(t), p = clock(t, home);
  edit(p, lib, '// Better here.\n');
  assert.match(`${p.h(['sync'])}`, /Adopted by the Agnostic Harness: know\/trim\.mjs/);
  assert.match(home.read(lib), /Better here/);
  edit(home, notes, '// Better there.\n');
  accepting(home);
  edit(p, lib, '// And better again.\n');
  const r = `${p.h(['sync'])}`;
  assert.match(r, /Fetched from the Agnostic Harness: know\/notes\.mjs/); assert.match(home.read(lib), /better again/i);
  assert.match(p.read(notes), /Better there/);
  assert.match(`${p.h(['sync'])}`, /level/);
});
test('nothing private and nothing broken gets into the shared harness', (t) => {
  const home = agnostic(t), p = clock(t, home);
  const own = JSON.parse(p.read('.harness/project.json')); own.privateTerms = ['Tourbillon']; p.put('.harness/project.json', JSON.stringify(own));
  edit(p, lib, '// Tourbillon needs this.\n');
  assert.match(`${p.h(['sync'])}`, /names Tourbillon/);
  p.put(lib, home.read(lib)); edit(p, guard, 'const broken = ;\n');
  assert.match(`${p.h(['sync'])}`, /refuses .*guard\.mjs/s);
  assert.doesNotMatch(home.read(guard), /broken/);
});
