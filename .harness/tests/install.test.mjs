// The way of the harness into other projects.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { node } from '../grow/gate.mjs';
import { project } from './helper.mjs';

function folder(t, name, files = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h-far-'))), dir = path.join(base, name), at = (...p) => path.join(dir, ...p);
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); }
  const h = (...args) => { const r = node(dir, ['.harness/h.mjs', ...args], { env: { HARNESS_QUIET: '1', CLAUDE_CONFIG_DIR: path.join(base, 'home') }, input: '' }); return Object.assign(new String(`${r.stdout}${r.stderr}`), { code: r.status }); };
  return { dir, at, h, read: (f) => fs.readFileSync(at(f), 'utf8'), json: (f) => JSON.parse(fs.readFileSync(at(f), 'utf8')) };
}

test('it goes into a folder with spaces in its name, finds out what the project is, and works there', (t) => {
  const home = project(t), p = folder(t, 'My Big Game', { 'package.json': '{"scripts":{"test":"x","start":"y","lint":"z"}}', 'README.md': 'A game.\n', 'NEXT.md': 'Level 3.\n', 'src/hero.js': 'export function jump() { return 1; }\n' });
  const r = home.h(['install', p.dir, '--name', 'Game Harness', '--private', 'Zorg']);
  assert.equal(r.code, 0, `${r}`); assert.match(`${r}`, /Installed in .*My Big Game/); assert.match(`${r}`, /README\.md/); assert.match(`${r}`, /NEXT\.md/); assert.match(`${r}`, /not a git repository/);
  const c = p.json('.harness/project.json');
  assert.equal(c.harness, 'Game Harness'); assert.equal(c.name, 'My Big Game'); assert.deepEqual(c.privateTerms, ['Zorg']);
  assert.equal(path.resolve(c.agnostic), path.resolve(home.dir)); assert.deepEqual(c.verify, ['\\bnpm run test\\b', '\\bnpm run lint\\b']);
  for (const f of ['state', 'lessons', 'library', 'ledger/human']) assert.equal(fs.existsSync(p.at('.harness', f)), false, `${f} stays at home`);
  assert.equal(p.h('setup').code, 0);
  assert.match(`${p.h('find', 'jump')}`, /src\/hero\.js:1/); assert.match(`${p.h('now')}`, /skill tailor/);
  assert.match(`${p.h('find', 'exportHarness')}`, /No declaration matches[\s\S]*Searched [1-7] files/, 'the harness does not stand in the way of the project');
  assert.match(`${r}`, /values taken over as a start/);
  assert.match(`${p.h('values', 'answer.size')}`, /answer\.size = 1500 .*the Agnostic Harness: test/, 'it works from the first minute');
  assert.match(`${p.h('doctor')}`, /values still as the Agnostic Harness chose, not judged for this project yet/);
  p.h('values', 'set', 'answer.size = 900 | longer answers were never read');
  home.h(['values', 'set', 'answer.size = 1800 | x']); home.h(['values', 'set', 'answer.line = 160 | x']); home.h(['install', p.dir]);
  assert.match(`${p.h('values', 'answer.size')}`, /answer\.size = 900 /, 'what was judged here stays'); assert.match(`${p.h('values', 'answer.line')}`, /answer\.line = 160 /, 'the rest follows');
});
test('an update brings the new version and keeps everything the project made its own', (t) => {
  const home = project(t), p = folder(t, 'x', { 'a.js': '1\n' });
  home.h(['install', p.dir, '--name', 'X Harness']);
  p.h('decide', 'Blue it is', '--why', 'they said so');
  const own = { 'project.json': JSON.stringify({ ...p.json('.harness/project.json'), goals: 'Win.', adapters: ['local-x'] }), 'adapters/local-x.mjs': 'export default {};\n', 'adapters/local-x/data.json': '{}', 'lessons/mine.md': '---\ntitle: Mine\nwhen: always\nscope: project\nstatus: trusted\n---\n' };
  for (const [f, text] of Object.entries(own)) { fs.mkdirSync(path.dirname(p.at('.harness', f)), { recursive: true }); fs.writeFileSync(p.at('.harness', f), text); }
  fs.appendFileSync(p.at('.harness/know/trim.mjs'), '// Better here.\n');
  for (const f of ['know/trim.mjs', 'know/notes.mjs']) fs.appendFileSync(home.at('.harness', f), '// Newer.\n');
  const r = home.h(['install', p.dir]);
  assert.match(`${r}`, /^Updated in/); assert.match(`${r}`, /Improved there and left alone: know\/trim\.mjs/);
  assert.match(p.read('.harness/know/notes.mjs'), /Newer/); assert.match(p.read('.harness/know/trim.mjs'), /Better here/); assert.doesNotMatch(p.read('.harness/know/trim.mjs'), /Newer/);
  for (const [f, text] of Object.entries(own)) assert.equal(p.read(`.harness/${f}`), text, f);
  assert.match(`${p.h('now')}`, /Blue it is/);
});
test('it refuses to go into itself, into nothing, and into a folder that is not there', (t) => {
  const p = project(t);
  assert.match(`${p.h(['install'])}`, /Write: h install/); assert.match(`${p.h(['install', p.dir])}`, /own folder/); assert.match(`${p.h(['install', p.at('nowhere')])}`, /own folder|does not exist/);
});
test('an empty folder without git becomes ready in one step', (t) => {
  const home = project(t), p = folder(t, 'empty');
  home.h(['install', p.dir, '--name', 'E Harness']);
  const r = p.h('setup');
  assert.equal(r.code, 0, `${r}`); assert.match(`${r}`, /Written for the app/); assert.match(`${r}`, /Index: \d+ files?/); assert.doesNotMatch(`${r}`, /undecided/);
  assert.match(`${p.h('snap', 'x')}`, /not a git repository/);
  assert.equal(p.h('setup').code, 0, 'and a second time does no harm');
});
