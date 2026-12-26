// Automatic inheritance only takes accepted parent->child pulls, transactionally, and never turns local work into a push.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { node } from '../grow/gate.mjs';
import { accepted } from '../core/git.mjs';
import { accepting, agnostic, guest } from './family.mjs';

const notes = '.harness/know/notes.mjs';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function waitFor(what, ok, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (ok()) return; } catch { /* not written yet */ } await sleep(40); }
  throw new Error(`Timed out waiting for ${what}`);
}
function family(t, name = 'Zorgon') {
  const home = agnostic(t), child = guest(t, home, name);
  const r = child.h(['sync']);
  assert.equal(r.code, 0, `${r}`);
  assert.ok(child.exists('.harness/base.json'));
  return { home, child };
}
const add = (home, rel, marker) => {
  const f = `.harness/${rel}`;
  home.put(f, `${home.read(f)}\n// ${marker}\n`);
  accepting(home);
};
const stamp = (child, age = 2 * 60 * 1000) => {
  const f = child.at('.harness/state/auto-pull.stamp');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '0\n');
  fs.utimesSync(f, new Date(Date.now() - age), new Date(Date.now() - age));
};
const help = (child) => node(child.dir, ['.harness/h.mjs', 'help'], { env: { ...child.env, HARNESS_QUIET: '' }, timeout: 15000 });
const autoLog = (child) => JSON.parse(child.read('.harness/state/sync.json'));
const snapshot = (dir) => {
  const out = {};
  const walk = (d, prefix = '') => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel); else out[rel] = fs.readFileSync(path.join(d, e.name), 'utf8');
    }
  };
  walk(dir); return out;
};
const direct = (child, body, extra = {}) => node(child.dir, ['--input-type=module', '-e', `const { pullAccepted } = await import('./.harness/grow/sync.mjs'); ${body}`], { env: child.env, timeout: 20000, ...extra });

test('an accepted parent update reaches an old unchanged child by itself, once, keeping identity and local files', async (t) => {
  const { home, child } = family(t);
  child.put(notes.replace('notes.mjs', 'local-only.mjs'), '// child private note\n');
  child.put('.harness/tests/pulled-smoke.test.mjs', [
    "import assert from 'node:assert/strict';",
    "import { test } from 'node:test';",
    "import fs from 'node:fs';",
    "test('the accepted parent file reached the staged child', () => assert.match(fs.readFileSync(new URL('../know/notes.mjs', import.meta.url), 'utf8'), /accepted update from parent/));",
    '',
  ].join('\n'));
  const identity = child.read('.harness/project.json');
  add(home, 'know/notes.mjs', 'accepted update from parent');
  const commit = accepted(home.dir);
  stamp(child);
  const r = help(child);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  await waitFor('automatic pull through the ordinary command path', () => child.read(notes).includes('accepted update from parent') && autoLog(child).text.includes('Fetched automatically') && !home.exists('.harness/state/sync.lock'));
  assert.equal(accepted(home.dir), commit, 'the parent accepted history did not move');
  assert.equal(child.read('.harness/project.json'), identity, 'child identity survives');
  assert.equal(child.read('.harness/know/local-only.mjs'), '// child private note\n');
  assert.ok(child.exists('.harness/tests/pulled-smoke.test.mjs'), 'the child keeps its own test');
  assert.equal(home.exists('.harness/know/local-only.mjs'), false);
  assert.equal(home.exists('.harness/tests/pulled-smoke.test.mjs'), false);
  assert.equal(autoLog(child).ok, true);
  // A second call is answered from the cache and rebuilds nothing: the sync log, renewed mark and pulled file stay untouched.
  const before = { log: child.read('.harness/state/sync.json'), renewed: child.read('.harness/state/live/renewed'), mtime: fs.statSync(child.at(notes)).mtimeMs };
  const again = child.h(['pull']);
  assert.match(`${again}`, /Fetched automatically/);
  assert.equal(child.read('.harness/state/sync.json'), before.log);
  assert.equal(child.read('.harness/state/live/renewed'), before.renewed);
  assert.equal(fs.statSync(child.at(notes)).mtimeMs, before.mtime);
});

test('an ordinary command kicks a detached pull, and the throttle stops the next one until the interval has passed', async (t) => {
  const { home, child } = family(t);
  add(home, 'know/notes.mjs', 'interval first');
  stamp(child);
  const quick = help(child);
  assert.equal(quick.status, 0, `${quick.stdout}${quick.stderr}`);
  await waitFor('first interval pull', () => child.read(notes).includes('interval first') && autoLog(child).text.includes('Fetched automatically') && !home.exists('.harness/state/sync.lock'));
  add(home, 'know/notes.mjs', 'interval second');
  const stampBefore = fs.statSync(child.at('.harness/state/auto-pull.stamp')).mtimeMs;
  assert.equal(help(child).status, 0);
  await sleep(900);
  assert.equal(child.read(notes).includes('interval second'), false, 'no pull inside the throttle interval');
  assert.equal(fs.statSync(child.at('.harness/state/auto-pull.stamp')).mtimeMs, stampBefore, 'a throttled call does not even refresh the stamp');
  stamp(child);
  assert.equal(help(child).status, 0);
  await waitFor('second interval pull after the throttle expired', () => child.read(notes).includes('interval second') && !home.exists('.harness/state/sync.lock'));
});

