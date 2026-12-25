// The score moves only by a judge that the app really started and that really answered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, step } from './helper.mjs';

const review = (id, score) => `cover: 1 praise\ncore: they are happy\nintent: to say so\npraise: the door | "The door is great" | result | clear\nbias: they may only be polite\nscore: ${score} | praise in their own words\nshare: 95 | their order\nexpect: 4 | they liked it\nnext: work: go on`;
// A message of the human with a review that would raise the score, so that a reading is due.
function due(t) {
  const p = project(t); p.hook('UserPromptSubmit', { prompt: 'The door is great' });
  const id = /"id":"(M-\w{4})"/.exec(p.read('.harness/ledger/human/messages.jsonl'))[1];
  const r = p.ask(`review ${id}`, review(id, 400).replace('| result |', `| ${JSON.parse(p.read('.harness/human/charter.json')).areas[0]} |`)); assert.equal(r.code, 0, `${r}`);
  return { p, id, score: () => p.exists('.harness/ledger/human/reviews.jsonl') && p.read('.harness/ledger/human/reviews.jsonl').includes('"by":"judge"') };
}
// The judge as the app starts it, with its step in the record of the conversation.
function judge(p, id, { brief = 'Read and score.', role = 'judge' } = {}) {
  p.lines(p.transcript, [step(`s-${id}`, {}, [{ type: 'tool_use', id: `toolu_${id}`, name: 'Agent', input: { subagent_type: role, prompt: brief } }])]);
  return p.birth(id, role, 'Review', { prompt: brief });
}
test('the judge that the app started counts, once, with the answer that stands in its own record', (t) => {
  const { p, id, score } = due(t); assert.match(judge(p, 'j1').told, /The human: The door is great/);
  p.report('j1', 'judge', `${id} 300 4 "The door is great"`); assert.ok(score(), p.errors()); assert.equal(p.errors(), '');
});
test('a word in the name of the judge counts for nothing', (t) => {
  const { p, id, score } = due(t), said = `${id} 900 5 "The door is great"`, stop = (more) => p.hook('SubagentStop', { agent_id: 'j1', agent_type: 'judge', last_assistant_message: said, agent_transcript_path: p.agentFile('j1'), ...more });
  const no = (r, why) => { assert.match(r?.systemMessage || '', why); assert.match(r.systemMessage, /does not count/); assert.ok(!score()); };
  no(stop({}), /nobody saw it begin/);
  // Another conversation, made up from beginning to end.
  no(stop({ transcript_path: p.at('fake/s1.jsonl') }), /not one of the app/);
  // The events of a birth without anybody who was born.
  p.hook('SubagentStart', { agent_id: 'j1', agent_type: 'judge' }); no(stop({}), /no note of it/);
  // A worker who says that it is the judge.
  p.birth('w1', 'worker', 'x'); no(p.hook('SubagentStop', { agent_id: 'w1', agent_type: 'judge', last_assistant_message: said }), /nobody saw it begin/);
  // The judge is really at work, and somebody answers before it.
  judge(p, 'j2'); no(stop({ agent_id: 'j2', agent_transcript_path: p.agentFile('j2') }), /holds another answer/);
  assert.match(`${p.ask('minds --all')}`, /j2.*NOT COUNTED/);
});
test('a judge with a brief that says more than it should does not count either', (t) => {
  const { p, id, score } = due(t); judge(p, 'j1', { brief: 'Read and score. They were delighted.' });
  assert.match(p.report('j1', 'judge', `${id} 900 5 "The door is great"`)?.systemMessage || '', /its brief was not/); assert.ok(!score());
});
