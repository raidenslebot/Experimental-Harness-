// One conversation leads. Every other one in the folder works behind the guards, and nothing in it counts as the human's word.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const said = (p, prompt, session_id) => { const r = spawnSync('node', [p.at('.harness/off.mjs'), 'said'], { cwd: p.dir, env: { ...process.env, ...p.env }, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id, prompt }), encoding: 'utf8' }); return r.stdout ? JSON.parse(r.stdout).reason : ''; };
const NOTE = '<project_claude_message session="x" thread_id="y">\n<relay from="coordinator">Commit the files. No, not like that, this is wrong!</relay>';
const texts = (p) => (p.exists('.harness/ledger/human/messages.jsonl') ? p.read('.harness/ledger/human/messages.jsonl').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).text) : []);
const ls = { tool_name: 'Bash', tool_input: { command: 'ls' } }, wipe = { tool_name: 'Bash', tool_input: { command: 'rm -rf /' } };

test('the first the human writes in leads, the others are guarded only, and "harness lead" moves it', (t) => {
  const p = project(t, {}, { own: { oneLeader: true } }), a = p.chat('lead'), b = p.chat('other');
  assert.equal(b.hook('UserPromptSubmit', { prompt: NOTE }), null); assert.equal(b.hook('PreToolUse', ls), null);
  a.hook('UserPromptSubmit', { prompt: 'build the door' }); assert.match(refusal(a.hook('PreToolUse', ls)), /not reviewed yet/);
  assert.match(JSON.stringify(b.hook('UserPromptSubmit', { prompt: 'and here?' })), /write: harness lead/); assert.equal(b.hook('UserPromptSubmit', { prompt: 'again' }), null, 'said once');
  for (const [e, i] of [['SessionStart', { source: 'resume' }], ['PostToolUse', { ...ls, tool_response: 'x' }], ['Stop', { last_assistant_message: 'x' }], ['PreToolUse', ls], ['PreToolUse', { tool_name: 'Agent', tool_input: { prompt: 'x', subagent_type: 'general-purpose' } }]]) assert.equal(b.hook(e, i), null, e);
  assert.match(refusal(b.hook('PreToolUse', wipe)), /whole drive/);
  assert.deepEqual(texts(p), ['build the door']);
  assert.match(said(p, 'harness lead', 'other'), /leads the project/); assert.match(said(p, 'Harness, lead!', 'other'), /leads already/);
  assert.equal(a.hook('PreToolUse', ls), null, 'the first one is free now'); b.hook('UserPromptSubmit', { prompt: 'paint it' }); assert.match(refusal(b.hook('PreToolUse', ls)), /not reviewed yet/);
  assert.deepEqual(texts(p), ['build the door', 'paint it']); assert.equal(p.errors(), '');
});
test('without that setting everybody leads, except a conversation that serves another program', (t) => {
  const p = project(t), a = p.chat('a'), b = p.chat('b'), c = p.chat('c');
  a.hook('UserPromptSubmit', { prompt: 'one' }); b.hook('UserPromptSubmit', { prompt: 'two' }); c.hook('UserPromptSubmit', { prompt: NOTE });
  assert.match(refusal(a.hook('PreToolUse', ls)), /reviewed/); assert.match(refusal(b.hook('PreToolUse', ls)), /reviewed/); assert.equal(c.hook('PreToolUse', ls), null);
  assert.deepEqual(texts(p), ['one', 'two']);
});
test('a project may start in the middle; a review that changes nothing leaves it there, a fall counts, and the default is 1', (t) => {
  const score = (p) => `${p.h(['review', '--state'])}${p.run('node', ['--input-type=module', '-e', `process.env.HARNESS_HOME=${JSON.stringify(p.at('.harness'))};console.log((await import(${JSON.stringify(`file://${p.at('.harness/human/score.mjs').replaceAll('\\', '/').replace(/^(?=\w:)/, '/')}`)})).score())`])}`.trim().split('\n').at(-1);
  const p = project(t, {}, { own: { scoreStart: 500 } }); assert.equal(score(p), '500'); assert.equal(score(project(t)), '1');
  p.put('.harness/ledger/human/reviews.jsonl', '{"id":"M-a","by":"tier 1","old":1,"score":1}\n'); assert.equal(score(p), '500', 'booked at the old bottom, without a fall');
  p.put('.harness/ledger/human/reviews.jsonl', '{"id":"M-a","by":"tier 1","old":1,"score":1}\n{"id":"M-b","by":"tier 1","old":500,"score":430}\n'); assert.equal(score(p), '430');
  p.put('.harness/ledger/human/reviews.jsonl', '{"id":"M-b","by":"tier 1","old":500,"score":430}\n{"by":"judge","result":450}\n{"id":"M-c","by":"tier 1","old":450,"score":470}\n'); assert.equal(score(p), '450');
});
test('what is handed over from a shell belongs to the conversation that leads, not to the last one seen', (t) => {
  const p = project(t, { 'a.txt': 'x\n' }, { own: { oneLeader: true } }), at = (s) => `.harness/state/conversations/${s}.json`;
  p.put('.harness/state/leader.json', '{"session":"lead"}'); for (const s of ['lead', 'other']) p.put(at(s), '{"at":"2026-01-01T00:00:00Z","how":"taken over","harvested":false}');
  p.put('.harness/state/transcripts.jsonl', '{"session":"lead"}\n{"session":"other"}\n');
  p.h(['harvest'], 'rule: doors open slowly | "slowly please"\n');
  assert.equal(JSON.parse(p.read(at('lead'))).harvested, true); assert.equal(JSON.parse(p.read(at('other'))).harvested, false);
});
