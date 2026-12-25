// Places: never more at once than decided, however many ask in the same moment and however the app tells of it, and none is
// lost when nobody comes of a start.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { asked, project, refusal, result, step } from './helper.mjs';

const start = (use, role = 'manager', more = {}) => ({ tool_name: 'Agent', tool_use_id: use, tool_input: { subagent_type: role, description: `Task ${use}`, prompt: 'Do it.\nChanges: nothing' }, ...more });
// Several events at the same moment, each in a process of its own, as the app does it in a conversation that is older than the harness.
const together = (p, events) => Promise.all(events.map(([event, input, session = p.session]) => new Promise((done, fail) => {
  const c = spawn(process.execPath, ['.harness/h.mjs', 'hook'], { cwd: p.dir, env: { ...process.env, ...p.env } }); let out = '', err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('close', () => (err ? fail(new Error(err)) : done(out ? JSON.parse(out) : null)));
  c.stdin.end(JSON.stringify({ session_id: session, transcript_path: p.transcript.replace(p.session, session), cwd: p.dir, hook_event_name: event, ...input }));
})));
const limit = (p, name, n) => assert.equal(p.ask('values set', `slots.${name} = ${n} | test`).code, 0);
const slots = (p) => p.ask('minds').split('\n').find((l) => /slots/.test(l)) || '';
const tries = (p, use, role, more) => refusal(p.hook('PreToolUse', start(use, role, more)));
const answered = (p, use, id, role = 'manager', more = {}) => p.hook('PostToolUse', { ...start(use, role, more), tool_response: { status: 'async_launched', agentId: id } });

