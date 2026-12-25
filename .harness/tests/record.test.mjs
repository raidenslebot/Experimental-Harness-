// What the human said is recorded word for word and once, however it gets here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { newId } from '../core/util.mjs';
import { asked, context, project, refusal } from './helper.mjs';

const rows = (p, f) => p.read(f).split('\n').filter(Boolean).map((l) => JSON.parse(l));
test('the same words said again are a message of their own, the same message twice is not', (t) => {
  const p = project(t, { 'old.jsonl': ['10:00', '11:00', '12:00'].map((h, i) => JSON.stringify({ at: `2026-01-01T${h}:00Z`, text: i < 2 ? 'go on' : 'build it' })).join('\n') });
  assert.match(`${p.ask('human import old.jsonl')}`, /^3 messages recorded, 0 known already/); assert.match(`${p.ask('human import old.jsonl')}`, /^0 messages recorded, 3 known already/);
  p.hook('UserPromptSubmit', { prompt: 'go on' }); assert.equal(rows(p, '.harness/ledger/human/messages.jsonl').length, 4);
  p.put('again.jsonl', `${JSON.stringify({ at: new Date(Date.now() - 3000).toISOString(), text: 'go on' })}\n`);
  assert.match(`${p.ask('human import again.jsonl')}`, /^0 messages recorded, 1 known already/, 'the app notes a message seconds before or after the harness does');
});
const queued = (text, at) => ({ type: 'attachment', timestamp: new Date(at).toISOString(), attachment: { type: 'queued_command', prompt: text } });
const texts = (p) => rows(p, '.harness/ledger/human/messages.jsonl').map((m) => m.text);
test('words said again while tier 1 works count too, however soon, and no message counts twice', (t) => {
  const p = project(t), now = Date.now();
  p.hook('UserPromptSubmit', { prompt: 'go on' });
  p.lines(p.transcript, [asked('go on', new Date(now).toISOString()), queued('go on', now + 20000), queued('go on', now + 40000)]);
  p.hook('Stop', { last_assistant_message: 'Done.' }); assert.deepEqual(texts(p), ['go on', 'go on', 'go on']);
  p.hook('Stop', { last_assistant_message: 'Done.' }); assert.equal(texts(p).length, 3);
  p.lines(p.transcript, [queued('go on', now + 60000)]);
  p.hook('Stop', { last_assistant_message: 'Done.' }); assert.equal(texts(p).length, 4, 'also when the earlier ones were read before');
});
test('a line that was cut off in the middle does not take the next one with it', (t) => {
  const p = project(t), file = p.at('.harness/ledger/human/messages.jsonl');
  p.hook('UserPromptSubmit', { prompt: 'make it red' }); fs.appendFileSync(file, '{"id":"M-cut0","at":"2026');
  p.hook('UserPromptSubmit', { prompt: 'make it blue' });
  const all = p.read('.harness/ledger/human/messages.jsonl').trim().split('\n'); assert.equal(all.length, 3); assert.equal(JSON.parse(all[2]).text, 'make it blue');
  assert.doesNotMatch(`${p.ask(`review ${JSON.parse(all[2]).id}`)}`, /No message/);
});
test('a damaged file of the state is set aside, reported, and costs no message', (t) => {
  const p = project(t);
  p.hook('UserPromptSubmit', { prompt: 'make it red' });
  for (const f of ['human-pending', 'human-around', 'resting', 'done']) p.put(`.harness/state/${f}.json`, f === 'resting' ? '' : '[{"id":"M-');
  p.hook('UserPromptSubmit', { prompt: 'make it blue' }); assert.deepEqual(texts(p), ['make it red', 'make it blue']);
  assert.equal(JSON.parse(p.read('.harness/state/human-pending.json')).length, 2, 'both still wait for their review');
  assert.match(p.errors(), /human-around\.json is not valid JSON/); assert.ok(fs.readdirSync(p.at('.harness/state')).some((f) => /^human-around\.json\..+\.damaged$/.test(f)));
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('a.txt') } })), /is not reviewed yet/, 'and the review still comes first');
});
test('what the human switched off stays off when the files that say so are damaged', (t) => {
  const p = project(t); assert.equal(p.h(['switch', 'off']).code, 0);
  for (const f of ['off', 'resting']) p.put(`.harness/state/${f}.json`, '');
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') }, agent_id: 'w1', agent_type: 'worker' })), /./, 'a mind is told to finish'); assert.ok(JSON.parse(p.read('.harness/state/resting.json')).all, 'everybody still rests');
  assert.equal(p.h(['switch', 'on']).code, 0); assert.ok(!p.exists('.harness/state/off.json'));
});
test('a conversation that is read again from the start brings nothing twice', (t) => {
  const p = project(t), now = Date.now(), scan = () => fs.readdirSync(p.at('.harness/state/seen/s1')).map((f) => p.at(`.harness/state/seen/s1/${f}`)).find((f) => fs.readFileSync(f, 'utf8') === String(fs.statSync(p.transcript).size));
  for (const w of ['one', 'two', 'go on']) p.hook('UserPromptSubmit', { prompt: w });
  // The last one stood in the queue for longer than any clock is off.
  p.lines(p.transcript, [asked('one', new Date(now - 2000).toISOString()), asked('two', new Date(now - 2000).toISOString()), asked('go on', new Date(now - 9e5).toISOString()), queued('go on', now + 100), queued('go on', now + 300)]);
  p.hook('Stop', { last_assistant_message: 'Done.' }); assert.equal(texts(p).length, 5);
  fs.writeFileSync(scan(), ''); p.hook('Stop', { last_assistant_message: 'Done.' }); assert.equal(texts(p).length, 5);
});
test('two conversations keep their own words, and a number without a message holds nobody up', (t) => {
  const p = project(t), now = Date.now();
  p.hook('UserPromptSubmit', { prompt: 'go on' });
  const other = p.chat('s2'); p.lines(other.transcript, [queued('go on', now + 5000)]);
  other.hook('Stop', { last_assistant_message: 'Done.' }); assert.equal(texts(p).length, 2);
  fs.writeFileSync(p.at('.harness/ledger/human/messages.jsonl'), '{"id":"M-cut'); p.put('.harness/state/human-pending.json', '[{"id":"M-lost","session":"s1","at":"2026-01-01T00:00:00Z"}]');
  assert.doesNotMatch(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('a.txt') } })), /M-lost/);
});
test('numbers are never given twice', () => {
  const taken = Array.from({ length: 36 ** 4 }, (_, i) => `M-${i.toString(36).padStart(4, '0')}`), free = taken.splice(777, 1)[0];
  assert.equal(newId('M', taken), free);
});
test('open requests and rules come back after a condensing', (t) => {
  const p = project(t);
  p.put('.harness/ledger/human/asks.jsonl', ['ask A-aaaa make the door blue', 'ask A-bbbb oil the hinge', 'rule A-cccc never touch the core'].map((x) => { const [, k, id, text] = /^(\S+) (\S+) (.*)$/.exec(x); return JSON.stringify({ t: k, at: '2026-01-01T00:00:00Z', id, m: 'M-aaaa', text }); }).concat(JSON.stringify({ t: 'state', at: '2026-01-02T00:00:00Z', id: 'A-bbbb', state: 'done', proof: 'seen' })).join('\n') + '\n');
  const told = context(p.hook('SessionStart', { source: 'compact' }));
  assert.match(told, /never touch the core/); assert.match(told, /A-aaaa make the door blue/); assert.doesNotMatch(told, /oil the hinge/);
});
test('the bank says so when there was nothing to save', (t) => {
  const p = project(t);
  assert.equal(p.ask('summon Athena --tier manager --field plans', 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known').code, 0);
  p.birth('n1', 'manager', 'Athena: plan'); p.report('n1', 'manager', 'DONE planned'); fs.rmSync(p.agentFile('n1')); fs.rmSync(p.at('.harness/state/bank'), { recursive: true, force: true });
  const said = `${p.ask('bank Athena')}`; assert.doesNotMatch(said, /everything they know/); assert.match(said, /could not be saved/);
});
test('a long log pasted into a message is kept whole and holds nobody up', (t) => {
  const p = project(t), log = '[12:00:01] Error: could not load the door. Retrying...\n'.repeat(80000), from = Date.now();
  p.hook('UserPromptSubmit', { prompt: `the door is broken\n${log}fix that first` }); assert.ok(Date.now() - from < 5000, `${Date.now() - from} ms`);
  const [m] = rows(p, '.harness/ledger/human/messages.jsonl'); assert.equal(m.text.length, log.length + 33);
  const shown = `${p.ask(`review ${m.id}`)}`; assert.match(shown, /1 "the door is broken"/); assert.match(shown, /\d+ "fix that first"/);
});
