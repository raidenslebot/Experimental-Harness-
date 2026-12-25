import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { until } from './elsewhere.mjs';
import { project, step } from './helper.mjs';

const MIN = 60000;
const rows = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const ticket = (s) => s.match(/hand-[a-f\d]{12}/)?.[0];
const load = (p, file) => import(pathToFileURL(p.at('.harness', file)).href);

async function fixture(t) {
  const p = project(t, { 'task/src/source.txt': 'Example source\n', 'task/extra.txt': 'Ignore this file.\n',
    'brief.md': 'Inspect `src/source.txt`.\nChanges: nothing.\n' });
  const codex = p.at('codex-store'), grok = p.at('grok-store');
  const reset = Math.ceil(Date.now() / 1000) + 3600;
  const rollout = (primary, secondary = 20) => ({ payload: { rate_limits: {
    primary: { used_percent: primary, resets_at: reset }, secondary: { used_percent: secondary, resets_at: reset + 86400 },
  } } });
  p.put('codex-store/sessions/test/rollout-test.jsonl', JSON.stringify(rollout(10)) + '\n');
  p.put('grok-store/usage.json', JSON.stringify({ usedPercent: 30, period: 'weekly', resetsAt: new Date((reset + 7200) * 1000).toISOString() }));
  const engines = ['codex', 'grok'].map((engine, i) => ({
    engine, open: true, file: process.execPath, args: [p.at('.harness', 'tests', `hand-${engine}.mjs`)],
    home: i ? grok : codex, slots: 1, model: `test-${engine}`, effort: 'high', cost: i + 1,
    ...(i ? { plugins: ['sample-plugin', 'example-hooks'] } : {}),
  }));
  const save = () => p.put('.harness/state/hand.json', JSON.stringify({ engines, privateWords: ['invented confidential phrase'] }));
  save();
  const api = await load(p, 'lead/hand.mjs'), run = await load(p, 'run/hand.mjs'), mail = await load(p, 'core/seats.mjs');
  const who = { id: 'manager-test', session: p.session, transcript: p.transcript, cwd: p.dir };
  const start = (engine = 'codex', opts = {}) => api.hand({ _: [engine], brief: 'brief.md', in: 'task', kind: 'audit', ...opts }, who);
  const book = () => rows(p.at('.harness/state/hand/book.jsonl'));
  const calls = (engine) => rows(path.join(engine === 'codex' ? codex : grok, 'calls.jsonl'));
  const done = (id) => until(() => book().findLast((r) => r.id === id && r.event === 'end'), id);
  return { p, who, start, calls, book, done, api, run, mail, engines, save, reset, rollout };
}

test('Codex starts detached, checks and records the report, and resumes in the same sandbox and folder', async (t) => {
  const f = await fixture(t);
  f.p.put('task/mode.txt', 'hold');
  process.env.HARNESS_HAND_SAMPLE = 'local-fixture';
  process.env.EXAMPLE_ACCESS_TOKEN = 'local-fixture';
  t.after(() => { delete process.env.HARNESS_HAND_SAMPLE; delete process.env.EXAMPLE_ACCESS_TOKEN; });
  const id = ticket(await f.start('codex', { read: true, name: 'review' }));
  assert.ok(id);
  await until(() => f.calls('codex').length, 'spawn');
  assert.equal(f.book().some((r) => r.id === id && r.event === 'end'), false);
  assert.deepEqual(f.api.pending(f.who.session, f.who.id).map((j) => j.id), [id]);
  const second = ticket(await f.start());
  assert.equal((await f.done(second)).why, 'all slots are full');
  f.p.put('task/release.txt', '');
  assert.equal((await f.done(id)).status, 'done');
  const call = f.calls('codex')[0];
  assert.deepEqual(call.args.slice(0, 4), ['exec', '--json', '--skip-git-repo-check', '-o']);
  assert.equal(call.args[call.args.indexOf('-s') + 1], 'read-only');
  assert.equal(call.cwd, f.p.at('task'));
  assert.ok(!call.env.some((k) => /ACCESS_TOKEN|HARNESS/i.test(k)));
  assert.match(f.mail.letters(f.who.id, f.who.session).join('\n'), /DONE\. Read the task/);
  const first = f.book().find((r) => r.event === 'run' && r.id === id);
  assert.equal(first.before['5-hour'].used, 10);
  assert.equal(first.after['5-hour'].used, 14);
  assert.equal(first.after.weekly.used, 21);
  assert.deepEqual(f.book().find((r) => r.id === id && r.event === 'allocation').used, { '5-hour': 4, weekly: 1 });
  assert.match(f.p.read(`.harness/state/hand/${id}/1/codex-report.md`), /^DONE/);
  await f.api.hand({ _: ['more', id, 'Look again at the same source.'] }, f.who);
  await until(() => f.book().filter((r) => r.event === 'end' && r.id === id).length === 2, 'resume');
  const resumed = f.calls('codex')[1];
  assert.deepEqual(resumed.args.slice(0, 3), ['exec', 'resume', 'test-session']);
  assert.ok(resumed.args.includes('sandbox_mode="read-only"'));
  assert.ok(!resumed.args.includes('-C'));
  assert.equal(resumed.cwd, call.cwd);
  assert.match(resumed.prompt, /Look again/);
  assert.match(await f.api.hand({ _: ['list', 'audit'] }), new RegExp(`Unjudged ${id}.*4.0%`));
  assert.match(await f.api.hand({ _: ['judge', id, 'kept', 'Confirmed the report.'] }, f.who), /judged kept/);
  assert.doesNotMatch(await f.api.hand({ _: ['list', 'audit'] }), new RegExp(`Unjudged ${id}`));
});