test('automatic pull never promotes local edits, merges both-sided edits, or exchanges lessons and values', async (t) => {
  const { home, child } = family(t);
  const localFile = '.harness/core/text.mjs', both = '.harness/know/notes.mjs', pulled = '.harness/core/util.mjs';
  const localBefore = child.read(localFile), parentLocalBefore = home.read(localFile);
  child.put(localFile, `${localBefore}\n// child local general improvement\n`);
  const mine = `${child.read(both)}\n// child local note\n`;
  child.put(both, mine);
  const lessons = snapshot(child.at('.harness/lessons')), values = child.read('.harness/ledger/values.jsonl');
  home.put(both, `${home.read(both)}\n// accepted parent note\n`);
  home.put(pulled, `${home.read(pulled)}\n// accepted parent utility update\n`);
  accepting(home);
  const commit = accepted(home.dir);
  fs.mkdirSync(home.at('.harness/lessons'), { recursive: true });
  fs.writeFileSync(home.at('.harness/lessons/parent-only.json'), '{"id":"parent-only"}\n');
  fs.appendFileSync(home.at('.harness/ledger/values.jsonl'), `${JSON.stringify({ at: '2026-01-01T00:00:00Z', name: 'auto.exchange.probe', value: 1, why: 'test', by: 'test' })}\n`);
  const r = child.h(['pull']);
  assert.match(`${r}`, /Fetched automatically from the Agnostic Harness: core\/util\.mjs/);
  assert.ok(child.read(pulled).includes('accepted parent utility update'));
  assert.equal(child.read(both), mine, 'a both-sided edit is not auto-merged');
  assert.equal(child.read(localFile), `${localBefore}\n// child local general improvement\n`);
  assert.equal(home.read(localFile), parentLocalBefore, 'the child local edit was not promoted');
  assert.equal(home.read(both).includes('child local note'), false);
  assert.equal(accepted(home.dir), commit);
  assert.deepEqual(snapshot(child.at('.harness/lessons')), lessons);
  assert.equal(child.read('.harness/ledger/values.jsonl'), values);
});

test('a child test failure refuses the update, keeps files and base whole, and is not retried next turn', async (t) => {
  const { home, child } = family(t);
  const attempts = child.at('attempts.txt');
  child.put('.harness/tests/pulled-validation.test.mjs', [
    "import assert from 'node:assert/strict';",
    "import { test } from 'node:test';",
    "import fs from 'node:fs';",
    `test('a focused child check mentions know/notes.mjs', () => { fs.appendFileSync(${JSON.stringify(attempts)}, 'x'); assert.match(fs.readFileSync(new URL('../know/notes.mjs', import.meta.url), 'utf8'), /GOOD-MARK/); });`,
    '',
  ].join('\n'));
  const before = child.read(notes), base = child.read('.harness/base.json');
  add(home, 'know/notes.mjs', 'BAD-MARK is valid JavaScript');
  const commit = accepted(home.dir);
  const r = child.h(['pull']);
  assert.match(`${r}`, /Automatic pull refused/);
  assert.match(`${r}`, /child tests failed/);
  assert.equal(child.read(notes), before, 'no partial pull');
  assert.equal(child.read('.harness/base.json'), base, 'base did not move');
  assert.equal(accepted(home.dir), commit);
  assert.equal(child.read('attempts.txt'), 'x', 'the child test really ran, once');
  const log = child.read('.harness/state/sync.json');
  assert.equal(JSON.parse(log).ok, false);
  await sleep(1100);
  const again = child.h(['pull']);
  assert.match(`${again}`, /Automatic pull refused/);
  assert.equal(child.read('attempts.txt'), 'x', 'the cached refusal did not run the child tests again');
  assert.equal(child.read(notes), before);
  assert.equal(child.read('.harness/base.json'), base);
  assert.equal(child.read('.harness/state/sync.json'), log);
});

test('a syntax error in an accepted parent file is refused before the child is touched', (t) => {
  const { home, child } = family(t);
  const before = child.read(notes), base = child.read('.harness/base.json');
  home.put(notes, `${home.read(notes)}\nconst broken = ;\n`);
  accepting(home);
  const commit = accepted(home.dir);
  const r = child.h(['pull']);
  assert.match(`${r}`, /Automatic pull refused know\/notes\.mjs/);
  assert.match(`${r}`, /does not parse/);
  assert.equal(child.read(notes), before);
  assert.equal(child.read('.harness/base.json'), base);
  assert.equal(accepted(home.dir), commit);
});

