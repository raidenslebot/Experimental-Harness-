// The whole life of a mind that DeepSeek answers: it starts, works, asks, reports, rests, goes on, is held, fails and comes back,
// and for everybody else it is a mind like any other. The app and DeepSeek are played by tests/elsewhere.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { around, may, program } from '../run/seat.mjs';
import { beside, deepseek, until } from './elsewhere.mjs';
import { context, project, refusal } from './helper.mjs';

const ID = /ds[0-9a-f]{12}/, DONE = 'DONE. Looked at `a.js:1`.';
const decide = (p, ...all) => { for (const x of all) assert.equal(p.ask('values set', `${x} | test`).code, 0, x); };
const ready = async (t, tasks, { name = 'h-seat-', git = false, session = '' } = {}) => { const p = project(t, { 'a.js': 'export const a = 1;\n' }, { name, git }), d = await deepseek(t, p, tasks); if (session !== 'auto') p.hook('UserPromptSubmit', { prompt: 'deepseek on' }); return { p, d }; };
// The step of whoever starts or calls somebody, and what runs beside it.
let n = 0; const call = (tool_name, tool_input, by = {}) => { n += 1; return { hook_event_name: 'PreToolUse', tool_name, tool_use_id: `toolu_x${n}`, tool_input, permission_mode: 'default', ...by }; };
const begin = (p, prompt, { role = 'worker', about = 'look', by, more = {}, chat = p } = {}) => { const e = call('Agent', { subagent_type: role, description: about, prompt: `${prompt}\nChanges: nothing`, ...more }, by), said = refusal(chat.hook('PreToolUse', e)), id = ID.exec(said)?.[0] || ''; return { said, id, e, run: () => beside(p, 'seat', { ...e, session_id: chat.session, transcript_path: chat.transcript }) }; };
const write = (p, to, message, { by, chat = p } = {}) => { const e = call('SendMessage', { to, message, summary: 'x' }, by), said = refusal(chat.hook('PreToolUse', e)); return { said, run: () => beside(p, 'seat', { ...e, session_id: chat.session, transcript_path: chat.transcript }) }; };
const hear = async (p, chat = p) => (await beside(p, 'letters', { hook_event_name: 'Stop', session_id: chat.session, transcript_path: chat.transcript }).over), seat = (p, id) => JSON.parse(p.read(`.harness/state/seats/${id}.json`)), who = (p) => String(p.ask('deepseek')), slots = (p) => String(p.ask('minds'));
// The human writes, and tier 1 reviews it as it has to. What they hear with it comes back.
const SAID = 'cover: all context\ncore: They look in.\nintent: They want to see how it goes.\nbias: Too kind, or too strict.\nneutral: all | a calm word; whatever they stopped, they stopped to look\nscore: 1 | no word about how they feel\nshare: 95 | their order\nexpect: 3 | they will look again\nnext: work: go on';
const says = (p, prompt = 'Hello there.', chat = p) => { const told = context(chat.hook('UserPromptSubmit', { prompt })), id = /review (M-\w{4})/.exec(told)?.[1]; if (id) { const r = chat.ask(`focus work\nreview ${id}`, SAID); assert.equal(r.code, 0, String(r)); } return told; };
const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));

