import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project } from './helper.mjs';

const say = (p, prompt, answer = 'Here is the result.') => { if (answer) p.hook('Stop', { last_assistant_message: answer }); return /M-[0-9a-z]{4}/.exec(context(p.hook('UserPromptSubmit', { prompt })))[0]; };
const lines = (o) => Object.entries({ core: 'x', intent: 'y', bias: 'z', next: 'work: go on', share: '95 | below 200', ...o }).flatMap(([k, v]) => [].concat(v).map((x) => `${k}: ${x}`)).join('\n');
const score = (p) => +/Score (\d+) of/.exec(`${p.h(['user'])}`)[1];

test('a review must cover every statement and quote the user exactly', (t) => {
  const p = project(t), id = say(p, 'The map looks wrong. Move the river to the left. Always keep the borders.');
  const r = p.h(['review', id], lines({ cover: '1 complaint, 2 ask', complaint: 'the map | "map is wrong" | quality | clear', cause: 'check | nobody looked at the map', score: '1 | wrong map' }));
  assert.equal(r.code, 1);
  assert.match(`${r}`, /statement 3 not covered/); assert.match(`${r}`, /"map is wrong" is not in the message/);
  const ok = p.h(['review', id], lines({ cover: '1 complaint, 2 ask, 3 rule', complaint: 'the map | "The map looks wrong" | quality | clear', ask: 'move the river | "Move the river to the left"', rule: 'keep-borders: borders stay | "Always keep the borders" | changing the map', cause: 'check | nobody looked at the map', score: '1 | the start, and the map is wrong' }));
  assert.equal(ok.code, 0, `${ok}`);
  assert.match(`${p.h(['asks'])}`, /move the river/);
  assert.match(`${p.h(['lessons'])}`, /keep-borders \[trusted/, 'a standing rule reaches every agent it concerns');
});
test('a rise waits for the independent reader, and the lower number stands', (t) => {
  const p = project(t), id = say(p, 'Wow, that is exactly what I wanted!');
  const r = p.h(['review', id], lines({ cover: '1 praise', praise: 'the result | "exactly what I wanted" | quality | clear', score: '120 | clear praise for a result' }));
  assert.equal(r.code, 0, `${r}`); assert.match(`${r}`, /independent reader|judge/);
  assert.equal(score(p), 1);
  const packet = context(p.hook('SubagentStart', { agent_id: 'j1', agent_type: 'judge' }));
  assert.match(packet, /exactly what I wanted/); assert.doesNotMatch(packet, /120|clear praise for a result/, 'the reader sees neither the score nor the reasons');
  assert.equal(p.hook('SubagentStop', { agent_id: 'j1', agent_type: 'judge', last_assistant_message: `${id} 60 "that is what I need" they are happy` }).decision, 'block', 'invented quotes are returned');
  p.hook('SubagentStop', { agent_id: 'j1', agent_type: 'judge', last_assistant_message: `${id} 60 "exactly what I wanted" plain praise for one result` });
  assert.equal(score(p), 60);
});
test('a complaint lowers the score at once and names its cause', (t) => {
  const p = project(t), a = say(p, 'Wow, great, I love it.');
  p.h(['review', a], lines({ cover: '1 praise', praise: 'it | "I love it" | quality | clear', score: '200 | praise', share: '95 | low' }));
  p.hook('SubagentStop', { agent_id: 'j1', agent_type: 'judge', last_assistant_message: `${a} 200 "I love it" praise` });
  assert.equal(score(p), 200);
  const b = say(p, 'I told you already, the menu is still broken.');
  const bad = { cover: '1 complaint', complaint: 'menu | "the menu is still broken" | quality | clear', repeat: `menu | "I told you already" | ${a}` };
  assert.match(`${p.h(['review', b], lines({ ...bad, score: '210 | they talk to me' }))}`, /can't rise/);
  assert.match(`${p.h(['review', b], lines({ ...bad, cause: 'check | the menu was never opened', score: '200 | same' }))}`, /clear complaint lowers it/);
  assert.match(`${p.h(['review', b], lines({ ...bad, score: '120 | broken twice' }))}`, /cause:/);
  const saved = p.h(['review', b], lines({ ...bad, cause: 'check | the menu was never opened', score: '120 | broken twice', share: '50 | half' }));
  assert.match(`${saved}`, /share: at 120/, 'the user\'s own floor for the share holds');
  assert.equal(p.h(['review', b], lines({ ...bad, cause: 'check | the menu was never opened', score: '120 | broken twice', share: '90 | their order' })).code, 0);
  assert.equal(score(p), 120);
  assert.match(`${p.h(['improve'])}`, /the menu was never opened/, 'the cause becomes work on the harness');
});
test('silence about something, a friendly sting and unanswered signals are pointed out', (t) => {
  const p = project(t);
  p.hook('Interrupt', { source: 'user', reason: 'stop' });
  const text = context(p.hook('UserPromptSubmit', { prompt: 'It is not bad I guess... but again the colours are off, why would you do that?' }));
  assert.match(text, /stopped the work 1 time/); assert.match(text, /need a "signal", "complaint" or "repeat" line/);
  const id = /M-[0-9a-z]{4}/.exec(text)[0];
  assert.match(`${p.h(['review', id], lines({ cover: '1-9 context', score: '1 | start' }))}`, /unanswered/);
});
test('earlier messages can be brought in, and neutral ones earn nothing without a delivery', (t) => {
  const p = project(t);
  p.put('old.jsonl', '{"at":"2025-01-01T00:00:00Z","text":"Build me a clock."}\n{"at":"2025-01-02T00:00:00Z","text":"Now add an alarm."}\n');
  assert.match(`${p.h(['user', 'import', 'old.jsonl'])}`, /2 messages recorded/);
  assert.match(`${p.h(['user', 'import', 'old.jsonl'])}`, /0 messages recorded/);
  const id = say(p, 'And make it blue.', '');
  assert.match(`${p.h(['review', id], lines({ cover: '1 ask', ask: 'blue | "make it blue"', score: '40 | neutral' }))}`, /nothing was delivered/);
});
