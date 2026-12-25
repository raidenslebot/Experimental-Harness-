import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchStep } from '../lead/watchman.mjs';

// A fake clock: every test moves time by its own steps, nothing waits.
const MIN = 6e4, th = { stand: 45, nobody: 6, free: 12 };
const mind = (step, over = {}) => ({ id: 'w1', role: 'worker', name: 'Ada', stopped: false, step: { at: step, text: 'Bash npm test' }, ...over });
const fresh = () => ({ idle: null, told: new Set() });
const run = (st, t, rows, over = {}) => watchStep(st, { now: t, rows, free: 40, reset: false, ...over }, th);

test('quiet while somebody works and steps often', () => {
  const st = fresh(), t0 = 1e12;
  for (let m = 0; m <= 40; m += 1) assert.deepEqual(run(st, t0 + m * MIN, [mind(t0 + m * MIN - 2 * MIN)]), []);
});
test('wakes once when nobody works for the threshold, and again after work resumes', () => {
  const st = fresh(), t0 = 1e12;
  for (let m = 0; m < 6; m += 1) assert.deepEqual(run(st, t0 + m * MIN, []), [], `minute ${m}`);
  assert.deepEqual(run(st, t0 + 6 * MIN, []), ['Nobody is at work.']);
  assert.deepEqual(run(st, t0 + 7 * MIN, []), []);
  run(st, t0 + 8 * MIN, [mind(t0 + 8 * MIN)]);
  for (let m = 9; m < 15; m += 1) run(st, t0 + m * MIN, [mind(t0 + m * MIN)]);
  assert.deepEqual(run(st, t0 + 15 * MIN, []), [], 'the idle clock starts again');
  assert.deepEqual(run(st, t0 + 21 * MIN, []), ['Nobody is at work.']);
});
test('wakes once when a working mind stands still for the threshold', () => {
  const st = fresh(), t0 = 1e12;
  assert.deepEqual(run(st, t0 + 44 * MIN, [mind(t0)]), []);
  const got = run(st, t0 + 46 * MIN, [mind(t0)]);
  assert.equal(got.length, 1);
  assert.match(got[0], /worker Ada stands still.*Bash npm test/);
  assert.deepEqual(run(st, t0 + 47 * MIN, [mind(t0)]), [], 'said once');
});
test('a stopped mind does not count as standing', () => {
  const st = fresh(), t0 = 1e12;
  assert.deepEqual(run(st, t0 + 60 * MIN, [mind(t0, { stopped: true })]), []);
});
test('wakes when the disk runs low, and again only after it was freed', () => {
  const st = fresh(), t0 = 1e12, one = [mind(t0)];
  assert.deepEqual(run(st, t0, one, { free: 12.5 }), []);
  assert.equal(run(st, t0, one, { free: 11 }).length, 1);
  assert.deepEqual(run(st, t0, one, { free: 11 }), []);
  assert.deepEqual(run(st, t0, one, { free: 13 }), []);
  assert.equal(run(st, t0, one, { free: 11 }).length, 1);
});
test('wakes when a five-hour limit was reset, once', () => {
  const st = fresh(), t0 = 1e12, one = [mind(t0)];
  assert.match(run(st, t0, one, { reset: true })[0], /limit was reset/);
  assert.deepEqual(run(st, t0, one, { reset: true }), []);
});
test('the thresholds are values of the harness, with a meaning and a baseline', async () => {
  const { definitions } = await import('../core/values.mjs');
  for (const [name, base] of [['watch.stand', 45], ['watch.nobody', 6], ['watch.free', 12]]) {
    assert.match(definitions()[name]?.what || '', /./, name);
    assert.equal(definitions()[name].baseline, base, name);
  }
});