test('from the start to the report, and on with everything it knew, in a folder whose name holds spaces', async (t) => {
  const { p, d } = await ready(t, { 'FIRST-TASK': [DONE, 'DONE. Second look at `a.js:2`.'] }, { name: 'h seat with spaces ' }), messages = p.exists('.harness/ledger/messages.jsonl') ? p.read('.harness/ledger/messages.jsonl') : '';
  const s = begin(p, 'FIRST-TASK'); assert.match(s.said, /^This is no error: ds\w{12} is at work on it now, on DeepSeek, because the human switched it on.*Their report wakes you; a message to "ds\w{12}" reaches them like anybody else\. Don't start this again\.$/);
  assert.match(slots(p), /Tier 3: 1 of 28/); assert.match(slots(p), new RegExp(`worker ${s.id} on DeepSeek "look"`)); const waits = hear(p), run = s.run();
  const got = await waits; assert.equal(got.code, 2, 'that wakes tier 1'); assert.match(got.out, new RegExp(`^The report of ${s.id}, worker on DeepSeek, "look" \\(\\$0\\.\\d{4} so far\\):\\n${DONE.replaceAll('.', '\\.')}$`)); assert.deepEqual(await run.over, { code: 0, out: '' });
  const start = JSON.parse(fs.readFileSync(path.join(p.app, 'starts.jsonl'), 'utf8').trim()), has = (k) => start.args[start.args.indexOf(k) + 1];
  assert.deepEqual([has('--agent'), has('--model'), has('--effort'), has('--permission-mode')], ['worker', 'deepseek-flash[1m]', 'xhigh', 'default']); assert.equal(start.cwd, p.dir); assert.ok(!start.env.some((k) => /^DEEPSEEK|^HARNESS_DEEPSEEK/.test(k)));
  const [first] = d.heard('FIRST-TASK'); assert.match(first.first, new RegExp(`You are reached as ${s.id}`)); assert.match(first.first, /Nobody can ask the human from where you are/); assert.doesNotMatch(first.first, /You are tier 1/); assert.equal(first.auth, d.key); assert.ok(!first.keys.includes('metadata'));
  assert.match(slots(p), /Tier 3: 0 of 28/); assert.equal(seat(p, s.id).state, 'rests'); assert.equal(refusal(p.hook('PreToolUse', call('Bash', { command: 'ls' }))), '');
  const again = write(p, s.id, 'Look once more.'); assert.match(again.said, new RegExp(`^This is no error: ${s.id} goes on now, on DeepSeek, with everything they know\\. Their report wakes you\\.$`)); again.run(); assert.match((await hear(p)).out, /Second look/);
  const last = d.heard('FIRST-TASK').at(-1); assert.equal(last.n, 3); assert.match(last.last, /Look once more/); assert.equal(d.heard().filter((r) => r.url === '/user/balance').length, 1, 'ten who start at once ask once');
  assert.match(who(p), /Cost, apart from the plan: \$0\.\d+ for 2 steps \(2\.0k new, 4\.0k known already, 200 written\)/); assert.match(who(p), new RegExp(`worker ${s.id} "look": rests with all they know`)); assert.equal(await hear(p).then((r) => r.code), 0, 'nothing is told twice');
  assert.equal(p.exists('.harness/ledger/messages.jsonl') ? p.read('.harness/ledger/messages.jsonl') : '', messages, 'nothing that tier 1 writes counts as the human\'s word'); assert.equal(p.errors(), '');
  for (const f of [...files(p.at('.harness')), ...files(p.app)]) if (!/deepseek-\w+\.jsonl$/.test(f)) assert.ok(!fs.readFileSync(f).includes(d.key), `the key is in ${f}`);
});
test('they hold a place like everybody, and what is refused starts nobody', async (t) => {
  const { p, d } = await ready(t, { 'SLOW-TASK': [{ hold: true }] }); decide(p, 'slots.worker = 1'); const a = begin(p, 'SLOW-TASK'), run = a.run(); await until(() => d.heard('SLOW-TASK').length); const b = begin(p, 'SLOW-TASK two');
  assert.match(b.said, /All 1 tier 3 slots? (?:is|are) taken: 1 working/); assert.equal(b.id, ''); assert.equal(seat(p, a.id).state, 'works'); p.hook('Interrupt', { source: 'user' }); await run.over; assert.match(slots(p), /Tier 3: 0 of 1/);
  says(p); const c = begin(p, 'SLOW-TASK three'); assert.match(c.said, /is at work on it now/); assert.match(begin(p, 'x', { more: { prompt: 'No word on files.' } }).said, /./); assert.equal(p.errors(), '');
});
test('the human\'s stop ends their step at once, nothing is spent after it, and the next message tells who was held', async (t) => {
  const { p, d } = await ready(t, { 'HELD-TASK': [{ hold: true }, DONE] }), s = begin(p, 'HELD-TASK'), run = s.run(), waits = hear(p); await until(() => d.heard('HELD-TASK').length);
  const at = Date.now(); p.hook('Interrupt', { source: 'user' }); await run.over; assert.ok(Date.now() - at < 5000); assert.deepEqual([seat(p, s.id).state, seat(p, s.id).why], ['held', 'held by the human\'s stop']); assert.equal((await waits).code, 0, 'and tier 1 is not woken by it');
  const spent = d.heard().length; assert.match(says(p), new RegExp(`On DeepSeek, not at work any more and with everything they know: ${s.id} "look", held by the human's stop\\. A message goes on where they were, if the human wants the work to go on; if they don't say, ask in one line\\.`));
  assert.doesNotMatch(says(p), /not at work any more/); assert.equal(d.heard().length, spent); write(p, s.id, 'Go on.').run(); assert.match((await hear(p)).out, /DONE/); assert.equal(d.heard('HELD-TASK').length, 2);
  const x = begin(p, 'HELD-TASK again'); assert.match(p.hook('UserPromptSubmit', { prompt: 'deepseek stop' }).reason, new RegExp(`^${x.id}: held within a second`)); const late = x.run(); assert.equal((await Promise.race([late.over, new Promise((r) => { setTimeout(() => r({ code: 'still there' }), 4000); })])).code, 0, 'nobody takes up somebody who was held before they began'); assert.equal(d.heard('HELD-TASK').length, 2); assert.equal(p.errors(), '');
});
test('a stop pressed while tier 1 only waited holds them too, as soon as the app shows whom it ended', async (t) => {
  const { p, d } = await ready(t, { 'HELD-TASK': [{ hold: true }] }); p.hook('UserPromptSubmit', { prompt: 'deepseek off' }); p.birth('w1', 'worker', 'on the plan'); p.hook('UserPromptSubmit', { prompt: 'deepseek on' });
  const s = begin(p, 'HELD-TASK'), run = s.run(); await until(() => d.heard('HELD-TASK').length); p.meta('w1', { agentType: 'worker', toolUseId: 'toolu_w1', description: 'on the plan', stoppedByUser: true }); await run.over; assert.equal(seat(p, s.id).why, 'held by the human\'s stop');
  assert.match(says(p), /worker w1 \("on the plan"\): start a worker for what is left/); assert.equal(p.errors(), '');
});
test('without a key, with a refused one or an empty balance the brief is kept, nobody starts on the plan, and a message goes on later', async (t) => {
  const none = project(t); none.hook('UserPromptSubmit', { prompt: 'deepseek on' }); const no = begin(none, 'x'); assert.match(no.said, /^Nobody started: no key for DeepSeek is set on this computer\. The human sets it as their user variable DEEPSEEK_API_KEY; it never goes into this chat\. The brief is kept as ds\w{12}/); assert.match(no.said, /only the human decides that, by writing "deepseek off"/); assert.match(slots(none), /Tier 3: 0 of 28/); assert.match(none.hook('UserPromptSubmit', { prompt: 'deepseek on' }).reason, /But no key is set on this computer/);
  const { p, d } = await ready(t, { 'KEPT-TASK': [DONE] });
  for (const [balance, why] of [[{ status: 401 }, /DeepSeek refuses the key\. The human makes a new one/], [{ status: 402 }, /the balance at DeepSeek is used up\. The human tops it up/], [{ status: 200, body: { is_available: false, balance_infos: [{ currency: 'USD', total_balance: '0.00' }] } }, /the balance at DeepSeek is used up \(0\.00 USD left\)/]]) {
    d.tell({ balance }); const s = begin(p, 'KEPT-TASK'); assert.match(s.said, why); assert.match(slots(p), /Tier 3: 0 of 28/); assert.equal(seat(p, s.id).state, 'waits'); assert.match(who(p), new RegExp(`worker ${s.id} "look": waits`)); assert.match(who(p), /The key is set\. But /);
    assert.match(write(p, s.id, 'Go on.').said, /can't go on right now: .*Nothing they know is lost/); d.tell({ balance: { status: 200, body: { is_available: true } } }); d.tell({ anew: 'KEPT-TASK' });
    const go = write(p, s.id, 'Go on.'); assert.match(go.said, /goes on now/); assert.match(slots(p), /Tier 3: 1 of 28/); go.run(); const got = await hear(p); assert.match(got.out, /DONE/, `${got.code} ${p.read(`.harness/state/seats/${s.id}.json`)} ${p.errors()}`); assert.match(d.heard('KEPT-TASK').at(-1).first, /KEPT-TASK/); p.put('.harness/state/deepseek-looked.json', '{}');
  }
  assert.equal(p.errors(), '');
});
test('a balance that ends in the middle of the work costs none of it', async (t) => {
  const { p, d } = await ready(t, { 'POOR-TASK': [{ status: 402, message: 'Insufficient Balance' }, DONE] }), s = begin(p, 'POOR-TASK'); s.run(); const got = await hear(p);
  assert.match(got.out, new RegExp(`^${s.id}, worker on DeepSeek, could not go on: the balance at DeepSeek is used up\\. Nothing is lost: .* the plan was not used instead\\. Once that is mended, a message to them goes on where they were\\.$`)); assert.match(slots(p), /Tier 3: 0 of 28/); assert.equal(d.heard('POOR-TASK').length, 1, 'it is not tried again and again');
  write(p, s.id, 'Go on.').run(); assert.match((await hear(p)).out, /DONE/); assert.match(d.heard('POOR-TASK').at(-1).first, /POOR-TASK/); assert.equal(p.errors(), '');
});
test('an overload is waited out with patience, and where it lasts the work rests', async (t) => {
  const busy = { status: 503, message: 'Service is too busy' }, { p, d } = await ready(t, { 'BUSY-TASK': [busy, busy, DONE], 'EVER-TASK': [busy] }); decide(p, 'deepseek.patience = 0.02');
  begin(p, 'BUSY-TASK').run(); assert.match((await hear(p)).out, /DONE/); assert.equal(d.heard('BUSY-TASK').length, 3); assert.match(d.heard('BUSY-TASK').at(-1).last, /Go on exactly where you were/);
  const s = begin(p, 'EVER-TASK'); s.run(); assert.match((await hear(p)).out, /could not go on: DeepSeek answered 503: Service is too busy/); assert.equal(seat(p, s.id).state, 'waits'); assert.ok(d.heard('EVER-TASK').length > 2); assert.equal(p.errors(), '');
});
test('a limit in dollars holds, for new ones and in the middle of the work', async (t) => {
  const { p, d } = await ready(t, { 'COST-TASK': [{ tool: 'Bash', input: { command: 'node .harness/h.mjs find a' } }] }); decide(p, 'deepseek.dollars = 0.0001', 'budget.worker = 0'); const s = begin(p, 'COST-TASK'); s.run();
  assert.match((await hear(p)).out, /could not go on: DeepSeek has cost \$0\.0001 in the last 24 hours, the most it may \(deepseek\.dollars\)/); assert.ok(d.heard('COST-TASK').length < 9); assert.match(begin(p, 'x').said, /Nobody started: DeepSeek has cost \$0\.\d+ in the last 24 hours, and \$0\.0001 is the most/); assert.equal(p.errors(), '');
});
test('a process that dies in the middle of the work frees the place, and they go on with what they knew', async (t) => {
  const { p, d } = await ready(t, { 'DEAD-TASK': [{ hold: true }, DONE] }), s = begin(p, 'DEAD-TASK'), run = s.run(); await until(() => d.heard('DEAD-TASK').length); run.kill(); await run.over;
  assert.match(says(p), new RegExp(`${s.id} "look", their process ended in the middle of the work\\. A message goes on where they were\\.`)); assert.match(slots(p), /Tier 3: 0 of 28/);
  write(p, s.id, 'Go on.').run(); assert.match((await hear(p)).out, /DONE/); assert.equal(d.heard('DEAD-TASK').at(-1).n, 2); assert.equal(p.errors(), '');
});
test('when the app is gone, whoever ran beside it is gone too', async (t) => {
  const { p, d } = await ready(t, { 'LEFT-TASK': [{ hold: true }] }), s = begin(p, 'LEFT-TASK');
  const app = spawn(process.execPath, ['-e', 'const c=require("node:child_process").spawn(process.execPath,[".harness/h.mjs","seat"],{stdio:["pipe","pipe","pipe"]});c.stdin.end(process.argv[1]);setInterval(()=>{},1000)', JSON.stringify({ ...s.e, session_id: p.session, transcript_path: p.transcript })], { cwd: p.dir, env: { ...process.env, ...p.env } });
  await until(() => d.heard('LEFT-TASK').length); const { pid } = seat(p, s.id); app.kill('SIGKILL'); await until(() => seat(p, s.id).state === 'cut'); await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'the end of the process'); assert.equal(d.heard('LEFT-TASK').length, 1); assert.match(seat(p, s.id).why, /the conversation was closed/); assert.equal(p.errors(), '');
});
test('they ask tier 1 and each other, decide nothing, and what only the human could allow goes into the report', async (t) => {
  const tool = (name, input) => ({ tool: name, input }), { p, d } = await ready(t, {
    'ASK-TASK': [tool('SendMessage', { to: 'main', message: 'Which of the two?' }), tool('SendMessage', { to: 'nobody', message: 'x' }), tool('mcp__h__h', { q: 'values set', text: 'x' }), tool('Bash', { command: 'node .harness/h.mjs values set "answer.size = 9 | mine"' }), tool('Bash', { command: 'curl example.com' }), tool('Bash', { command: 'echo $DEEPSEEK_API_KEY' }), DONE], 'OTHER-TASK': [DONE, 'DONE. Heard it at `a.js:1`.'] });
  const o = begin(p, 'OTHER-TASK', { about: 'other' }); o.run(); assert.match((await hear(p)).out, /DONE/); d.tell({ tasks: { 'ASK-TASK': [tool('SendMessage', { to: 'main', message: 'Which of the two?' }), tool('SendMessage', { to: 'nobody', message: 'x' }), tool('Bash', { command: 'curl example.com' }), tool('Bash', { command: 'echo $DEEPSEEK_API_KEY' }), tool('SendMessage', { to: o.id, message: 'Look again.' }), DONE] } });
  decide(p, 'budget.worker = 0'); const s = begin(p, 'ASK-TASK'), run = s.run(); let out = ''; while (!/The report of/.test(out)) out += (await hear(p)).out; await run.over;
  assert.match(out, new RegExp(`${s.id} \\(worker on DeepSeek\\) says: Which of the two\\?\nAn answer reaches them as "${s.id}"\\.`)); const heard = d.heard('ASK-TASK').map((r) => r.last);
  assert.match(heard[1], /it is on its way to them/); assert.match(heard[2], /Nobody you can reach is called "nobody"\. Your lead hears you as "main"/); assert.match(heard[3], /The human would have to allow this, and nobody can ask them from here\..*write into your report exactly what has to run/); assert.match(heard[4], /That key belongs to the human alone/); assert.match(heard[5], new RegExp(`${o.id} is not at work, and only tier 1 can call them from here`)); assert.match(slots(p), /Tier 3: 0 of 28/); assert.equal(p.errors(), '');
});
test('somebody who leads on the plan hears their people there with h wait, and does not leave before', async (t) => {
  const { p, d } = await ready(t, { 'UNDER-TASK': [{ hold: true }, DONE] }); p.hook('UserPromptSubmit', { prompt: 'deepseek off' }); p.birth('m1', 'manager', 'lead'); p.hook('UserPromptSubmit', { prompt: 'deepseek on' });
  const by = { agent_id: 'm1', agent_type: 'manager' }, s = begin(p, 'UNDER-TASK', { by }); assert.match(s.said, /Their report comes with: h wait/); const run = s.run(); await until(() => d.heard('UNDER-TASK').length);
  const early = p.report('m1', 'manager', 'DONE. All good at `a.js:1`.'); assert.equal(early.decision, 'block'); assert.match(early.reason, new RegExp(`${s.id} still works? for you on DeepSeek\\. .*h wait`)); run.kill(); await run.over; write(p, s.id, 'Go on.', { by }).run(); await until(() => d.heard('UNDER-TASK').length > 1);
  assert.match(String(p.ask('wait', '', 'm1', 'manager')), new RegExp(`^The report of ${s.id}, worker on DeepSeek`)); assert.equal(String(p.ask('wait', '', 'm1', 'manager')), 'Nobody works for you on DeepSeek.'); assert.match(String(p.ask('wait')), /Their reports wake you by themselves/); assert.equal(await hear(p).then((r) => r.code), 0, 'tier 1 is not told what is not theirs'); assert.equal(p.errors(), '');
});
test('somebody with a name keeps it, is found in the bank, and goes on in the next conversation', async (t) => {
  const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known', { p, d } = await ready(t, { 'NAMED-TASK': [DONE, 'DONE. Still me at `a.js:1`.'] }); assert.equal(p.ask('summon Athena --tier manager --field plans', WHO).code, 0);
  const s = begin(p, 'NAMED-TASK', { role: 'manager', about: 'Athena: plan' }); assert.match(s.said, new RegExp(`Athena \\(${s.id}\\) is at work on it now, on DeepSeek.*a message to "Athena" reaches them`)); s.run(); assert.match((await hear(p)).out, new RegExp(`The report of Athena \\(${s.id}\\), manager on DeepSeek`)); assert.match(d.heard('NAMED-TASK')[0].first, /the one who weighs/);
  const m = JSON.parse(String(p.h(['panel']))).minds.find((x) => x.name === 'Athena'); assert.deepEqual([m.role, m.seat, m.state], ['manager', 'deepseek', 'primed']); assert.ok(m.warmMinutes > 60, 'DeepSeek keeps what it read for hours');
  p.hook('UserPromptSubmit', { prompt: 'deepseek off' }); const next = p.chat('s2'); next.hook('SessionStart', { source: 'startup' }); if (/banked|bank/.test(String(next.ask('bank')))) next.ask('arm Athena'); const go = write(p, 'Athena', 'Once more.', { chat: next }); assert.match(go.said, /Athena \(ds\w{12}\) goes on now, on DeepSeek, with everything they know/, 'also while new ones start on the plan'); go.run(); assert.match((await hear(p, next)).out, /Still me/); assert.equal(d.heard('NAMED-TASK').at(-1).n, 3); assert.equal(p.errors(), '');
});
test('a copy of the project is theirs alone, and it goes when nothing in it changed', async (t) => {
  const { p, d } = await ready(t, { 'COPY-TASK': [DONE] }, { git: true }), s = begin(p, 'COPY-TASK', { more: { isolation: 'worktree' } }); s.run(); const got = await hear(p), copy = p.at('.claude', 'worktrees', s.id);
  assert.match(d.heard('COPY-TASK')[0].first, new RegExp(`You work in a copy of the project: .*${s.id}\\. Read and change files there and nowhere else`)); assert.match(got.out, /DONE/); assert.doesNotMatch(got.out, /Their copy/); assert.equal(fs.existsSync(copy), false); assert.doesNotMatch(p.run('git', ['branch', '-a']), /worktree-/); assert.equal(p.errors(), '');
});
test('what goes through there without the human, and what does not', () => {
  const s = (mode, copy = '') => ({ mode, copy }), no = (...a) => /The human would have to allow this/.test(may(...a)), sh = (command) => ({ command });
  for (const m of ['default', 'acceptEdits', 'auto', 'plan']) { assert.ok(no('Bash', sh('curl x'), s(m)), m); assert.ok(no('WebFetch', { url: 'x' }, s(m))); assert.ok(!no('mcp__h__h', { q: 'find a' }, s(m))); assert.ok(!no('Bash', sh('node .harness/h.mjs find a'), s(m))); }
  for (const c of ['npm test', 'cd src && npm run build']) { assert.ok(!no('Bash', sh(c), s('auto')), c); assert.ok(no('Bash', sh(c), s('default')), c); }
  for (const c of ['npm test > /etc/x', 'npm test && curl x', 'npm test; rm -r y', 'npm test $(curl x)', 'npm test `x`', 'curl x | npm test', 'node .harness/h.mjs find a; curl x', 'curl x && node .harness/h.mjs find a']) assert.ok(no('Bash', sh(c), s('auto')), c);
  const copy = path.resolve('/p/.claude/worktrees/ds1'); assert.ok(!no('Edit', { file_path: path.join(copy, 'a.js') }, s('acceptEdits', copy))); assert.ok(no('Edit', { file_path: path.join(copy, '..', 'a.js') }, s('acceptEdits', copy))); assert.ok(no('Write', { file_path: path.join(copy, 'a.js') }, s('default', copy))); assert.ok(no('Edit', {}, s('auto', copy)));
});
test('their process hears nothing of the conversation\'s own settings, and starts on Windows as well', () => {
  const env = around({ PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_GIT_BASH_PATH: 'g', ANTHROPIC_API_KEY: 'k', Anthropic_Base_Url: 'u', DEEPSEEK_API_KEY: 'd', deepseek_api_key: 'd', HARNESS_CALLER: 'x', HARNESS_QUIET: '1', NO_PROXY: 'a.b' }, { HARNESS_SEAT: 'ds1' });
  assert.deepEqual(env, { PATH: '/bin', HOME: '/h', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_GIT_BASH_PATH: 'g', HARNESS_QUIET: '1', NO_PROXY: 'a.b,127.0.0.1', no_proxy: '127.0.0.1', HARNESS_SEAT: 'ds1' });
  const args = ['-p', '--model', 'deepseek-flash[1m]', '--settings', 'C:\\My Games\\p\\settings.json'];
  assert.deepEqual(program(args, 'C:\\Program Files\\Claude\\claude.exe', true), { file: 'C:\\Program Files\\Claude\\claude.exe', args, shell: false }); assert.deepEqual(program(args, '/usr/bin/claude', false), { file: '/usr/bin/claude', args, shell: false }); assert.deepEqual(program(args, 'C:\\x\\cli.js', true), { file: process.execPath, args: ['C:\\x\\cli.js', ...args], shell: false });
  assert.deepEqual(program(args, 'C:\\Program Files\\nodejs\\claude.cmd', true), { file: '"C:\\Program Files\\nodejs\\claude.cmd"', args: ['-p', '--model', '"deepseek-flash[1m]"', '--settings', '"C:\\My Games\\p\\settings.json"'], shell: true });
});
test('the app is told to start both beside the conversation, and what is left over goes', async (t) => {
  const { p } = await ready(t, {}); p.h(['repair']); const { hooks } = JSON.parse(p.read('.claude/settings.json')), of = (l, what) => l.filter((g) => g.hooks[0].args?.at(-1) === what);
  assert.deepEqual(of(hooks.PreToolUse, 'seat').map((g) => [g.matcher, g.hooks[0].async, g.hooks[0].asyncRewake, g.hooks[0].timeout]), [['^(?:Agent|SendMessage)$', true, undefined, 604800]]); assert.deepEqual(of(hooks.Stop, 'letters').map((g) => [g.hooks[0].async, g.hooks[0].asyncRewake]), [[true, true]]);
  const old = begin(p, 'x'), young = begin(p, 'y'); p.hook('UserPromptSubmit', { prompt: 'deepseek stop' }); const f = `.harness/state/seats/${old.id}.json`, s = seat(p, old.id); p.put(f, JSON.stringify({ ...s, begun: true, at: Date.now() - 3 * 864e5 })); assert.equal(String(p.h(['background'])), ''); assert.equal(p.exists(f), false); assert.equal(p.exists(`.harness/state/seats/${young.id}.json`), true); assert.equal(p.errors(), '');
});
