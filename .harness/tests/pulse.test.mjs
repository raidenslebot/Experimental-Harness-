// The standstill notice: a number that has not moved, finished work left unused and open requests with nobody at work
// are told to tier 1 once, with the time. Made-up records only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MIN, countOf, ended, judge, pulseSetting, unserved } from '../lead/pulse.mjs';

const now = Date.parse('2026-12-25T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const setting = { name: 'reports ready', target: 40, command: 'node -e "console.log(40)"' };
const working = { id: 'w1', role: 'worker', name: 'Ares', task: 'write the index of the notes', stopped: 0, trouble: [] };
const finished = { id: 'f1', role: 'worker', name: 'Hermes', task: 'build the reports', stopped: now - 35 * MIN, status: 'DONE', trouble: [] };
const request = { id: 'A-k3xq', text: 'Make every report say ready', at: iso(now - 120 * MIN) };
const stood = { value: 40, since: now - 40 * MIN, sampledAt: now - MIN };

test('the standstill of 40 minutes names the number, the finished run and the request with nobody', () => {
  const out = judge(now, stood, { setting, minds: () => [working, finished], requests: () => [request] });
  assert.match(out.text, /"reports ready" has been at 40, target 40 since 2026-12-25T11:20Z/);
  assert.match(out.text, /Finished and unused: worker Hermes \(DONE\)/);
  assert.match(out.text, /Open requests with nobody at work: A-k3xq Make every report say ready \(open 2 h\)/);
});

test('a request that a live mind names is not called open; the oldest request comes first, at most three', () => {
  const busy = { ...working, task: 'serve A-k3xq now' };
  const reqs = [request, { id: 'A-h8j9', text: 'h', at: iso(now - 400 * MIN) }, { id: 'A-b2c3', text: 'b', at: iso(now - 300 * MIN) }, { id: 'A-d4e5', text: 'd', at: iso(now - 200 * MIN) }, { id: 'A-f6g7', text: 'f', at: iso(now - 100 * MIN) }];
  const out = judge(now, stood, { setting, minds: () => [busy], requests: () => reqs });
  assert.match(out.text, /Open requests with nobody at work: A-h8j9 h \(open 7 h\); A-b2c3 b \(open 5 h\); A-d4e5 d \(open 3 h\)\./);
  assert.doesNotMatch(out.text, /A-f6g7|A-k3xq/);
});

test('silent when no number is named, under 30 minutes, or when nobody is at work', () => {
  assert.equal(judge(now, stood, { setting: null, minds: () => [working], requests: () => [request] }).text, '');
  const young = { value: 40, since: now - 20 * MIN };
  assert.equal(judge(now, young, { setting, minds: () => [working], requests: () => [request] }).text, '');
  assert.equal(judge(now, stood, { setting, minds: () => [finished], requests: () => [request] }).text, '');
});

test('said once per standstill; said again only after 30 minutes or after something changed', () => {
  const first = judge(now, stood, { setting, minds: () => [working, finished], requests: () => [request] });
  const again = judge(now + MIN, first.st, { setting, minds: () => [working, finished], requests: () => [request] });
  assert.equal(again.text, '');
  const later = judge(now + 31 * MIN, first.st, { setting, minds: () => [working, finished], requests: () => [request] });
  assert.notEqual(later.text, '');
  const moved = judge(now + MIN, first.st, { setting, sample: { at: now + MIN, value: 41 }, minds: () => [working, finished], requests: () => [request] });
  assert.equal(moved.text, '');
  assert.equal(moved.st.value, 41);
});

test('a reading that moves starts the clock again; a reading that has not moved keeps it', () => {
  const same = judge(now, stood, { setting, sample: { at: now, value: 40 }, minds: () => [working], requests: () => [] });
  assert.equal(same.st.since, stood.since);
  const moved = judge(now, stood, { setting, sample: { at: now, value: 42 }, minds: () => [working], requests: () => [] });
  assert.equal(moved.st.since, now);
});

test('ended and unserved are plain: a run that ended after the last move, a request nobody names', () => {
  assert.deepEqual(ended([finished, working], stood.since).map((r) => r.id), ['f1']);
  assert.deepEqual(ended([{ ...finished, stopped: stood.since - MIN }], stood.since), []);
  assert.deepEqual(unserved([working], [request]).map((r) => r.id), ['A-k3xq']);
});

test('the setting is read only when a name and a way of reading are both given', () => {
  assert.equal(pulseSetting(undefined), null);
  assert.equal(pulseSetting({ name: 'reports', target: 40 }), null);
  assert.deepEqual(pulseSetting({ name: 'committed reports', target: 40, files: 'done/**/*.md', committed: true }), { name: 'committed reports', target: 40, files: 'done/**/*.md', committed: true });
});

test('a command gives its number, and a command that is slow gives nothing within the timeout', () => {
  assert.equal(countOf({ name: 'x', command: 'node -e "console.log(7)"' }, process.cwd(), 5000), 7);
  const t0 = Date.now();
  assert.equal(countOf({ name: 'x', command: 'node -e "setTimeout(()=>{},20000)"' }, process.cwd(), 300), null);
  assert.ok(Date.now() - t0 < 5000);
});

test('a folder count with committed-only: a project names its committed report folders', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-'));
  try {
    const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    for (const f of ['done/a/report.md', 'done/b/report.md', 'done/c/report.md']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'ready\n'); }
    git('add', '-A'); git('commit', '-q', '-m', 'reports');
    fs.mkdirSync(path.join(dir, 'done/d'), { recursive: true }); fs.writeFileSync(path.join(dir, 'done/d/report.md'), 'not committed\n');
    const committed = { name: 'committed folders', command: 'git ls-tree -d --name-only HEAD done/' };
    assert.equal(countOf(committed, dir, 5000), 3);
    assert.equal(countOf({ name: 'files', files: 'done/**/report.md' }, dir, 5000), 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the events hook runs the notice on every tool call, and the pacing guard covers it so that a failure never denies', () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'run', 'events.mjs'), 'utf8');
  assert.match(src, /PreToolUse: \[[^\]]*'pulse\.before'[^\]]*\]/);
  assert.match(src, /const PACING = \/\^\(\?:[^)]*\|pulse\)\\\./);
});
