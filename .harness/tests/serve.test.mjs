// The process that stays: whatever happens to the code behind it, every question on the line gets its answer.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { node } from '../grow/gate.mjs';
import { context, project, refusal, step, VALUES } from './helper.mjs';

// The line as the app uses it: many requests at once, each answer found by its number.
function line(t, p, env = {}) {
  const c = spawn(process.execPath, ['.harness/h.mjs', 'serve'], { cwd: p.dir, env: { ...process.env, ...p.env, ...env } }), open = new Map(); let n = 0, rest = '', err = '';
  c.stdout.on('data', (d) => { rest += d; const all = rest.split('\n'); rest = all.pop(); for (const l of all) { const m = JSON.parse(l); open.get(m.id)(m.result ?? m.error); open.delete(m.id); } });
  c.stderr.on('data', (d) => { err += d; });
  const ended = new Promise((done) => { c.on('exit', (code) => done(code)); });
  p.ends.push(async () => { c.stdin.end(); await ended; });
  const send = (method, params) => new Promise((done) => { n += 1; open.set(n, done); c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
  const event = async (hook_event_name, input) => JSON.parse((await send('tools/call', { name: 'event', arguments: { session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name, ...input } })).content[0].text);
  // The app announces each call of the tool with an event, and that is how the harness knows who asks.
  const ask = async (q, who = '') => { n += 1; const id = `toolu_${n}`; await event('PreToolUse', { tool_name: 'mcp__h__h', tool_use_id: id, tool_input: JSON.stringify({ q }), agent_id: who, agent_type: who ? 'worker' : '' }); const r = await send('tools/call', { name: 'h', arguments: { q }, _meta: { 'claudecode/toolUseId': id } }); return Object.assign(new String(r.content[0].text), { bad: !!r.isError }); };
  return { c, send, event, ask, ended, open, err: () => err };
}
const change = (p, f, from, to) => { const text = p.read(f); assert.ok(text.includes(from), `${f} holds ${from}`); p.put(f, text.replace(from, to)); };
// A thread that ends, hangs or answers on request, so that a test can break it on purpose.
const TRAP = `import trapfs from 'node:fs'; import { execFileSync as trapchild } from 'node:child_process'; import { lock as traplock } from '../core/util.mjs';
parentPort.on('message', ({ data }) => { const q = String(data?.q || ''); if (q === 'fall always') process.exit(0); if (q === 'fall once' && !trapfs.existsSync(process.env.HARNESS_HOME + '/state/fell')) { trapfs.writeFileSync(process.env.HARNESS_HOME + '/state/fell', ''); throw new Error('fell'); } if (q === 'hold') traplock('human'); if (q === 'hang' || q === 'hold') for (;;); if (q === 'child') trapchild(process.execPath, ['-e', 'setTimeout(() => {}, 6000)']); if (q === 'print') console.log('{"jsonrpc":"2.0","id":1,"result":"in between"}'); });
parentPort.on('message', async`;
const trapped = (p) => change(p, '.harness/run/brain.mjs', "parentPort.on('message', async", TRAP);

test('forty events and forty questions at once all come back, each to whoever asked', async (t) => {
  const files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/place${i}/thing${i}.js`, `export function make${i}() {\n  return ${i};\n}\n`])), p = project(t, files);
  p.h(['index', '--full']);
  const l = line(t, p), all = await Promise.all([
    ...Array.from({ length: 40 }, (_, i) => l.event('PreToolUse', { tool_name: 'Read', tool_use_id: `r${i}`, agent_id: i % 2 ? `a${i}` : '', agent_type: i % 2 ? 'worker' : '', tool_input: JSON.stringify({ file_path: path.join(p.dir, `src/thing${i}.js`) }) })),
    ...Array.from({ length: 40 }, (_, i) => l.ask(i % 2 ? `find make${i}` : 'lessons trust none', i % 4 ? `a${i}` : '')),
  ]);
  all.slice(0, 40).forEach((r, i) => assert.equal(path.basename(r.hookSpecificOutput?.updatedInput?.file_path || refusal(r)), `thing${i}.js`, `event ${i}`));
  all.slice(40).forEach((r, i) => assert.match(String(r), i % 2 ? new RegExp(`src/place${i}/thing${i}\\.js`) : i % 4 ? /Only tier 1 does that/ : /none/, `question ${i}`));
  assert.equal(p.errors(), '');
  const from = Date.now(); l.c.stdin.end(); await l.ended; assert.ok(Date.now() - from < 1000, 'it ends with the conversation');
});

test('a thread that falls is replaced, whoever waited is answered, and what it prints never gets between', async (t) => {
  const p = project(t); trapped(p);
  const l = line(t, p);
  assert.match(String(await l.ask('fall once')), /There is no command "fall"/, 'asked again in a new thread');
  const [bad, ...good] = await Promise.all([l.ask('fall always'), ...Array.from({ length: 10 }, () => l.ask('help'))]);
  assert.match(String(bad), /Ask once more/); for (const g of good) assert.match(String(g), /find <name>/, 'the others are not lost with it');
  assert.match(String(await l.ask('print')), /There is no command "print"/); assert.match(l.err(), /in between/);
  assert.match(p.errors(), /fell/);
});

test('a thread that hangs costs one event its patience and nobody else anything', async (t) => {
  const p = project(t, {}, { values: { ...VALUES, 'serve.patience': 1 } }); trapped(p);
  const l = line(t, p); await l.ask('help');
  const stuck = l.ask('hang'), from = Date.now();
  assert.deepEqual(await l.event('PreToolUse', { tool_name: 'Read', tool_input: '{}' }), {}); assert.ok(Date.now() - from < 2500);
  assert.match(String(await l.ask('help')), /find <name>/);
  assert.match(p.errors(), /took longer than 1 s/); assert.match(String(await stuck), /Ask once more/, 'also whoever waits alone gets an answer');
  l.c.stdin.end(); await l.ended;
});

test('a thread that is only slow to start keeps its questions, and one that hangs loses them also while another one takes over', async (t) => {
  const p = project(t, {}, { values: { ...VALUES, 'serve.patience': 1 } }), force = '.harness/run/systems/force.mjs', was = p.read(force);
  p.put(force, `const slow = Date.now() + 2500; while (Date.now() < slow);\n${was}`); trapped(p);
  const l = line(t, p); assert.match(String(await l.ask('help')), /find <name>/, 'a busy computer needs longer for that step'); assert.doesNotMatch(p.errors(), /the thread ended/);
  p.put(force, was); const stuck = l.ask('hang'); await new Promise((r) => { setTimeout(r, 300); });
  p.put('.harness/state/live/renewed', 'now'); assert.match(String(await l.ask('help')), /find <name>/); assert.match(String(await stuck), /Ask once more/);
});

test('a seven-line review and values call leaves hooks responsive during a large index update', { timeout: 60000 }, async (t) => {
  const files = Array.from({ length: 600 }, (_, i) => 'src/item' + i + '.js');
  const p = project(t, {
    ...Object.fromEntries(files.map((f) => [f, 'export function before() { return 1; }\n'])),
    '.harness/adapters/load.mjs': `import fs from 'node:fs';
export default { extract(p, ext, text) {
  if (!text.includes('afterChange')) return null;
  if (p === 'src/item0.js') fs.writeFileSync('.harness/state/index-started', '');
  const until = performance.now() + 4;
  while (performance.now() < until) {}
  return null;
} };
`,
  }, { own: { adapters: ['load'], guard: { paths: [{ match: 'guarded.txt', deny: 'Fixture path is guarded.' }] } }, values: { ...VALUES, 'serve.patience': 1 } });
  assert.equal(p.h(['index', '--full']).code, 0);
  for (const f of files) p.put(f, 'export function afterChange() { return 2; }\n');
  const at = '2026-01-01T00:00:00.000Z';
  p.lines(p.at('.harness/state/transcripts.jsonl'), [{ dir: path.dirname(p.transcript) }]);
  p.lines(p.transcript, Array.from({ length: 16000 }, (_, i) => step('step-' + i, { input_tokens: 31 }, [{ type: 'text', text: 'Synthetic record. '.repeat(128) }], at)));
  p.lines(p.at('.harness/ledger/human/messages.jsonl'), Array.from({ length: 12000 }, (_, i) => ({
    id: 'M-' + i, at, source: 'import', context: {}, text: i ? 'A previous synthetic message.' : 'Please check these changes.', signals: { words: i % 12 },
  })));
  const scans = '.harness/state/measure-runs', entry = 'export function measure({ since = 0, session } = {}) {';
  change(p, '.harness/lead/meter.mjs', entry, entry + "\n  fs.appendFileSync('" + scans + "', '.');");
  const burners = Array.from({ length: Math.min(4, availableParallelism()) }, () => new Worker('for (;;) {}', { eval: true }));
  p.ends.push(() => Promise.all(burners.map((w) => w.terminate())));
  const l = line(t, p);
  await l.ask('help');
  const q = ['review M-0', ...['compact.main', 'compact.worker', 'compact.manager', 'compact.artist', 'output.keep', 'read.outline'].map((name) => 'values ' + name)].join('\n');
  const started = performance.now();
  const batch = l.ask(q).then((answer) => ({ answer, ms: Math.round(performance.now() - started) }));
  const update = l.event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'fixture' }, tool_response: { bashEditDiff: { changedFiles: files } } });
  while (!p.exists('.harness/state/index-started') && performance.now() - started < 10000) await delay(10);
  assert.ok(p.exists('.harness/state/index-started'), 'the index update started');
  const from = performance.now();
  const [alive, guarded] = await Promise.all([
    l.event('Alive'),
    l.event('PreToolUse', { tool_name: 'Write', agent_id: 'other', agent_type: 'worker', tool_input: { file_path: p.at('guarded.txt') } }),
  ]);
  const hookMs = Math.round(performance.now() - from);
  const { answer, ms } = await batch;
  await update;
  const reads = p.exists(scans) ? p.read(scans).length : 0;
  const exits = (p.errors().match(/the thread ended/g) || []).length;
  t.diagnostic('batch ' + ms + ' ms, concurrent hooks ' + hookMs + ' ms, transcript scans ' + reads + ', watchdog exits ' + exits);
  assert.deepEqual(alive, {});
  assert.doesNotMatch(p.errors(), /Alive .*took longer|the thread ended/);
  assert.equal(refusal(guarded), 'Fixture path is guarded.');
  assert.equal(answer.bad, false);
  assert.equal(String(answer).split('\n').filter((s) => s.startsWith('## ')).length, 7);
  assert.match(String(answer), /Please check these changes/);
  assert.match(String(answer), /16000 steps/);
  assert.equal(reads, 1);
  let indexed;
  do {
    indexed = String(await l.ask('find afterChange'));
    if (/src\/item/.test(indexed)) break;
    await delay(100);
  } while (performance.now() - started < 15000);
  assert.match(indexed, /src\/item/);
});

test('repeated tool failures count distinct steps with the same call or error text', async (t) => {
  const p = project(t), l = line(t, p);
  let n = 0;
  const failed = async (...calls) => {
    n += 1;
    const content = calls.map(([tool_input], i) => ({ type: 'tool_use', id: 'toolu_' + n + '_' + i, name: 'Bash', input: tool_input }));
    p.lines(p.transcript, [step('step-' + n, {}, content)]);
    return Promise.all(calls.map(async ([tool_input, error], i) => context(await l.event('PostToolUseFailure', {
      tool_name: 'Bash', tool_use_id: content[i].id, tool_input, error,
    }))));
  };
  const notices = (notes) => notes.filter((note) => /The same error, \d+ times now/.test(note));
  const parallel = await failed(...Array.from({ length: 12 }, (_, i) => [{ command: 'check ' + i }, 'Error: request ' + i + '\nReason ' + i]));
  const distinct = [];
  for (let i = 0; i < 3; i += 1) distinct.push(...await failed([{ command: 'separate ' + i }, 'Error: request\nReason ' + i]));
  const byCall = [];
  for (const word of ['first', 'second', 'third']) byCall.push(...await failed([{ command: 'repeat-call', options: { stable: true } }, 'Error: ' + word]));

  const text = 'Error: fixture\r\nA repeated reason', byWords = [];
  for (const word of ['one', 'two', 'three']) {
    byWords.push(await failed([{ command: word }, text], [{ command: word + '-also' }, text]));
  }

  assert.deepEqual(notices(parallel), []);
  assert.deepEqual(notices(distinct), []);
  assert.deepEqual(notices(byCall.slice(0, 2)), []);
  assert.match(byCall[2], /The same error, 3 times now/);
  assert.deepEqual(notices(byWords.slice(0, 2).flat()), []);
  assert.equal(notices(byWords[2]).length, 1);
  assert.match(notices(byWords[2])[0], /The same error, 3 times now/);
});
test('what a thread held when it was cut off is free at once, and the end of the conversation waits for no other program', async (t) => {
  const p = project(t, {}, { values: { ...VALUES, 'serve.patience': 1 } }); trapped(p);
  const l = line(t, p), stuck = l.ask('hold'); assert.match(String(await stuck), /Ask once more/); const from = Date.now(), file = '.harness/ledger/human/messages.jsonl';
  await l.event('UserPromptSubmit', { prompt: 'make it red' }); while (!p.exists(file) && Date.now() - from < 20000) await new Promise((r) => { setTimeout(r, 20); });
  assert.match(p.read(file), /make it red/, 'a lock of nobody is given up only after half a minute');
  l.ask('child'); await new Promise((r) => { setTimeout(r, 500); }); const end = Date.now(); l.c.stdin.end(); await l.ended; assert.ok(Date.now() - end < 5000, `${Date.now() - end} ms`);
});

test('files that changed run at the next call, a version that cannot start never does', async (t) => {
  const p = project(t), l = line(t, p), renew = () => { const r = node(p.dir, ['--input-type=module', '-e', `(await import(${JSON.stringify(pathToFileURL(p.at('.harness/grow/live.mjs')).href)})).renewed(${JSON.stringify(p.at('.harness'))})`], { env: p.env }); assert.equal(r.status, 0, r.stderr); };
  const said = async () => String(await l.ask('help')).split('\n').at(-1);
  assert.match(await said(), /^Every answer keeps/); change(p, '.harness/run/commands.mjs', 'Every answer keeps', 'Any answer keeps'); assert.match(await said(), /^Any answer keeps/, 'the next call takes the change, before any renew');
  renew(); const many = await Promise.all(Array.from({ length: 20 }, said)); assert.ok(many.every((x) => x.startsWith('Any answer keeps')), many[0]);
  p.put('.harness/run/events.mjs', 'this is not code {'); renew(); assert.match(await said(), /^Any answer keeps/, 'the one before goes on'); assert.match(await said(), /^Any/);
  assert.equal(p.errors().trim().split('\n').length, 1, 'said once');
});

test('a new published version takes over between two calls and loses no answer', async (t) => {
  const p = project(t, {}, { git: true, own: { harness: 'Agnostic Harness', name: 'Agnostic Harness' } });
  const publish = (what) => { p.run('git', ['add', '-A', '--', '.harness', ':!.harness/state']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', what]); const r = node(p.dir, ['--input-type=module', '-e', `console.log((await import(${JSON.stringify(pathToFileURL(p.at('.harness/grow/live.mjs')).href)})).publish(process.cwd()))`], { env: p.env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const one = publish('one'), l = line(t, p), said = async () => String(await l.ask('help')).split('\n').at(-1), seen = [];
  await said(); assert.match(p.read('.harness/state/serve.json'), new RegExp(one));
  change(p, '.harness/run/commands.mjs', 'Every answer keeps', 'Any answer keeps'); let going = true;
  const asking = (async () => { while (going) seen.push(...await Promise.all([said(), said(), said()])); })();
  await new Promise((r) => { setTimeout(r, 50); }); const two = await new Promise((r) => { setTimeout(() => r(publish('two')), 0); }); await said(); going = false; await asking;
  assert.notEqual(two, one); assert.match(await said(), /^Any answer keeps/); assert.ok(seen.length > 3 && seen.every((x) => /^(?:Every|Any) answer keeps/.test(x)));
  // The published one is broken: the newest that still starts answers.
  fs.writeFileSync(p.at('.harness/state/live', two, 'run', 'brain.mjs'), 'this is not code {'); const again = line(t, p);
  assert.match(String(await again.ask('help')), /answer keeps/); assert.equal(p.errors().trim().split('\n').length, 1);
});