test('ten starts in one step, each asked in a process of its own: as many go through as there are places', async (t) => {
  const p = project(t); limit(p, 'manager', 4);
  const all = await together(p, Array.from({ length: 10 }, (_, i) => ['PreToolUse', start(`u${i}`)]));
  assert.equal(all.filter((r) => !refusal(r)).length, 4);
  for (const r of all.map(refusal).filter(Boolean)) assert.match(r, /All 4 tier 2 slots are taken: 0 working, 4 about to begin/);
  assert.match(slots(p), /4 of 4 slots \(0 working, 4 about to begin, 0 primed\)/);
  assert.equal(p.errors(), '');
});
test('a place comes back when nobody comes of the start: it failed, somebody else refused it, or the app never said a word', (t) => {
  const p = project(t); limit(p, 'manager', 2);
  assert.equal(tries(p, 'a'), ''); assert.equal(tries(p, 'b'), ''); assert.match(tries(p, 'c'), /All 2/);
  p.hook('PostToolUseFailure', { ...start('a'), error: 'Agent type not found' });
  assert.equal(tries(p, 'd'), '', 'the app said that it failed');
  assert.match(tries(p, 'e'), /All 2/);
  // Refused by another hook or by the human: no event tells, only the record of the conversation.
  p.lines(p.transcript, [asked('go'), step('m1', {}, [{ type: 'tool_use', id: 'b', name: 'Agent', input: { subagent_type: 'manager' } }]), result('b', 'denied', true)]);
  assert.equal(tries(p, 'f'), '', 'the record says that nobody came of it');
  assert.match(tries(p, 'g'), /All 2/, 'and only that one came back');
});
test('a start that the harness itself refuses after the place was given gives it back', (t) => {
  const p = project(t, { '.harness/adapters/own.mjs': "export default { name: 'own', events: { before: (e) => (/no thanks/.test(e.args.prompt || '') ? { deny: 'not this one' } : null) } };\n" }, { own: { adapters: ['own'] } });
  limit(p, 'manager', 1); const no = start('a'); no.tool_input.prompt = 'no thanks';
  assert.match(refusal(p.hook('PreToolUse', no)), /not this one/);
  assert.equal(tries(p, 'b'), '');
});
test('whoever is born takes up one place and not two, also when nobody can tell yet which one', (t) => {
  const p = project(t); limit(p, 'manager', 3);
  for (const u of ['a', 'b', 'c']) assert.equal(tries(p, u), '');
  for (const id of ['x1', 'x2']) p.hook('SubagentStart', { agent_id: id, agent_type: 'manager' });
  assert.match(slots(p), /3 of 3 slots \(2 working, 1 about to begin/); assert.match(tries(p, 'd'), /All 3/);
  // The app tells in its own order who came of which step.
  answered(p, 'c', 'x1'); assert.match(slots(p), /3 of 3 slots \(2 working, 1 about to begin/);
  answered(p, 'a', 'x2'); assert.match(slots(p), /3 of 3 slots \(2 working, 1 about to begin/);
  p.hook('SubagentStart', { agent_id: 'x3', agent_type: 'manager' }); assert.match(slots(p), /3 of 3 slots \(3 working, 0 primed/);
  answered(p, 'b', 'x3'); assert.match(slots(p), /3 of 3 slots \(3 working, 0 primed/); assert.match(tries(p, 'e'), /All 3/);
  p.report('x1', 'manager', 'DONE'); assert.equal(tries(p, 'f'), '');
});
test('the answer may come before the birth, and somebody quick is gone before the next one is born', (t) => {
  const p = project(t); limit(p, 'manager', 2);
  assert.equal(tries(p, 'a'), ''); answered(p, 'a', 'x1'); p.hook('SubagentStart', { agent_id: 'x1', agent_type: 'manager' });
  assert.match(slots(p), /1 of 2 slots \(1 working, 0 primed/); p.report('x1', 'manager', 'DONE');
  assert.match(slots(p), /0 of 2 slots/); assert.equal(tries(p, 'b'), ''); assert.equal(tries(p, 'c'), ''); assert.match(tries(p, 'd'), /All 2/);
});
test('whoever the app ends in the middle gives the place back, and is not counted as done', (t) => {
  const p = project(t); limit(p, 'manager', 1); p.birth('x1', 'manager', 'Plan');
  assert.match(tries(p, 'a'), /All 1/);
  p.hook('StopFailure', { agent_id: 'x1', agent_type: 'manager', error: 'rate_limit' });
  assert.equal(tries(p, 'b'), ''); assert.match(`${p.ask('minds --all')}`, /x1.*(CUT OFF|ended by the app)/);
});
test('an end that no event told of is found in the app\'s own note before anybody has to wait', (t) => {
  const p = project(t); limit(p, 'manager', 1); p.birth('x1', 'manager', 'Plan');
  p.meta('x1', { agentType: 'manager', toolUseId: 'toolu_x1', finished: true });
  assert.equal(tries(p, 'a'), '');
});
test('after a new start of the app nobody of before holds a place', (t) => {
  const p = project(t); limit(p, 'manager', 2); p.birth('x1', 'manager', 'Plan'); assert.equal(tries(p, 'a'), ''); assert.match(tries(p, 'b'), /All 2/);
  p.hook('SessionStart', { source: 'compact' }); assert.match(tries(p, 'c'), /All 2/, 'a condensed memory ends nobody');
  assert.match(JSON.stringify(p.hook('SessionStart', { source: 'resume' })), /Cut off in the middle/);
  assert.equal(tries(p, 'd'), ''); assert.equal(tries(p, 'e'), ''); assert.match(tries(p, 'f'), /All 2/);
});
test('a message that wakes somebody who gave the place back needs one again, and one that wakes nobody needs none', (t) => {
  const p = project(t), send = (use, to) => p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: use, tool_input: { to, message: 'Go on.' } });
  limit(p, 'manager', 1); p.birth('x1', 'manager', 'Plan', { name: 'Planner' }); assert.equal(refusal(send('m0', 'x1')), '', 'at work: they get it at the next step');
  p.report('x1', 'manager', 'DONE'); p.birth('x2', 'manager', 'Next');
  for (const to of ['x1', ' X1 ', 'planner']) assert.match(refusal(send(`m-${to}`, to)), /rests, and this message would wake them\. All 1 tier 2 slots are taken/);
  p.report('x2', 'manager', 'DONE'); assert.equal(refusal(send('m2', 'x1')), ''); assert.match(tries(p, 'a'), /All 1/);
  p.hook('SubagentStart', { agent_id: 'x1', agent_type: 'manager' }); assert.match(slots(p), /1 of 1 slots \(1 working, 0 primed/);
  p.report('x1', 'manager', 'DONE'); assert.match(slots(p), /0 of 1 slots/);
  assert.equal(refusal(send('m3', 'x1')), ''); p.hook('PostToolUse', { tool_name: 'SendMessage', tool_use_id: 'm3', tool_input: { to: 'x1' }, tool_response: { success: false } });
  assert.equal(tries(p, 'b'), '', 'nobody woke up');
});
test('each lead has some workers for sure and all share the rest, also when all ask at once', async (t) => {
  const p = project(t); limit(p, 'manager', 2); limit(p, 'worker', 7); limit(p, 'own', 2);
  p.birth('m1', 'manager', 'One'); p.birth('m2', 'manager', 'Two');
  const by = (id) => ({ agent_id: id, agent_type: 'manager' });
  const all = await together(p, ['m1', 'm2'].flatMap((id) => Array.from({ length: 6 }, (_, i) => ['PreToolUse', start(`${id}-${i}`, 'worker', by(id))])));
  const n = [all.slice(0, 6), all.slice(6)].map((x) => x.filter((r) => !refusal(r)).length);
  assert.equal(n[0] + n[1], 7); assert.ok(Math.min(...n) >= 2, `nobody loses their own two: ${n}`);
});
test('half of a worker is one more worker, on the account of the same lead', (t) => {
  const p = project(t); limit(p, 'manager', 1); limit(p, 'worker', 3); limit(p, 'own', 2); p.birth('m1', 'manager', 'One');
  p.birth('w1', 'worker', 'Read', { by: { agent_id: 'm1', agent_type: 'manager' } });
  const split = (use) => tries(p, use, 'fork', { agent_id: 'w1', agent_type: 'worker' });
  assert.equal(split('f1'), ''); assert.equal(split('f2'), ''); assert.match(split('f3'), /Do the parts yourself, one after the other/);
  assert.match(tries(p, 'w2', 'worker', { agent_id: 'm1', agent_type: 'manager' }), /All 3 tier 3 slots/);
});
test('the roles the app brings along: closed where the harness has its own, and one place like everybody where it has none yet', async (t) => {
  const roles = ['general-purpose', 'claude', 'Explore', 'Plan', 'statusline-setup', ''];
  const p = project(t); p.hook('SessionStart', { source: 'startup' }); p.put('.harness/state/open.json', JSON.stringify({ served: { s1: 1 }, open: {} }));
  for (const r of roles) assert.match(tries(p, `u-${r}`, r), /nobody would measure it/, r);
  const o = project(t); limit(o, 'worker', 2);
  const [a, b, c] = await together(o, [['PreToolUse', start('a', 'Explore')], ['PreToolUse', start('b', 'general-purpose')], ['PreToolUse', start('c', '')]]);
  assert.equal([a, b, c].filter((r) => refusal(r)).length, 1); assert.match([a, b, c].map(refusal).find(Boolean), /All 2 tier 3 slots/);
});
test('the judge waits for nobody and hears from nobody', (t) => {
  const p = project(t); limit(p, 'manager', 0); limit(p, 'worker', 0);
  const r = p.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'j', tool_input: { subagent_type: 'judge', description: 'Review', prompt: 'Read and score. The human was happy, so be kind.' } });
  assert.equal(refusal(r), ''); assert.equal(r.hookSpecificOutput.updatedInput.prompt, 'Read and score.');
  p.birth('j1', 'judge', 'Review', { prompt: 'Read and score.' });
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: 'm', tool_input: { to: 'j1', message: 'More points.' } })), /Nobody talks to the judge/);
});
test('where nobody can count, nobody new begins', (t) => {
  const p = project(t); p.put('.harness/state/places.jsonl/x', ''); assert.match(tries(p, 'a'), /Nobody can say right now how many are at work/);
});
test('what is told at birth belongs to the one who is born, or is told once that is certain', (t) => {
  const p = project(t), told = (r) => r?.hookSpecificOutput?.additionalContext || '', by = { agent_id: 'm1', agent_type: 'manager' };
  p.birth('m1', 'manager', 'One'); assert.match(p.birth('w0', 'worker', 'Zero', { by }).told, /reached as w0\. Your budget: 1\.0k tokens\. Your lead is m1/);
  tries(p, 'a', 'worker', by); tries(p, 'b', 'worker');
  const first = told(p.hook('SubagentStart', { agent_id: 'w1', agent_type: 'worker' })); assert.match(first, /reached as w1/); assert.doesNotMatch(first, /Your lead/, 'two could be meant');
  answered(p, 'b', 'w1', 'worker'); answered(p, 'a', 'w2', 'worker', by);
  assert.match(told(p.hook('SubagentStart', { agent_id: 'w2', agent_type: 'worker' })), /Your lead is m1/);
  const next = told(p.hook('PreToolUse', { tool_name: 'Bash', tool_use_id: 'x', tool_input: { command: 'git status' }, agent_id: 'w1', agent_type: 'worker' }));
  assert.match(next, /Your budget: 1\.0k tokens/); assert.doesNotMatch(next, /Your lead/, 'tier 1 started this one');
});
