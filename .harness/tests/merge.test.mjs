// Many sides improve the same harness. Nobody's work is ever lost, and nobody's work silently wins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { accept, accepted, commitFiles } from '../core/git.mjs';
import { accepting, agnostic, append, change, guest, learn } from './family.mjs';

const news = (p) => p.run(process.execPath, ['--input-type=module', '-e', "const { outOfStep } = await import('./.harness/grow/sync.mjs'); console.log(outOfStep());"]).trim();

test('two improvements at the same time are never lost', (t) => {
  const home = agnostic(t), one = guest(t, home, 'Zorgon'), state = '.harness/state/sync.lock';
  append(one, '.harness/know/notes.mjs', '// One.\n');
  home.put(state, `${process.pid} somebody`);
  assert.match(`${one.h(['sync'])}`, /Another process is busy with "sync"/); assert.match(`${one.h(['sync', '--dry'])}`, /busy/); fs.rmSync(home.at(state));
  const base = accepted(home.dir), a = commitFiles(home.dir, base, new Map([['.harness/a.md', 'a\n']]), 'a'), b = commitFiles(home.dir, base, new Map([['.harness/b.md', 'b\n']]), 'b');
  accept(home.dir, a); assert.throws(() => accept(home.dir, b), /has moved on meanwhile/); assert.equal(accepted(home.dir), a);
  assert.match(`${one.h(['sync'])}`, /Adopted by the Agnostic Harness: know\/notes\.mjs/); assert.match(home.run('git', ['ls-tree', '-r', '--name-only', 'refs/harness/accepted']), /\.harness\/a\.md/);
});
test('when both sides change the same file, both changes live on, and what cannot be joined waits for somebody', (t) => {
  const home = agnostic(t), p = guest(t, home, 'Zorgon'), f = '.harness/know/notes.mjs';
  // Both improved it, in different places, and an update came in between.
  change(p, f, '// Digests of files.', '// Digests of all files.'); change(home, f, '// The newest digest', '// The very newest digest'); accepting(home);
  assert.match(`${home.h(['install', p.dir])}`, /Improved there and left alone: know\/notes\.mjs/);
  assert.match(`${p.h(['sync'])}`, /Adopted by the Agnostic Harness: know\/notes\.mjs/);
  for (const x of [home, p]) { assert.match(x.read(f), /Digests of all files/); assert.match(x.read(f), /The very newest digest/); }
  // The same line on both sides: nobody's version silently wins, however often the exchange runs.
  change(p, f, 'Digests of all files', 'Digests of my files'); change(home, f, 'Digests of all files', 'Digests of our files'); accepting(home);
  for (let i = 0; i < 2; i += 1) assert.match(`${p.h(['sync'])}`, /know\/notes\.mjs changed in both places in the same lines/);
  assert.match(home.read(f), /Digests of our files/); assert.match(p.read(f), /Digests of my files/);
  assert.equal(news(p), 'false', 'the same exchange is not tried again and again'); fs.writeFileSync(p.at(f), home.read(f)); assert.equal(news(p), 'true');
  assert.match(`${p.h(['sync'])}`, /level/); assert.equal(news(p), 'false'); learn(p, 'one-more', 'Measure before you decide', 'agnostic'); assert.equal(news(p), 'true', 'a lesson is news too');
});
test('taking something out is an improvement too, and it goes out like any other', (t) => {
  const home = agnostic(t), p = guest(t, home, 'Zorgon'), own = guest(t, home, 'Quux'), extra = '.harness/host/skills/extra/SKILL.md';
  home.put(extra, '---\nname: extra\ndescription: Something nobody needs.\n---\n# Extra\n'); accepting(home); p.h(['sync']); own.h(['sync']);
  assert.ok(p.exists('.claude/skills/extra/SKILL.md')); append(own, extra, 'But I do.\n');
  home.put('.harness/tests/lean.test.mjs', "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\nimport path from 'node:path';\ntest('x', () => assert.ok(!fs.existsSync(path.join(import.meta.dirname, '../host/skills/extra'))));\n");
  const id = /H-[0-9a-z]{4}/.exec(`${home.h(['improve', 'start', 'a skill nobody uses costs tokens', '--case', 'tests/lean.test.mjs', '--expect', 'less to carry'])}`)[0];
  fs.rmSync(home.at('.harness/host/skills/extra'), { recursive: true }); const r = home.h(['improve', 'check', id]); assert.equal(r.code, 0, `${r}`);
  assert.match(`${p.h(['sync', '--dry'])}`, /Would take out: host\/skills\/extra\/SKILL\.md/); assert.match(`${p.h(['sync'])}`, /Taken out, as in the Agnostic Harness: host\/skills\/extra\/SKILL\.md/);
  assert.equal(p.exists('.harness/host/skills/extra'), false); assert.equal(p.exists('.claude/skills/extra'), false);
  own.h(['sync']); assert.ok(own.exists(extra), 'what a project changed itself is not taken from it');
});
