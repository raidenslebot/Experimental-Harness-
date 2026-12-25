// Who answers a new tier 2 or tier 3 mind: when it changes, when it changes back, who decides it, and what it costs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { costs, inRegistry, key, peak, said, weigh } from '../lead/deepseek.mjs';
import { deepseek } from './elsewhere.mjs';
import { project, refusal, step } from './helper.mjs';

const MIN = 6e4, HOUR = 36e5, MARKS = { five_hour: 90, seven_day: 95 }, l = (used, resets) => ({ used, resets });
const answer = (used, resets, week = 30) => ({ tool_name: 'mcp__app__get_usage', tool_input: {}, tool_response: JSON.stringify({ plan: { windows: [{ label: '5-hour limit', percentUsed: used, resetsAt: new Date(resets).toISOString() }, { label: 'Weekly', percentUsed: week, resetsAt: new Date(resets + 864e5).toISOString() }] } }) });
const decide = (p, ...all) => { for (const x of all) assert.equal(p.ask('values set', `${x} | test`).code, 0); };
const stands = (p) => String(p.ask('deepseek')).split('\n')[0], start = (p, role = 'worker', use = `u${Math.random()}`) => refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: use, tool_input: { subagent_type: role, description: 'x', prompt: 'Do it.\nChanges: nothing' } }));

