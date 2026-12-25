// What a text claims about files is compared with the files, and what cannot be known here is not called wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { asked, project, result, step } from './helper.mjs';

// A project like any other: the harness's own code is not part of its index.
const ELSEWHERE = { own: { agnostic: '/nowhere' } };

test('invented files, lines and quotes are found, what is real or planned is not', (t) => {
  const p = project(t, { 'src/sub/a.js': 'export const alpha = 1;\nexport function beta() { return alpha; }\n' }, ELSEWHERE);
  p.h(['index']);
  const bad = (text) => { const r = `${p.ask('check -', text)}`; return /^Nothing in it/.test(r) ? '' : r; };
  assert.equal(bad('`src/sub/a.js:2` holds `beta`, called from src/sub/a.js:1-2.'), '');
  assert.match(bad('It is in src/sub/b.js:2.'), /src\/sub\/b\.js does not exist\. Did you mean src\/sub\/a\.js\?|src\/sub\/b\.js does not exist/);
  assert.match(bad('See src/sub/a.js:90.'), /:90 does not exist: the file has \d lines/);
  assert.match(bad('See `src/sub/a.js:1` `const gamma = 2;`'), /does not contain `const gamma = 2;`\. Line 1 reads: export const alpha = 1;/);
  assert.match(bad('`betaOfAll()` does it.'), /`betaOfAll` appears nowhere/);
  assert.equal(bad('I will create src/sub/new.js for this.'), '');
  assert.match(bad('This should work now.'), /Unproven wording/); assert.equal(bad('This should work now (unverified).'), '');
});
test('a path is judged only where somebody can know it', (t) => {
  const p = project(t, { 'my.app/x.md': 'x\n' }), bad = (text) => { const r = `${p.ask('check -', text)}`; return /^Nothing in it/.test(r) ? '' : r; };
  p.h(['index']); const home = p.env.HOME || process.env.HOME || process.env.USERPROFILE, name = `h-check-${process.pid}.txt`;
  fs.writeFileSync(path.join(home, name), 'x\n'); t.after(() => fs.rmSync(path.join(home, name), { force: true }));
  assert.equal(bad(`It is in ~/${name}.`), ''); assert.match(bad('It is in ~/h-check-none.txt.'), /~\/h-check-none\.txt does not exist/);
  for (const text of ['docs.example.com/en/hooks.md explains it.', 'See github.com/a/b/blob/main/readme.md.', 'Look at %HARNESS_NOT_SET%\\App\\config.json.', 'Look at $env:HARNESS_NOT_SET\\App\\config.json.', 'Look at `$HARNESS_NOT_SET/app/config.json`.']) assert.equal(bad(text), '', text);
  assert.equal(bad('my.app/x.md is there.'), ''); assert.match(bad('my.app/y.md is there.'), /my\.app\/y\.md does not exist/);
  if (process.platform !== 'win32') assert.equal(bad('On their computer it is `C:\\Games\\x\\y.xml`.'), '');
});
test('coverage counts what was really opened, through the app or through h', (t) => {
  const p = project(t, { 'a.js': 'export const a = 1;\n', 'b.js': 'export const b = 1;\n', 'c.js': 'export const c = 1;\n', 'd.js': 'export const d = 1;\n' }, ELSEWHERE);
  p.h(['index']); p.hook('SessionStart', { source: 'startup' });
  const call = (id, name, input) => step(`m${id}`, { output_tokens: 1 }, [{ type: 'tool_use', id, name, input }]);
  p.lines(p.transcript, [asked('go'), call('1', 'Read', { file_path: p.at('a.js') }), result('1', '1\tx'), call('2', 'mcp__h__h', { q: 'find c\nshow b' }), result('2', '## find c\nconst c  c.js:1  export const c = 1\n## show b\nb.js:1-1  const b\n1\texport const b = 1;'),
    call('3', 'Read', { file_path: p.at('d.js') }), result('3', 'refused', true), call('4', 'Bash', { command: 'node .harness/h.mjs find d' }), result('4', 'const d  d.js:1-1  export const d = 1')]);
  assert.match(`${p.ask('coverage "*.js"')}`, /^2 of 4 files were opened\. Not opened:\nc\.js\nd\.js$/);
});
// A name that stands at a cited line of a real file outside the index is not invented; a cited line without it excuses nothing.
test('a name that stands at a cited line of a file outside the index is not called invented', (t) => {
  const p = project(t, { 'src/sub/a.js': 'export const alpha = 1;\n' }, ELSEWHERE);
  p.h(['index']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-outside-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'lib.js').split(path.sep).join('/'); fs.writeFileSync(path.join(dir, 'lib.js'), 'const x = 1;\nexport function fireTurret() { return x; }\n');
  const bad = (text) => { const r = `${p.ask('check -', text)}`; return /^Nothing in it/.test(r) ? '' : r; };
  assert.equal(bad(`\`fireTurret\` is the turret call, see ${file}:2.`), '', 'a name at the cited line is real');
  assert.equal(bad(`\`fireTurret\` is the turret call, see \`${file}:2\`.`), '', 'the same with the citation in backticks');
  assert.match(bad(`\`fireTurret\` is the turret call, see ${file}:1.`), /`fireTurret` appears nowhere/, 'a cited line without the name excuses nothing');
  assert.match(bad('`fireTurret` is the turret call.'), /`fireTurret` appears nowhere/);
  const kept = path.join(dir, '.harness', 'ledger', 'human', 'lib.js'); fs.mkdirSync(path.dirname(kept), { recursive: true }); fs.writeFileSync(kept, 'export function fireTurret() { return 1; }\n');
  assert.match(bad(`\`fireTurret\` is the turret call, see ${kept.split(path.sep).join('/')}:1.`), /`fireTurret` appears nowhere/, 'a file the guard protects is not read, so it excuses nothing');
});
