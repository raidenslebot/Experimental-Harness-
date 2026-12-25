// A cause is answered only by a change the Agnostic Harness accepted, which has arrived here, whose test is here and passes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { agnostic, guest, save } from './family.mjs';

const GREET = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('greeting', () => assert.ok(fs.existsSync(new URL('../greet.mjs', import.meta.url))));\n";
const ADOPTED = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport fs from 'node:fs';\ntest('adopted', () => assert.ok(fs.existsSync(new URL('../adopted.mjs', import.meta.url))));\n";
const complaint = (child, id, cause) => { const f = child.at('.harness/ledger/human/reviews.jsonl'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, `${JSON.stringify({ id, part: 'gate', cause, by: 'human' })}\n`); };
const H = (p, args) => `${p.h(['improve', ...args])}`;

test('a cause is answered only by an accepted change that arrived with its test, and it is unanswered again when the test goes', (t) => {
  const home = agnostic(t), child = guest(t, home, 'Zorgon');
  home.put('.harness/tests/greet.test.mjs', GREET);
  const id = /H-[0-9a-z]{4}/.exec(H(home, ['start', 'no greeting', '--case', 'tests/greet.test.mjs', '--expect', 'a greeting file']))[0];
  home.put('.harness/greet.mjs', 'export {};\n');
  assert.match(H(home, ['check', id]), /accepted|passes/i);
  assert.match(home.run('git', ['log', '-1', '--format=%s', 'refs/harness/accepted']), new RegExp(`^${id} no greeting`));
  complaint(child, 'M-aaaa', 'the greeting was never checked');
  complaint(child, 'M-bbbb', 'a colour cannot be tested');
  assert.match(H(child, []), /M-aaaa \[gate\]/);
  assert.match(H(child, ['answer', 'M-aaaa', '--change', id, '--test', 'tests/missing.test.mjs']), /does not exist/);
  assert.match(H(child, ['answer', 'M-aaaa', '--change', 'H-zzzz', '--test', 'tests/quick.test.mjs']), /not in the accepted history/);
  assert.match(H(child, ['answer', 'M-bbbb', '--impossible', 'a colour cannot be tested']), /does not count as answered/);
  assert.match(H(child, []), /No check can exist for these[^]*M-bbbb[^]*no check can exist: a colour cannot be tested/);
  child.put('.harness/tests/greet.test.mjs', GREET);
  assert.match(H(child, ['answer', 'M-aaaa', '--change', id, '--test', 'tests/greet.test.mjs']), /has not arrived here yet/);
  child.h(['sync']);
  assert.match(H(child, ['answer', 'M-aaaa', '--change', id, '--test', 'tests/greet.test.mjs']), /is answered by .* fails before the change and passes with it/);
  assert.doesNotMatch(H(child, []), /M-aaaa \[gate\]/, 'answered causes leave the open list');
  fs.rmSync(child.at('.harness/greet.mjs'));
  assert.match(H(child, []), /no check answers yet:[^]*M-aaaa \[gate\]/, 'a test that fails again leaves the cause unanswered');
});

test('a change built without improve start is adopted only with a test that fails before it and passes at it', (t) => {
  const home = agnostic(t);
  home.put('.harness/tests/adopted.test.mjs', ADOPTED); home.put('.harness/adopted.mjs', '');
  save(home, 'add the adopted file');
  assert.match(H(home, ['adopt', 'HEAD', '--case', 'tests/quick.test.mjs', '--expect', 'nothing']), /must fail before/);
  assert.match(H(home, ['adopt', 'HEAD', '--case', 'tests/adopted.test.mjs', '--expect', 'an adopted file']), /adopted from .* add the adopted file/);
  assert.match(H(home, ['history']), /accepted .* add the adopted file/);
});