test('a hanging child test hits the timeout, leaves the old files and base, and its failure is cached', async (t) => {
  const { home, child } = family(t);
  const started = child.at('started.txt');
  child.put('.harness/tests/pulled-hang.test.mjs', [
    "import { test } from 'node:test';",
    "import fs from 'node:fs';",
    `test('deliberately stuck while checking know/notes.mjs', () => { fs.writeFileSync(${JSON.stringify(started)}, 'started'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000); });`,
    '',
  ].join('\n'));
  const before = child.read(notes), base = child.read('.harness/base.json');
  add(home, 'know/notes.mjs', 'TIMEOUT-MARK valid JavaScript');
  const r = direct(child, 'process.stdout.write(String(pullAccepted({ timeout: 1500 })));');
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /did not finish within 1500 ms/);
  assert.equal(child.read('started.txt'), 'started');
  assert.equal(child.read(notes), before);
  assert.equal(child.read('.harness/base.json'), base);
  const log = child.read('.harness/state/sync.json');
  assert.equal(JSON.parse(log).ok, false);
  const t0 = Date.now();
  const again = child.h(['pull']);
  assert.match(`${again}`, /did not finish within 1500 ms/);
  assert.ok(Date.now() - t0 < 5000, 'the cached failure returned without running the hanging test again');
  assert.equal(child.read('.harness/state/sync.json'), log);
  assert.equal(child.read(notes), before);
  assert.equal(child.read('.harness/base.json'), base);
});

test('an error in the middle of applying immediately restores the files already written and the old base', (t) => {
  const { home, child } = family(t);
  const first = '.harness/core/text.mjs', second = '.harness/core/util.mjs';
  const oldFirst = child.read(first), oldSecond = child.read(second), oldBase = child.read('.harness/base.json');
  for (const [rel, marker] of [['core/text.mjs', 'throw first'], ['core/util.mjs', 'throw second']]) home.put(`.harness/${rel}`, `${home.read(`.harness/${rel}`)}\n// ${marker}\n`);
  accepting(home);
  const r = direct(child, "process.stdout.write(String(pullAccepted({ onBeforeWrite: (f, i) => { if (i === 1) throw new Error('simulated fault while applying'); } })));");
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /failed while applying core\/text\.mjs, core\/util\.mjs: simulated fault while applying/);
  assert.match(r.stdout, /Restored the previous files and base/);
  assert.equal(child.read(first), oldFirst, 'the first written file is back to its old content');
  assert.equal(child.read(second), oldSecond);
  assert.equal(child.read('.harness/base.json'), oldBase);
  assert.equal(child.exists('.harness/state/pull-journal'), false);
  assert.equal(JSON.parse(child.read('.harness/state/sync.json')).ok, false);
});

test('an interrupted apply is restored from its journal on the next pull and never retried silently', (t) => {
  const { home, child } = family(t);
  const first = '.harness/core/text.mjs', second = '.harness/core/util.mjs';
  const oldFirst = child.read(first), oldSecond = child.read(second), oldBase = child.read('.harness/base.json');
  for (const [rel, marker] of [['core/text.mjs', 'journal first'], ['core/util.mjs', 'journal second']]) home.put(`.harness/${rel}`, `${home.read(`.harness/${rel}`)}\n// ${marker}\n`);
  accepting(home);
  const r = direct(child, "process.stdout.write(String(pullAccepted({ onBeforeWrite: (f, i) => { if (i === 1) process.exit(86); } })));");
  assert.equal(r.status, 86, `${r.stdout}${r.stderr}`);
  assert.equal(child.read(first), home.read(first), 'the first file was written before the process was cut off');
  assert.equal(child.read(second), oldSecond, 'the second file was still old');
  assert.equal(child.read('.harness/base.json'), oldBase, 'base was still old');
  assert.ok(child.exists('.harness/state/pull-journal/journal.json'));
  const recovered = child.h(['pull']);
  assert.match(`${recovered}`, /had been interrupted while applying core\/text\.mjs, core\/util\.mjs/);
  assert.equal(child.read(first), oldFirst, 'first file restored');
  assert.equal(child.read(second), oldSecond);
  assert.equal(child.read('.harness/base.json'), oldBase);
  assert.equal(child.exists('.harness/state/pull-journal'), false);
  assert.equal(JSON.parse(child.read('.harness/state/sync.json')).ok, false);
  const log = child.read('.harness/state/sync.json');
  const again = child.h(['pull']);
  assert.match(`${again}`, /had been interrupted/);
  assert.equal(child.read('.harness/state/sync.json'), log);
  assert.equal(child.read(first), oldFirst);
});
