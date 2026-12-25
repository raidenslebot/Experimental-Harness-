// A small family of harnesses for the tests: the Agnostic Harness with a history of its own, and projects that got it from there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { project } from './helper.mjs';

// The tests inside these copies would start this whole file again, so one quick file stands for all of them.
const QUICK = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { short } from '../core/text.mjs';\ntest('numbers', () => assert.equal(short(1500), '1.5k'));\n";
export const save = (p, what = 'x') => { p.run('git', ['add', '-A']); return p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', what]); };
export const accepting = (home) => { save(home); home.run('git', ['update-ref', 'refs/harness/accepted', 'HEAD']); };
export function agnostic(t) {
  const p = project(t, { '.gitignore': '/.harness/ledger/\n/.harness/lessons/\n/.harness/project.json\n/.harness/base.json\n' }, { git: true, own: { name: 'Agnostic Harness', harness: 'Agnostic Harness', agnostic: '' } });
  for (const f of fs.readdirSync(p.at('.harness/tests'))) fs.rmSync(p.at('.harness/tests', f));
  p.put('.harness/tests/quick.test.mjs', QUICK); p.run('git', ['rm', '-q', '--cached', '.harness/project.json']); save(p);
  return p;
}
// A project of that name into which home has put its harness.
export function guest(t, home, name, { own = {}, files = { 'a.js': '1\n' }, setup = false } = {}) {
  const p = project(t);
  fs.rmSync(p.at('.harness'), { recursive: true, force: true });
  for (const [f, text] of Object.entries(files)) p.put(f, text);
  const r = home.h(['install', p.dir, '--name', `${name} Harness`]); assert.equal(r.code, 0, `${r}`);
  p.put('.harness/project.json', JSON.stringify({ ...JSON.parse(p.read('.harness/project.json')), name, ...own }));
  if (setup) { const s = p.h(['setup']); assert.equal(s.code, 0, `${s}`); }
  return p;
}
// Changes one place in a file of the harness, which has to be there.
export const change = (p, f, from, to) => { assert.ok(p.read(f).includes(from), `${f} holds ${from}`); fs.writeFileSync(p.at(f), p.read(f).replace(from, to)); };
export const append = (p, f, text) => fs.writeFileSync(p.at(f), `${p.read(f)}${text}`);
export const learn = (p, id, title, scope) => p.h(['learn', title, '--id', id, '--when', `${id.replaceAll('-', ' ')} comes up`, '--proof', 'seen in 3 runs', '--scope', scope]);
