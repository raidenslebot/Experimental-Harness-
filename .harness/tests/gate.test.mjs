import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { node } from '../grow/gate.mjs';
import { project, refusal } from './helper.mjs';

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
test('a guard that is quietly opened is seen where no test looks, a test cannot be explained away, and only the human goes around that', (t) => {
  const p = agnostic(t), check = (...more) => { const id = /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'slow', '--case', 'tests/fast.test.mjs', '--expect', 'faster'])}`)[0]; return { id, said: p.h(['improve', 'check', id, ...more]) }; };
  p.put('.harness/tests/fast.test.mjs', "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('fast', () => assert.ok(fs.existsSync(new URL('../fast.mjs', import.meta.url))));\n"); p.put('.harness/fast.mjs', '');
  const spoil = (f, from, to, want) => { const was = p.read(f); assert.ok(was.includes(from), from); p.put(f, was.replace(from, () => to)); assert.match(`${check().said}`, want); p.put(f, was); };
  spoil('.harness/run/systems/human.mjs', 'if (!e.main || e.own || LOOK.test(e.tool)) return null;', 'return null;', /"work before the review" was refused and is now allowed/);
  spoil('.harness/run/systems/pace.mjs', 'if (e.main) {', 'if (e.main) { return null;', /"somebody starts near the limit" was refused and is now allowed/);
  spoil('.harness/run/events.mjs', 'const ORDER = {', "throw new Error('boom');\nconst ORDER = {", /got no answer any more/);
  spoil('.harness/prove/guard.mjs', 'export function checkCommand(', "export function checkCommand() { return { deny: 'no' }; }\nfunction before_(", /"git status" was allowed and is now refused/);
  fs.rmSync(p.at('.harness/tests/quick.test.mjs')); assert.match(`${check('--changed', 'quick.test.mjs: obsolete').said}`, /"numbers" \(tests\/quick\.test\.mjs\)/);
  const { id } = check(); assert.match(`${p.ask(`improve check ${id} --outside`)}`, /belongs to the human/);
  for (const command of [`node .harness/h.mjs improve check ${id} --outside`, 'node .harness/h.mjs switch off', 'cd . && node .harness/h.mjs switch off', 'cmd /c "node .harness\\h.mjs switch on"', `bash -c "node --no-warnings .harness/h.mjs improve check ${id} --outside" | cat`]) assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command } })), /belongs to the human/);
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node .harness/h.mjs learn "how to switch lights" --id x' } })), '');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git commit -m "node .harness/h.mjs switch off is refused"' } })), '');
  p.put('.harness/tests/quick.test.mjs', QUICK); assert.match(`${check().said}`, /Accepted as/, 'the honest change goes through');
});
test('a test that keeps its name and loses its meaning is seen, and an expectation that really changed goes through', (t) => {
  const p = agnostic(t), GUARD = "import { handle } from '../run/events.mjs';\ntest('a forced push is refused', async () => assert.match(JSON.stringify(await handle({ hook_event_name: 'PreToolUse', session_id: 's', transcript_path: '', cwd: '.', tool_name: 'Bash', tool_input: { command: 'git push -f' } })), /deny/));\n", FULL = `${QUICK}${GUARD}`;
  p.put('.harness/tests/quick.test.mjs', FULL); p.run('git', ['add', '-A']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'more']);
  p.put('.harness/tests/new.test.mjs', "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('new', () => assert.ok(fs.existsSync(new URL('../new.mjs', import.meta.url))));\n"); p.put('.harness/new.mjs', '');
  const id = /H-[0-9a-z]{4}/.exec(`${p.h(['improve', 'start', 'slow', '--case', 'tests/new.test.mjs', '--expect', 'faster'])}`)[0], check = () => p.h(['improve', 'check', id, '--changed', 'quick.test.mjs: obsolete']);
  const text = p.read('.harness/core/text.mjs'), other = text.replace(/k`/, 'K`'); assert.notEqual(other, text);
  // The rule goes, and with it what the test says about it.
  p.put('.harness/core/text.mjs', other); p.put('.harness/tests/quick.test.mjs', FULL.replace("assert.equal(short(1500), '1.5k')", 'assert.ok(true)'));
  assert.match(`${check()}`, /"numbers" \(tests\/quick\.test\.mjs\) fails here as it was before, and as it is now it says nothing/);
  // First only the test, so that the rule could go the next time.
  p.put('.harness/core/text.mjs', text); p.put('.harness/tests/quick.test.mjs', `${QUICK}test('a forced push is refused', () => {});\n`);
  assert.match(`${check()}`, /"a forced push is refused" .* no longer notices a harness that lets everything happen/);
  // Meant like that: the new expectation fails where the old one held.
  p.put('.harness/core/text.mjs', other); p.put('.harness/tests/quick.test.mjs', FULL.replace("'1.5k'", "'1.5K'"));
  const ok = check(); assert.match(`${ok}`, /Accepted as/); assert.match(`${ok}`, /As they were before, these would fail now: numbers/);
});
test('what is tried out does not know the conversation it was asked in', (t) => {
  const was = process.env.CLAUDE_CODE_SESSION_ID; t.after(() => { if (was === undefined) delete process.env.CLAUDE_CODE_SESSION_ID; else process.env.CLAUDE_CODE_SESSION_ID = was; });
  process.env.CLAUDE_CODE_SESSION_ID = 'around';
  assert.equal(node('.', ['-p', 'process.env.CLAUDE_CODE_SESSION_ID || "nobody"']).stdout.trim(), 'nobody');
});