test('low stays low until the reset, however the readings waver around the mark', () => {
  const resets = 5 * HOUR; let low = {};
  const see = (used, at, r = resets) => { low = weigh(low, { five_hour: used === null ? null : l(used, r) }, MARKS, at); return !!low.five_hour; };
  assert.equal(see(89.9, 0), false); assert.equal(see(90, MIN), true);
  for (const used of [89, 60, 90, 88, null]) assert.equal(see(used, 2 * MIN), true, `${used} changes nothing`);
  assert.equal(see(88, resets - 1), true); assert.equal(see(null, resets), false, 'the reset ends it, even before anybody has read it again');
  assert.equal(see(95, resets + 1, 2 * resets), true, 'and the next window counts anew');
  assert.equal(see(3, resets + 2, 3 * resets), false, 'a later reset with little used is a new window');
  low = weigh({}, { five_hour: l(97, null) }, MARKS, 0); assert.ok(low.five_hour); low = weigh(low, { five_hour: l(70, null) }, MARKS, 1); assert.ok(low.five_hour); assert.deepEqual(weigh(low, { five_hour: l(4, null) }, MARKS, 2), {}, 'without a time, a share that fell to less than half was reset');
});
test('each limit counts for itself, a mark of zero never counts, and a higher mark is heard at once', () => {
  const both = weigh({}, { five_hour: l(91, HOUR), seven_day: l(96, 50 * HOUR) }, MARKS, 0); assert.deepEqual(Object.keys(both), ['five_hour', 'seven_day']);
  assert.deepEqual(Object.keys(weigh(both, {}, MARKS, HOUR)), ['seven_day'], 'the week goes on being low');
  assert.deepEqual(weigh(both, {}, { five_hour: 0, seven_day: 0 }, 1), {}); assert.deepEqual(weigh({}, { five_hour: l(100, HOUR) }, { five_hour: null, seven_day: 0 }, 1), {});
  assert.deepEqual(Object.keys(weigh(both, {}, { five_hour: 95, seven_day: 95 }, 1)), ['seven_day']);
  assert.deepEqual(weigh({}, { five_hour: { ...l(99, HOUR), over: true } }, MARKS, 1), {}, 'a reading of the window before says nothing');
});
test('the harness changes over by itself when the plan runs low, and back after the reset', async (t) => {
  const p = project(t), resets = Math.ceil((Date.now() + 2 * HOUR) / 1000) * 1000; await deepseek(t, p); decide(p, 'deepseek.five = 80', 'deepseek.week = 85');
  p.hook('PostToolUse', answer(79, resets)); assert.match(stands(p), /start on the plan: the plan has room: 79% of the 5-hour limit, low from 80% on; 30% of the weekly limit, low from 85% on/); assert.equal(start(p), '');
  p.hook('PostToolUse', answer(81, resets)); assert.match(stands(p), /start on DeepSeek: 81% of the 5-hour limit was used, and from 80% on that counts as low\. New ones start on the plan again after its reset, /);
  assert.match(start(p), /This is no error: ds\w{12} is at work on it now, on DeepSeek, because 81% of the 5-hour limit was used/); assert.match(start(p, 'manager'), /at work on it now, on DeepSeek/);
  p.hook('PostToolUse', answer(78, resets)); assert.match(stands(p), /start on DeepSeek/, 'no going back and forth');
  p.put('.harness/state/clock.json', JSON.stringify({ at: 'x', host: 'x', offMs: 2 * HOUR + MIN })); assert.match(stands(p), /start on the plan: the plan has room/); assert.equal(start(p), '');
  p.put('.harness/state/clock.json', JSON.stringify({ at: 'x', host: 'x', offMs: 0 })); p.hook('PostToolUse', answer(10, resets + 5 * HOUR, 86)); assert.match(stands(p), /start on DeepSeek: 86% of the weekly limit/); assert.equal(p.errors(), '');
});
test('undecided, it follows the goal of the plan, also where only tier 1 would go on; the judge stays on the plan', async (t) => {
  const p = project(t, {}, { values: { 'usage.target': 95, 'usage.fresh': 20, 'slots.manager': 7, 'slots.worker': 28, 'slots.own': 3, 'deepseek.patience': 0 } }), resets = Date.now() + 2 * HOUR; await deepseek(t, p);
  p.hook('PostToolUse', answer(94, resets)); assert.match(stands(p), /start on the plan/); p.hook('PostToolUse', answer(96, resets));
  assert.match(start(p), /at work on it now, on DeepSeek/); assert.match(start(p, 'judge'), /Nobody new starts until then/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: 'w1', agent_type: 'worker' })), /tier 1 carries on alone/, 'whoever is on the plan rests as before'); assert.equal(p.errors(), '');
});
test('without a key and without a decision everything stays as it was, and it says what could be', (t) => {
  const p = project(t, {}, { values: { 'usage.target': 95, 'usage.fresh': 20, 'slots.manager': 7, 'slots.worker': 28, 'slots.own': 3 } }); p.hook('PostToolUse', answer(96, Date.now() + 2 * HOUR));
  assert.match(start(p), /Nobody new starts until then.*With a key for DeepSeek on this computer new ones could start there meanwhile: h deepseek/s); assert.match(String(p.ask('deepseek')), /DeepSeek could take them, but no key is set on this computer \(DEEPSEEK_API_KEY\)/); assert.equal(p.errors(), '');
});
test('the human switches it with one word in the chat or in their terminal, and nobody else can', async (t) => {
  const p = project(t); await deepseek(t, p); const say = (prompt) => p.hook('UserPromptSubmit', { prompt });
  const on = say('deepseek on'); assert.equal(on.decision, 'block'); assert.match(on.reason, /From now on every new tier 2 and tier 3 mind starts on DeepSeek\. Whoever is at work stays where they are\. Back to deciding by itself: deepseek auto/);
  assert.match(stands(p), /start on DeepSeek: the human switched it on \(20\d\d-/); assert.match(start(p), /because the human switched it on/);
  assert.match(say('DeepSeek off.').reason, /starts on your plan/); assert.equal(start(p), ''); assert.match(say(' deepseek ').reason, /start on the plan: the human switched it off/); assert.match(say('deepseek auto').reason, /decides again by itself\. Now new minds start on your plan: the plan has room/);
  for (const text of ['deepseek on please look at this', 'is deepseek on', 'deepseek once', 'turn deepseek on']) { assert.equal(said(text), null); assert.notEqual(say(text)?.decision, 'block'); }
  for (const [who, role] of [['', ''], ['w1', 'worker']]) for (const to of ['on', 'off', 'auto', 'stop']) { const r = p.ask(`deepseek ${to}`, '', who, role); assert.equal(r.code, 1, `${who || 'tier 1'} ${to}`); assert.match(String(r), /belongs to the human|Only tier 1/); }
  assert.match(String(p.h(['deepseek', 'on'])), /starts on DeepSeek/); assert.match(stands(p), /the human switched it on/); assert.match(String(p.h(['deepseek', 'stop'])), /^ds\w{12}: held within a second/); assert.match(String(p.h(['deepseek', 'stop'])), /Nobody is at work on DeepSeek/); assert.equal(p.h(['deepseek', 'maybe']).code, 1); assert.equal(p.errors(), '');
});
test('the panel shows it and switches it', async (t) => {
  const p = project(t); await deepseek(t, p); assert.match(String(p.h(['switch', 'deepseek', 'on'])), /starts on DeepSeek/); assert.equal(p.h(['switch', 'deepseek', 'x']).code, 1);
  start(p); const d = JSON.parse(String(p.h(['panel']))); assert.equal(d.deepseek.on, true); assert.equal(d.deepseek.key, true); assert.match(d.deepseek.why, /the human switched it on/); assert.deepEqual(d.minds.map((m) => [m.role, m.seat, m.state]), [['worker', 'deepseek', 'working']]); assert.doesNotMatch(JSON.stringify(d), /only-for-the-tests/);
});
test('the key comes from the environment, on Windows as it stands there now, and never as anything else', () => {
  const reg = '\r\nHKEY_CURRENT_USER\\Environment\r\n    DEEPSEEK_API_KEY    REG_SZ    sk-new\r\n\r\n';
  assert.equal(inRegistry(reg), 'sk-new'); assert.equal(inRegistry(reg.replace('REG_SZ', 'REG_EXPAND_SZ')), 'sk-new'); assert.equal(inRegistry('ERROR: The system was unable to find the specified registry key or value.'), ''); assert.equal(inRegistry(''), '');
  assert.equal(key({ DEEPSEEK_API_KEY: ' sk-old\r\n' }, 'sk-new'), 'sk-new', 'the app was started before the key was changed'); assert.equal(key({ DEEPSEEK_API_KEY: ' sk-old\r\n' }, ''), 'sk-old'); assert.equal(key({}, ''), '');
});
test('nobody prints, reads or sets the key through a command', (t) => {
  const p = project(t), run = (command, tool_name = 'Bash') => refusal(p.hook('PreToolUse', { tool_name, tool_input: { command } }));
  for (const c of ['echo $DEEPSEEK_API_KEY', 'printenv DEEPSEEK_API_KEY', 'export DEEPSEEK_API_KEY=x', 'node -e "console.log(process.env.DEEPSEEK_API_KEY)"', 'echo "$ANTHROPIC_AUTH_TOKEN"', 'reg query HKCU\\Environment /v DEEPSEEK_API_KEY']) assert.match(run(c), /That key belongs to the human alone/, c);
  for (const c of ['$env:DEEPSEEK_API_KEY', '[Environment]::GetEnvironmentVariable("DEEPSEEK_API_KEY", "User")']) assert.match(run(c, 'PowerShell'), /belongs to the human alone/, c);
  for (const c of ['grep -rn DEEPSEEK_API_KEY src', 'rg DEEPSEEK_API_KEY', 'git log -S DEEPSEEK_API_KEY']) assert.equal(run(c), '', c);
  assert.match(run('grep x a; echo $DEEPSEEK_API_KEY'), /belongs to the human/);
});
test('what a step costs, with the hours in which everything costs twice as much', () => {
  const u = { input: 1e6, read: 1e6, output: 1e6 }, at = (s) => Date.parse(s);
  assert.equal(peak(at('2026-12-28T01:00:00Z')), true); assert.equal(peak(at('2026-12-28T03:59:59Z')), true); assert.equal(peak(at('2026-12-28T04:00:00Z')), false); assert.equal(peak(at('2026-12-28T06:00:00Z')), true); assert.equal(peak(at('2026-12-28T10:00:00Z')), false); assert.equal(peak(at('2026-12-27T02:00:00Z')), false, 'Sunday');
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`); near(costs('deepseek-flash', u, at('2026-12-28T12:00:00Z')), 0.753); near(costs('deepseek-flash[1m]', u, at('2026-12-28T02:00:00Z')), 1.506); near(costs('deepseek-v4-pro', u, at('2026-12-28T12:00:00Z')), 2.662); assert.equal(costs('somebody-else', u), null);
});
test('what DeepSeek answered counts for no limit of the plan, and its cost stands apart', (t) => {
  const p = project(t), now = Date.now(), resets = now + 2 * HOUR, at = (m) => new Date(now + m * MIN).toISOString();
  p.lines(p.at('.harness/state/usage.jsonl'), [{ at: now - 60 * MIN, source: 'x', limits: { five_hour: { used: 10, resets } } }, { at: now - 30 * MIN, source: 'x', limits: { five_hour: { used: 20, resets } } }]);
  p.lines(p.transcript, [step('a', { output_tokens: 100000 }, [], at(-50))]); p.lines(p.at('.harness/state/transcripts.jsonl'), [{ dir: path.dirname(p.transcript) }]); const before = String(p.h(['usage']));
  p.lines(path.join(path.dirname(p.transcript), '11111111-2222-4333-8444-555555555555.jsonl'), [step('d', { input_tokens: 1e6, output_tokens: 1e6 }, [], at(-10), 'deepseek-flash')]);
  assert.equal(String(p.h(['usage'])), before, 'not one token more'); assert.match(String(p.h(['stats'])), /apart from that \$(?:0\.75|1\.50) at DeepSeek/);
});
test('old costs are folded into days, and add up to the same', (t) => {
  const p = project(t), now = Date.now(), f = p.at('.harness/state/deepseek-costs.jsonl'), row = (i) => ({ t: now - (i % 10) * 864e5 - 1000, seat: `ds00000000000${i % 2}`, who: `x${i}`, by: 'deepseek-flash', input: 10, read: 20, output: 30, dollars: 0.001 });
  p.lines(f, Array.from({ length: 2100 }, (_, i) => row(i))); const cost = () => /Cost, apart from the plan.*/.exec(String(p.h(['deepseek'])))[0], before = cost(); assert.match(before, /\$2\.10 for 2,100 steps \(21k new, 42k known already, 63k written\) in all/);
  const b = p.h(['background']); assert.equal(`${b}${p.errors()}`, ''); assert.equal(cost(), before); assert.ok(p.read('.harness/state/deepseek-costs.jsonl').split('\n').length < 450); assert.equal(p.errors(), '');
});
