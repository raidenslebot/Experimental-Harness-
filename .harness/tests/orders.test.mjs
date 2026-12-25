// The texts every agent carries: they must name only what exists, parse as Claude Code reads them, and fit any project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { lint } from '../lib/lint.mjs';
import { sharedFiles } from '../lib/sync.mjs';
import { CLAUDE_DIR, HARNESS, readJson } from '../lib/util.mjs';
import { project } from './helper.mjs';

const texts = fs.readdirSync(path.join(CLAUDE_DIR, 'agents')).map((f) => `agents/${f}`).concat(fs.readdirSync(path.join(CLAUDE_DIR, 'skills')).filter((d) => fs.existsSync(path.join(CLAUDE_DIR, 'skills', d, 'SKILL.md'))).map((d) => `skills/${d}/SKILL.md`));

test('orders name only commands, files and values that exist, and none twice', () => assert.deepEqual(lint(), []));
test('every agent and skill has a readable header', () => {
  for (const f of texts) {
    const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(fs.readFileSync(path.join(CLAUDE_DIR, f), 'utf8'))?.[1];
    assert.ok(head, `${f} has no header`);
    for (const l of head.split(/\r?\n/)) { const m = /^([\w-]+): (.+)$/.exec(l); assert.ok(m, `${f}: "${l}"`); assert.ok(!/^[^"'].*: /.test(m[2]), `${f}: a colon inside an unquoted value breaks the header: ${l}`); }
    assert.match(head, /^name: /m); assert.match(head, /^description: /m);
  }
});
test('every command in the help runs its help, and every hook event is wired to a handler', (t) => {
  const p = project(t), all = [...`${p.h(['help'])}`.matchAll(/^ {2}([a-z]+) /gm)].map((m) => m[1]);
  assert.ok(all.length > 20);
  assert.match(`${p.h(['find', '--help'])}`, /h\.mjs find/); assert.equal(p.h(['nonsense']).code, 1);
  const source = fs.readFileSync(path.join(HARNESS, 'hook.mjs'), 'utf8');
  for (const e of Object.keys(readJson(path.join(HARNESS, 'settings.template.json')).hooks)) assert.ok(new RegExp(`\\b${e}: `).test(source), `no handler for ${e}`);
});
test('the shared files name no person, computer or project', () => {
  for (const f of sharedFiles()) {
    const text = fs.readFileSync(path.join(CLAUDE_DIR, f), 'utf8');
    assert.doesNotMatch(text, /[A-Z]:\\+(?:Users|Games)\\|\/(?:home|Users)\/[a-z]/, f);
    assert.doesNotMatch(text, /[\w.+-]+@(?!localhost|example\.)[\w-]+\.(?:com|net|org|de)\b/, f);
  }
});
test('the installation check finds what is missing and repairs it', (t) => {
  const p = project(t);
  assert.match(`${p.h(['doctor'])}`, /Hooks missing/);
  assert.equal(p.h(['repair']).code, 0); p.h(['index']);
  assert.doesNotMatch(`${p.h(['doctor'])}`, /Hooks missing|undecided|no index/);
  assert.match(p.read('.claude/agents/worker.md'), /^autoCompactWindow: 100000$/m);
  assert.equal(JSON.parse(p.read('.claude/settings.json')).autoCompactWindow, 200000);
});