test('brief, named files and corrections are screened before any launch', async (t) => {
  const f = await fixture(t);
  const planted = [
    ['key or token', 'sk-fixture1234567890abc'],
    ['key or token', 'ACCESS_TOKEN=fictional-value-000'],
    ['key or token', 'Authorization: Bearer fictional-value-000'],
    ['key or token', '-----BEGIN PRIVATE KEY-----'],
    ['mail address', 'invented@example.invalid'],
    ['login', 'username=imaginary-account'],
    ['login', 'FIXTURE\\imaginary'],
    ['harness ledger or state', '.harness/ledger/values.jsonl'],
    ['harness ledger or state', '.harness\\state\\cache.json'],
    ['configured private word', 'INVENTED CONFIDENTIAL PHRASE'],
  ];
  for (const [kind, sample] of planted) {
    for (const direct of [true, false]) {
      f.p.put('brief.md', direct ? `Inspect this sample. ${sample}\n` : 'Inspect `src/source.txt`.\n');
      f.p.put('task/src/source.txt', direct ? 'Example source\n' : sample);
      await assert.rejects(f.start(), (error) => {
        assert.ok(error.message.includes(kind), error.message);
        assert.match(error.message, direct ? /brief\.md/ : /src[/\\]source\.txt/);
        assert.ok(!error.message.includes(sample));
        return true;
      });
    }
  }
  f.p.put('brief.md', 'Use `src/not-here.txt:2`.\n');
  await assert.rejects(f.start(), /brief check failed/);
  f.p.put('brief.md', 'Inspect [the source](src/with%20space.txt).\n');
  f.p.put('task/src/with space.txt', 'The invented confidential phrase.');
  await assert.rejects(f.start(), /with space\.txt contains configured private word/);
  assert.deepEqual(f.calls('codex'), []);
  assert.deepEqual(f.calls('grok'), []);
  f.p.put('brief.md', 'Inspect src/source.txt.\n');
  f.p.put('task/src/source.txt', 'Example source\n');
  const job = ticket(await f.start());
  await f.done(job);
  await assert.rejects(f.api.hand({ _: ['more', job, 'username=imaginary-account'] }, f.who), /correction contains login/);
  assert.equal(f.calls('codex').length, 1);
});

test('Grok gets a file for a long brief, a per-job plugin config and just the named files', async (t) => {
  const f = await fixture(t);
  const prompt = 'Inspect `src/source.txt`.\n' + 'A synthetic task sentence.\n'.repeat(2300);
  f.p.put('brief.md', prompt);
  await assert.rejects(f.start('grok'), /requires --read/);
  const id = ticket(await f.start('grok', { read: true }));
  assert.equal((await f.done(id)).status, 'done');
  const [before, job, after] = f.calls('grok');
  assert.deepEqual(before.args, ['usage', '--json']);
  assert.deepEqual(after.args, ['usage', '--json']);
  assert.equal(job.cwd, f.p.at('.harness/state/hand', id, 'room'));
  assert.match(job.plugins, /^\[plugins\]\ndisabled = \["sample-plugin","example-hooks"\]/);
  assert.deepEqual(job.files, ['.grok', '.grok/config.toml', '.grok/task.md', 'src', 'src/source.txt']);
  assert.ok(job.prompt.startsWith(prompt));
  assert.ok(job.args.at(-1).length < 1000);
  assert.ok(job.args.includes('Bash(*)'));
  assert.ok(job.args.includes('read_file,grep,list_dir'));
  const r = f.book().find((r) => r.id === id && r.event === 'run');
  assert.equal(r.before.weekly.used, 30);
  assert.equal(r.after.weekly.used, 36);
  assert.equal(r.input + r.output, 111);
  await f.api.hand({ _: ['more', id, 'Double-check the source.'] }, f.who);
  await until(() => f.book().filter((x) => x.event === 'end' && x.id === id).length === 2, 'Grok resume');
  const resumed = f.calls('grok').find((x) => x.args.includes('-r'));
  assert.equal(resumed.args[resumed.args.indexOf('-r') + 1], 'grok-session');
  assert.equal(resumed.cwd, job.cwd);
});

