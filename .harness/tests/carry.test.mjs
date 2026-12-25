// What a conversation still knows once its memory was condensed: every word of the human, and where everything else is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asked, context, project, refusal, result, step, VALUES } from './helper.mjs';
import { check, condense, STYLES, talk } from './talk.mjs';

const rows = (p, f) => p.read(`.harness/ledger/human/${f}.jsonl`).trim().split('\n').map((l) => JSON.parse(l));
test('no order is lost when the memory is condensed, however and wherever it was said', (t) => {
  const p = project(t), planted = talk(p, { seed: 7, orders: 3 * Object.keys(STYLES).length }), left = check(p, planted, condense(p).text);
  assert.deepEqual(left.filter((o) => !o.found).map((o) => `${o.style} ${o.place}: ${o.text}`), [], 'each one is found by asking about its thing');
  assert.deepEqual(left.filter((o) => !o.there && o.style !== 'middle').map((o) => `${o.style} ${o.place}: ${o.text}`), [], 'and as long as there is room, each one stands there word for word');
  assert.equal(p.errors(), '');
  // A conversation that starts from nothing gets the same, and so does one that is condensed for the third time.
  const other = p.chat('s2'), fresh = [context(other.hook('SessionStart', { source: 'startup' }))]; for (let i = 0; i < 9; i += 1) fresh.push(context(other.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('.harness/h.mjs') } })));
  condense(p); const third = condense(p).text;
  for (const o of planted.filter((x) => x.style !== 'middle')) for (const text of [fresh.join('\n'), third]) assert.ok(text.replace(/\s+/g, ' ').includes(o.text), o.text);
});
test('with less room the newest and what is to hold on come first, and the rest is counted', (t) => {
  const p = project(t, {}, { values: { ...VALUES, 'carry.size': 300 } }), say = (x) => p.hook('UserPromptSubmit', { prompt: x });
  say('Never paint the cellar.'); for (let i = 0; i < 60; i += 1) say(`Look at board number ${i} and at the nails in it.`); say('Go on with the roof.');
  const told = context(p.hook('SessionStart', { source: 'compact' }));
  assert.match(told, /last message:\n\S+ \([^)]+\): Go on with the roof\./); assert.match(told, /Never paint the cellar\./); assert.match(told, /board number 59/); assert.doesNotMatch(told, /board number 3 /); assert.match(told, /\d+ older statements of theirs are not shown here/);
  assert.match(`${p.ask('said "board 3"')}`, /^\S+ \([^)]+\): Look at board number 3 /);
});
test('rules, requests and answers come back in the words they were said in', (t) => {
  const p = project(t);
  p.put('.harness/ledger/human/asks.jsonl', [{ t: 'rule', at: '2026-01-01T00:00:00Z', id: 'A-aaaa', m: 'M-aaaa', text: 'the cellar is left alone', quote: 'dont you dare go near the cellar', name: 'cellar', when: 'work below the house' }, { t: 'ask', at: '2026-01-01T00:00:00Z', id: 'A-bbbb', m: 'M-aaaa', text: 'blue door', quote: 'make that door blue' }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  p.hook('UserPromptSubmit', { prompt: 'start' }); for (let i = 0; i < 3; i += 1) p.hook('Stop', { last_assistant_message: 'The boards are here. Shall the stairs be made of oak or of pine?' }); p.hook('UserPromptSubmit', { prompt: 'oak' });
  const told = context(p.hook('SessionStart', { source: 'compact' }));
  assert.match(told, /A-aaaa "dont you dare go near the cellar" \(the cellar is left alone; work below the house\)/); assert.match(told, /A-bbbb "make that door blue" \(blue door\)/); assert.match(told, /: oak \(you had asked: Shall the stairs be made of oak or of pine\?\)/);
});
test('what the human chose or wrote inside a step is on record, and an answer holds nobody up', (t) => {
  const p = project(t), user = (content, extra) => ({ type: 'user', uuid: `u${content.length}`, timestamp: new Date().toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content, is_error: !extra }] }, ...extra });
  p.hook('SessionStart', { source: 'startup' });
  p.lines(p.transcript, [step('a', { output_tokens: 1 }), user('User has answered your questions: "Which wood?"="Oak, but only from the north".', { toolUseResult: { answers: { 'Which wood?': 'Oak, but only from the north' } } })]);
  assert.equal(p.hook('Stop', { last_assistant_message: 'Good.' })?.decision, undefined);
  p.lines(p.transcript, [user('The user doesn\'t want to proceed with this tool use. To tell you how to proceed, the user said:\nnot that one, take the short ladder')]);
  assert.match(p.hook('Stop', { last_assistant_message: 'Good.' }).reason, /waits for its review/, 'a refusal with words is a message like any other');
  assert.deepEqual(rows(p, 'messages').map((m) => m.text), ['Asked "Which wood?" they answered: Oak, but only from the north', 'not that one, take the short ladder']);
});
test('what comes onto the record late stands where it was said, not where it was found', (t) => {
  const p = project(t, { 'old.jsonl': ['the first board', 'the second board'].map((text, i) => JSON.stringify({ at: `2026-01-01T0${i}:00:00Z`, text })).join('\n') });
  p.hook('UserPromptSubmit', { prompt: 'And now the roof.' }); p.ask('human import old.jsonl');
  // The same conversation, read again from the start: older words of its own.
  p.lines(p.at('.harness/ledger/human/messages.jsonl'), [{ id: 'M-late', at: '2026-01-02T00:00:00Z', session: p.session, source: 'answer', text: 'Asked "Which wood?" they answered: oak', context: {}, after: '', signals: {} }]);
  const told = context(p.hook('SessionStart', { source: 'compact' })); assert.match(told, /last message:\n\S+ \([^)]+\): And now the roof\./); assert.ok(told.indexOf('they answered: oak') > told.indexOf('And now the roof'));
});
test('words typed while tier 1 worked are on record before the memory is condensed', (t) => {
  const p = project(t); p.hook('SessionStart', { source: 'startup' });
  p.lines(p.transcript, [step('a', { output_tokens: 1 }), { type: 'attachment', uuid: 'q1', timestamp: new Date().toISOString(), attachment: { type: 'queued_command', prompt: 'and leave the garden as it is' } }]);
  p.hook('PreCompact', { trigger: 'auto' }); assert.match(context(p.hook('SessionStart', { source: 'compact' })), /and leave the garden as it is/);
});
test('a text that is too long for one step goes on with the next ones, whole and only once', (t) => {
  const p = project(t), many = Array.from({ length: 260 }, (_, i) => ({ t: 'rule', at: '2026-01-01T00:00:00Z', id: `A-${String(i).padStart(4, '0')}`, m: 'M-aaaa', text: `board ${i} is measured twice before anybody cuts it, and the saw is cleaned after it` }));
  p.put('.harness/ledger/human/asks.jsonl', `${many.map((x) => JSON.stringify(x)).join('\n')}\n`);
  const look = (tool_name = 'Read', x = {}) => p.hook('PreToolUse', { tool_name, tool_input: { file_path: p.at('.harness/h.mjs') }, ...x }), told = [context(p.hook('SessionStart', { source: 'startup' }))];
  assert.ok(told[0].length <= 10000); assert.match(told[0], /\(It goes on with your next step\.\)$/);
  assert.equal(context(look('Read', { agent_id: 'w1', agent_type: 'worker' })), '', 'it goes to nobody else');
  assert.ok(refusal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('nowhere.txt') } })), 'a step that is refused brings nothing, so nothing may be spent on it');
  for (;;) { const c = context(look()); if (!c) break; assert.ok(c.length <= 10000); told.push(c); }
  assert.ok(told.length > 2); const all = told.join('\n'); for (const r of many) assert.equal(all.split(`${r.id} ${r.text}`).length, 2, r.id);
  // Whoever starts anew gets it from the beginning, and nothing left over from before.
  p.hook('SessionStart', { source: 'startup' }); assert.match(context(p.hook('SessionStart', { source: 'compact' })), /A-0259/); assert.equal(context(look()).match(/A-0100 /g)?.length ?? 1, 1);
});
test('a conversation that is only opened again is not told what it still holds', (t) => {
  const p = project(t); p.hook('UserPromptSubmit', { prompt: 'Never paint the cellar.' });
  assert.match(context(p.hook('SessionStart', { source: 'startup' })), /Never paint the cellar/); assert.doesNotMatch(context(p.hook('SessionStart', { source: 'resume' })), /Never paint/); assert.match(context(p.hook('SessionStart', { source: 'compact' })), /Never paint/);
});
test('what a review calls a rule and quotes nowhere is kept as it was said', (t) => {
  const p = project(t); p.hook('UserPromptSubmit', { prompt: 'Never paint the cellar. Always close the gate at night. Make the door blue and oil its two old hinges.' });
  const [m] = rows(p, 'messages');
  const r = p.ask(`review ${m.id}`, 'cover: 1-2 rule, 3 ask\ncore: rules for the house\nintent: they want it kept\nrule: cellar: the cellar is never painted | "Never paint the cellar" | painting\nask: blue door | "Make the door blue"\nsignal: negative words, self-corrections, presuppositions | nothing\nbias: could be stricter\nscore: 1 | the start\nshare: 90 | their order\nnext: work: the door');
  assert.equal(r.code, 0, `${r}`);
  const kept = rows(p, 'asks').map((a) => [a.t, a.quote]);
  assert.deepEqual(kept, [['rule', 'Never paint the cellar'], ['ask', 'Make the door blue'], ['ask', 'Make the door blue and oil its two old hinges.'], ['rule', 'Always close the gate at night.']].filter(([k, q]) => kept.some((x) => x[0] === k && x[1] === q)));
  assert.ok(kept.some(([k, q]) => k === 'rule' && q === 'Always close the gate at night.'));
  assert.match(context(p.hook('SessionStart', { source: 'compact' })), /Always close the gate at night/);
});
test('everything that was read, run and said stays findable, for each one in their own past', (t) => {
  const p = project(t), use = (id, name, input) => step(`s${id}`, { output_tokens: 1 }, [{ type: 'tool_use', id, name, input }]);
  p.lines(p.transcript, [asked('look at the pump'), use('c1', 'Bash', { command: 'node pump.js' }), result('c1', `start\n${'x '.repeat(300)}pressure 4.2 bar at valve seven\nend`), use('c2', 'mcp__h__h', { q: 'recall me "valve"' }), result('c2', 'an old answer about the valve')]);
  p.birth('w1', 'worker', 'measure', { prompt: 'Measure valve nine.' }); condense(p);
  const mine = `${p.ask('recall me "valve pressure"')}`; assert.match(mine, /pressure 4\.2 bar at valve seven/); assert.doesNotMatch(mine, /old answer|valve nine/);
  const theirs = `${p.ask('recall me "valve"', '', 'w1', 'worker')}`; assert.match(theirs, /Measure valve nine/); assert.doesNotMatch(theirs, /valve seven/);
  assert.match(`${p.ask('recall me "submarine"')}`, /never came up/);
});
test('whoever is given a task hears what the human said about just that', (t) => {
  const p = project(t, { 'old.jsonl': ['The gate stays unpainted, because the wood has to breathe.', 'I like it when the birds sing in the morning.', 'the stairs can wait'].map((text, i) => JSON.stringify({ at: `2026-01-01T0${i}:00:00Z`, text })).join('\n') }); p.ask('human import old.jsonl');
  const started = (id, prompt) => { p.birth(id, 'worker', 'x', { prompt }); return context(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('.harness/h.mjs') }, agent_id: id, agent_type: 'worker' })); };
  const told = started('w1', 'Clean the wood of the gate and make it look new.'); assert.match(told, /The gate stays unpainted/); assert.doesNotMatch(told, /birds|stairs/);
  assert.doesNotMatch(started('w2', 'Count the windows.'), /word for word/);
});
