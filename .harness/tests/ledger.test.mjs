import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { project } from './helper.mjs';

const id = (r, kind) => new RegExp(`${kind}-[0-9a-z]{4}`).exec(`${r}`)[0];

test('an attempt is measured, kept and compared, and never simply reverted', (t) => {
  const p = project(t, { 'a.js': 'one\n' }, { git: true });
  assert.equal(p.h(['try', 'start', 'Menu flickers']).code, 1, 'no target, no attempt');
  const P = id(p.h(['try', 'start', 'Menu flickers', '--target', 'no flicker in 100 openings', '--measure', 'node count.js']), 'P');
  p.put('a.js', 'two\n');
  const one = p.h(['try', 'log', P, 'cached the layout', '--score', '60', '--by', 'node count.js: 60 of 100', '--gaps', 'first opening; resize']);
  assert.match(`${one}`, /not a failure/); assert.match(`${one}`, /first opening; resize/);
  p.put('a.js', 'three\n');
  const two = p.h(['try', 'log', P, 'moved the redraw', '--score', '40', '--by', 'node count.js: 40 of 100']);
  assert.match(`${two}`, /Attempt 1 came closer/); assert.match(`${two}`, new RegExp(`refs/harness/${P}/1`));
  assert.match(p.run('git', ['show', `refs/harness/${P}/1:a.js`]), /two/, 'every attempt can be brought back');
  const three = p.h(['try', 'log', P, 'double buffer', '--score', '62', '--by', 'node count.js: 62 of 100']);
  assert.match(`${three}`, /step back/); assert.match(`${three}`, /internet/); assert.match(`${three}`, /somebody who has seen none of this/);
  const brief = `${p.h(['try', 'brief', P])}`;
  assert.match(brief, /cached the layout: 60%/); assert.match(brief, /node count\.js/);
});
test('a problem closes only at its target, with proof and without open causes', (t) => {
  const p = project(t, {}, { git: true });
  const P = id(p.h(['try', 'start', 'Slow start', '--target', 'under a second', '--measure', 'time run']), 'P');
  const C = id(p.h(['why', P, 'reads every file']), 'C');
  const D = id(p.h(['why', P, 'no cache', '--of', C, '--proof', 'load.js:4']), 'C');
  p.h(['try', 'log', P, 'cache', '--score', '100', '--by', 'time run: 0.7 s']);
  assert.match(`${p.h(['try', 'done', P, 'cache', '--by', 'time run: 0.7 s'])}`, /Causes still open/);
  p.h(['why', P, '--fixed', D, '--proof', 'cache.js:1']); p.h(['why', P, '--refuted', C, '--proof', 'reads 3 files']);
  assert.equal(p.h(['try', 'done', P, 'cache', '--by', 'time run: 0.7 s']).code, 0);
  assert.match(`${p.h(['try', 'list'])}`, /No open problems/);
});
test('guesses stay guesses until something disproves or proves them', (t) => {
  const p = project(t);
  assert.equal(p.h(['guess', 'add', 'the lock is never freed']).code, 1, 'a guess needs a test');
  const G = id(p.h(['guess', 'add', 'the lock is never freed', '--test', 'log both calls']), 'G');
  assert.match(`${p.h(['now'])}`, new RegExp(G));
  assert.equal(p.h(['guess', 'kill', G]).code, 1, 'and evidence');
  assert.match(`${p.h(['guess', 'kill', G, 'both calls are logged'])}`, /dead/);
  p.h(['now', 'Rewriting the loader.']);
  assert.match(`${p.h(['now'])}`, /Rewriting the loader/);
});
test('lessons need proof, reach the mind whose task they fit, and are withheld when their ground moves', (t) => {
  const p = project(t, { 'conf.js': 'x = 1\n' });
  assert.equal(p.h(['learn', 'Close the database before copying it', '--id', 'close-db', '--when', 'copying the database file']).code, 1);
  assert.equal(p.h(['learn', 'Close the database before copying it', '--id', 'close-db', '--when', 'copying the database file', '--proof', 'copy was broken: conf.js:1', '--files', 'conf.js']).code, 0);
  const start = (id, task) => { p.lines(p.agentFile(id), [{ type: 'user', message: { role: 'user', content: task } }]); return p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git status' }, agent_id: id, agent_type: 'worker' })?.hookSpecificOutput?.additionalContext || ''; };
  assert.match(start('a1', 'Write a script for copying the database file to the backup folder.'), /Close the database/);
  assert.equal(start('a2', 'Draw a red button.'), '');
  p.put('conf.js', 'x = 2\n');
  assert.equal(start('a3', 'Write a script for copying the database file to the backup folder.'), '', 'its evidence changed');
  const own = project(t, {}, { own: { privateTerms: ['Zebra'] } });
  assert.match(`${own.h(['learn', 'Zebra needs a restart', '--id', 'zebra', '--when', 'after an update', '--proof', 'log', '--scope', 'agnostic'])}`, /names Zebra/);
});
test('a change is kept even when the file stays as long and as old as it was', (t) => {
  const p = project(t, { 'a.js': 'one\n' }, { git: true }), age = Math.floor(Date.now() / 1000) - 60, old = (f) => fs.utimesSync(p.at(f), age, age);
  p.run('git', ['config', 'core.trustctime', 'false']); old('a.js'); p.run('git', ['update-index', '--refresh']); old('.git/index');
  p.put('a.js', 'two\n'); old('a.js');
  assert.equal(p.h(['snap', 'x']).code, 0); const name = p.run('git', ['for-each-ref', '--format=%(refname)', 'refs/harness/']).trim().split('\n').at(-1);
  assert.equal(p.run('git', ['show', `${name}:a.js`]), 'two\n');
});
test('an edit right after a commit is kept too, also when the size stays the same', (t) => {
  const p = project(t, { 'a.js': 'v0\n' }, { git: true });
  for (let i = 1; i <= 6; i += 1) {
    p.run('git', ['add', '-A']); p.put('a.js', `v${i}\n`);
    assert.match(p.run('git', ['show', `${id(p.h(['snap']), 'S').replace(/^/, 'refs/harness/')}:a.js`]), new RegExp(`v${i}`));
  }
});
