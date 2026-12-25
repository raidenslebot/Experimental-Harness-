// The texts every mind carries: they must name only what exists, parse as the app reads them, fit any project, and never
// remind anybody of what they should not have to think about.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CODE } from '../core/util.mjs';
import { settings } from '../grow/host.mjs';
import { lint, printed, slips, unsaid } from '../grow/lint.mjs';
import { sharedFiles } from '../grow/sync.mjs';
import { project } from './helper.mjs';

const HOST = path.join(CODE, 'host');
const heads = fs.readdirSync(path.join(HOST, 'roles')).map((f) => `roles/${f}`).concat(fs.readdirSync(path.join(HOST, 'skills')).map((d) => `skills/${d}/SKILL.md`), 'style.md');

test('orders name only commands and values that exist, repeat nothing, and leave out what nobody should think about', () => assert.deepEqual(lint(), []));
test('the search for unwanted words reads what code prints, and only that', (t) => {
  // Turned by thirteen letters here too.
  const turn = (x) => x.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97)), word = turn('ntrag');
  const said = printed(`// ${word} in a remark\nconst r = /${word} here/, n = 4 / 2; tell('one ${word} at work'); tell(\`two \${r ? "or an ${word} more" : ''} of them\`);`);
  assert.deepEqual(said.filter((x) => x.text.search(unsaid()) >= 0).map((x) => x.text), [`one ${word} at work`, `or an ${word} more`]);
  assert.equal(said.at(-1).text, 'two \u2026 of them'); assert.equal(said[0].line, 2);
  const p = project(t);
  p.put('.harness/know/x.mjs', `export const x = () => 'ask the ${word} first';\n`);
  assert.deepEqual(slips(p.at('.harness')).map((x) => `${x.file}:${x.line}`), ['know/x.mjs:1']);
});
test('every role, skill and the orders of tier 1 have a head that the app can read', () => {
  for (const f of heads) {
    const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(fs.readFileSync(path.join(HOST, f), 'utf8'))?.[1];
    assert.ok(head, `${f} has no head`);
    for (const l of head.split(/\r?\n/)) { const m = /^([\w-]+): (.+)$/.exec(l); assert.ok(m, `${f}: "${l}"`); assert.ok(!/^[^"'{].*: /.test(m[2]), `${f}: a colon inside an unquoted value breaks the head: ${l}`); }
    assert.match(head, /^name: /m); assert.match(head, /^description: /m);
  }
});
test('every command explains itself, and every event the app is told about has somebody who answers it', async (t) => {
  const p = project(t), all = `${p.ask('help')}`.split('\n').map((l) => /^([a-z]+)\b/.exec(l)?.[1]).filter(Boolean);
  assert.ok(new Set(all).size > 30);
  for (const c of new Set(all)) if (c !== 'every') assert.match(`${p.ask(`help ${c}`)}`, new RegExp(`^h ${c}\\b`), c);
  assert.match(`${p.h(['find', '--help'])}`, /^h find/); assert.equal(p.h(['nonsense']).code, 1);
  const source = fs.readFileSync(path.join(CODE, 'run', 'events.mjs'), 'utf8');
  for (const e of Object.keys(settings().hooks)) {
    const steps = new RegExp(`\\b${e}: \\[([^\\]]+)\\]`).exec(source)?.[1];
    assert.ok(steps, `nobody answers ${e}`);
    for (const [, file, fn] of steps.matchAll(/'(\w+)\.(\w+)'/g)) assert.equal(typeof (await import(`../run/systems/${file}.mjs`))[fn], 'function', `${file}.${fn}`);
  }
});
test('the shared files name no person, computer or project', () => {
  for (const f of sharedFiles()) {
    const text = fs.readFileSync(path.join(CODE, f), 'utf8');
    if (!f.startsWith('tests/')) assert.doesNotMatch(text, /[A-Z]:\\+(?:Users|Games)\\|(?<![\w.])\/(?:home|Users)\/[a-z]/, f);
    assert.doesNotMatch(text, /[\w.+-]+@(?!localhost|example\.)[\w-]+\.(?:com|net|org|de)\b/, f);
  }
});