test('Grok fence denies each ancestor and sibling separately and closes off-path subtrees', async (t) => {
  const f = await fixture(t);
  for (const file of ['fence/other.txt', 'fence/off/secret.txt', 'fence/on/one.txt', 'fence/on/away/two.txt', 'fence/on/room/allowed.txt', 'drive/file.txt']) f.p.put(file, 'Sample.');
  const roots = [f.p.at('fence'), f.p.at('drive')], room = f.p.at('fence/on/room');
  const rules = f.run.fence(room, roots).filter((v) => v !== '--deny');
  const p = (name) => f.p.at(name).replaceAll('\\', '/');
  for (const name of ['fence/other.txt', 'fence/off', 'fence/off/**', 'fence/on', 'fence/on/one.txt', 'fence/on/away', 'fence/on/away/**', 'drive', 'drive/**']) {
    assert.ok(rules.includes(`Read(${p(name)})`), name);
    assert.ok(rules.includes(`Grep(${p(name)})`), name);
  }
  assert.ok(!rules.some((r) => r.includes(p('fence/on/room')) || r.endsWith(`${p('fence/on')}/*)`) || r.endsWith(`${p('fence/on')}/**)`)));
});

test('auto falls back after a failed run and warns tier 1; an exhausted engine is skipped', async (t) => {
  const f = await fixture(t);
  f.p.put('task/mode.txt', 'partial');
  const id = ticket(await f.start('auto', { read: true }));
  const end = await f.done(id);
  assert.equal(end.status, 'done');
  assert.equal(end.engine, 'grok');
  assert.match(f.mail.letters('', f.who.session).join('\n'), /skipped codex.*report says partial/);
  assert.equal(f.book().filter((r) => r.event === 'run' && r.id === id).length, 2);
  f.p.put('codex-store/sessions/test/rollout-test.jsonl', JSON.stringify(f.rollout(100)) + '\n');
  const next = ticket(await f.start('auto', { read: true }));
  assert.equal((await f.done(next)).engine, 'grok');
  assert.match(f.mail.letters('', f.who.session).join('\n'), /5-hour balance is exhausted/);
  assert.equal(f.calls('codex').length, 1);
  f.engines[0].open = false;
  f.save();
  const closed = ticket(await f.start('auto', { read: true }));
  assert.equal((await f.done(closed)).engine, 'grok');
  assert.match(f.mail.letters('', f.who.session).join('\n'), /skipped codex.*closed by tier 1/);
});

test('shell startup, blocked reports, invalid reports and nonzero exits fail the job', async (t) => {
  const f = await fixture(t);
  for (const [mode, reason] of [['shell', /shell never started/], ['blocked', /report says blocked/],
    ['bad-report', /report check failed/], ['exit', /exited with code 2/]]) {
    f.p.put('task/mode.txt', mode);
    const id = ticket(await f.start());
    const end = await f.done(id);
    assert.equal(end.status, 'failed');
    assert.match(end.why, reason);
    assert.match(f.mail.letters(f.who.id, f.who.session).join('\n'), reason);
  }
});

test('balances are read from the newest rollout and native telemetry, and concurrent jobs split the observed difference', async (t) => {
  const f = await fixture(t);
  f.p.put('codex-store/sessions/archive/rollout-old.jsonl', JSON.stringify(f.rollout(75)));
  fs.utimesSync(f.p.at('codex-store/sessions/archive/rollout-old.jsonl'), 100, 100);
  assert.equal(f.run.codexBalance(f.p.at('codex-store'))['5-hour'].used, 10);
  const r = (used) => ({ '5-hour': { used, resets: 1000, at: 0 } });
  const a = { engine: 'codex', start: 1, end: 4, input: 10, before: r(10), after: r(20) };
  const b = { engine: 'codex', start: 2, end: 5, input: 30, before: r(12), after: r(24) };
  const s = f.api.shares([a, b]);
  assert.equal(s.get(a)['5-hour'], 4);
  assert.equal(s.get(b)['5-hour'], 10);
  const c = { ...a, after: { '5-hour': { used: 0, resets: 2000 } } };
  assert.deepEqual(f.api.shares([c]).get(c), {});
  const telemetry = (used) => f.p.put('.harness/state/limits.json', JSON.stringify({ at: Date.now(),
    limits: [{ kind: 'five_hour', percentUsed: used, resetsAt: (f.reset + 60) * 1000 }] }));
  telemetry(20);
  const native = { agent_id: 'native-test', role: 'worker', session_id: f.who.session, transcript_path: f.who.transcript };
  f.api.nativeStart(native);
  f.p.lines(f.p.agentFile(native.agent_id), [step('one', { input_tokens: 500, output_tokens: 20 })]);
  telemetry(22);
  f.api.nativeEnd({ ...native, last_assistant_message: 'DONE. Checked the fixture.' });
  const list = await f.api.hand({ _: ['list', 'worker'] });
  assert.match(list, /^Advice\./);
  assert.match(list, /claude\/haiku open/);
  assert.match(list, /claude\/sonnet open/);
  assert.match(list, /deepseek closed, no key set/);
  assert.match(list, /78.0% left/);
  assert.match(list, /worker 1 tasks.*520 tokens/);
  assert.match(list, /proposal.*cheap comparison/);
});
