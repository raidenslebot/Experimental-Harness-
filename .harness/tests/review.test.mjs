// The review: an honest one is taken at once, whatever its form; what is skipped, invented or given away is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project, refusal, step, VALUES } from './helper.mjs';

const rows = (p, f) => (p.exists(f) ? p.read(f).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const BOOK = '.harness/ledger/human/reviews.jsonl', booked = (p) => rows(p, BOOK).filter((r) => r.by !== 'judge');
// The human says something, after an answer if one is given. Returns the number of the message and what tier 1 is shown.
export function says(p, prompt, answer = '') {
  // What is still open holds the end of a turn back a few times.
  for (let i = 0; answer && i < 5 && p.hook('Stop', { last_assistant_message: answer })?.decision === 'block'; i += 1);
  const told = context(p.hook('UserPromptSubmit', { prompt })); return { id: rows(p, '.harness/ledger/human/messages.jsonl').at(-1).id, told };
}
// A review as it is usually written. over: lines that take the place of those with the same key; null leaves one out.
export function form(over = {}, extra = []) {
  const lines = { cover: 'all context', core: 'They want the door to open.', intent: 'They want to walk through.', neutral: 'all | a calm wish', bias: 'Too kind, or too strict.', score: '1 | no word about how they feel', share: '90 | their order', expect: '3 | they will look at the door', next: 'work: go on', ...over };
  return [...Object.entries(lines).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`), ...extra].join('\n');
}
// The judge as the app starts it, with its step in the record of the conversation, and its answer.
function judge(p, answer) {
  const input = { subagent_type: 'judge', prompt: 'Read and score.' }; p.lines(p.transcript, [step('s-j', {}, [{ type: 'tool_use', id: 'toolu_j', name: 'Agent', input }])]);
  p.birth('j', 'judge', 'Review', { prompt: input.prompt }); return p.report('j', 'judge', answer);
}
const score = (p) => +/^Score (\d+)/.exec(`${p.ask('human')}`)[1];

test('the form says everything that a review is checked for', (t) => {
  const p = project(t), a = says(p, 'build me a door');
  assert.match(a.told, /at least 50% below 400, at least 90% below 200/); assert.match(a.told, /The share is at least 90% at 1/); assert.match(a.told, /leaves the score at 1, because nothing was delivered/);
  const b = says(p, 'the door is still shut, and i asked for a red one', 'The door is in.'); assert.doesNotMatch(b.told, /The review:/, 'the form comes once');
  assert.match(b.told, /allows 1 to 6/); assert.match(b.told, /Look at these twice.*: 1 .*had to say or do it again \("still"\)/);
  const long = says(p, `you never listen\n${'the hinge and the frame and the lock and the paint. '.repeat(120)}`, 'Done.'); assert.match(long.told, /Look at these twice.*1 brings back what was said \("you never"\)/, 'however long the rest is');
});
test('a log among their words is pointed at in one breath, and holds nobody up', (t) => {
  const p = project(t), log = '[12:00:01] Error: could not load the door. Retrying...\n'.repeat(3000), from = Date.now(), a = says(p, `the door is broken\n${log}fix that first`, 'The door is in.'); assert.ok(Date.now() - from < 5000, `${Date.now() - from} ms`);
  const row = a.told.split('\n').find((l) => l.startsWith('Look at these twice')); assert.ok(row.length < 5000, `${row.length} characters`); assert.match(row, /says that something fails/); assert.match(row, /asks for a repair/);
});
test('a review is taken at the first try however it is set', (t) => {
  const p = project(t), said = 'I dont want “popups”! columns: plot | crop | kilos.\n1. the "red door" sticks\n2. and from now on oil the hinges, always', a = says(p, said, 'The door is in, with a popup.');
  const r = p.ask(`review ${a.id}`, `**Cover:** 1 complaint and rule, 2: ask; 3 complaint, 4 rule
neutral: 2 | a table is new
**core:** They want a door without popups,
  and a table.
- intent: Quiet and order.
- missing: none
ask: a table with these columns | "columns: plot | crop | kilos"
rule: oil the hinges every time | "from now on oil the hinges, always" | whenever a door is built
rule: no-popups | "I don't want popups" | in every window
complaint: a popup came | "I don't want popups" | quality/taste | clear
complaint:
- the door sticks | "the "red door" ... sticks" | area: quality
cause: a check was missing | nobody opened the door
bias: Both ways.
score: 1 of 1000 | nothing good in it
share: 90% | their order
expect: 2 of 5 | they will try the door
next: harness first: a check that opens every door`);
  assert.equal(r.code, 0, `${r}`); const [b] = booked(p); assert.equal(b.core, 'They want a door without popups, and a table.'); assert.match(`${r}`, /^Warning: the rule line "rule: oil the hinges every time" has no short name, so "oil-the-hinges-every-time" was derived from its first words\. Write "rule: short-name: the rule \| when" to name it yourself\.$/m, 'a rule without a short name is accepted, with a warning that names the line and the name derived'); assert.equal(b.missing, undefined);
  assert.deepEqual(b.items.map((x) => [x.t, x.quote]), [['ask', 'columns: plot | crop | kilos'], ['rule', 'from now on oil the hinges, always'], ['rule', 'I dont want “popups'], ['complaint', 'I dont want “popups'], ['complaint', 'the "red door" sticks']], 'their own words, letter for letter');
  assert.deepEqual(b.items.filter((x) => x.t === 'rule').map((x) => [x.name, x.text]), [['oil-the-hinges-every-time', 'oil the hinges every time'], ['no-popups', 'no popups']]); assert.equal(b.first, 'harness'); assert.equal(b.expect.mood, 2);
});
test('what is skipped, invented or given away is refused', (t) => {
  const p = project(t), a = says(p, 'the door is not good, the rest is fine. paint it red. where is the key?', 'The door is in.'), good = { cover: '1 complaint, 2 ask, 3 question', neutral: '3 | a plain question', cause: 'check | nobody tried it' }, own = ['complaint: the door | "the door is not good" | quality', 'ask: paint | "paint it red"'];
  const no = (over, extra, why) => { const r = p.ask(`review ${a.id}`, form({ ...good, ...over }, extra)); assert.equal(r.code, 1, `taken: ${JSON.stringify(over)}`); assert.match(`${r}`, why); };
  no({ cover: '1 complaint, 2 ask' }, own, /statement 3 not covered/);
  no({}, own.slice(1), /cover calls statement 1 "complaint", but there is no "complaint:" line/);
  no({}, ['complaint: the door | "the door is bad" | quality', own[1]], /"the door is bad" is not in the message/);
  no({}, [own[0], 'ask: paint | "red it paint"'], /"red it paint" is not in the message/); no({}, [own[0], 'ask: paint | "aint it"'], /"aint it" is not in the message/, 'half a word is no word of theirs');
  no({ score: '5 | it went well' }, own, /can't rise from 1 to 5 on a message with a complaint/); no({ share: '20 | enough' }, own, /their order is: 90%/); no({ neutral: null }, own, /a complaint can hide in 3 asks about what was answered/);
  no({ score: '700 | the rest is fine' }, ['praise: the rest | "the rest is fine" | quality', ...own.slice(1)], /cover calls statement 1 "complaint"/); no({}, ['complaints: x | "the door is not good" | quality', 'wish: a key'], /"wish:" is not a line/);
  const stitched = p.ask(`review ${a.id}`, form(good, ['praise: the door | "the door ... is fine" | quality', ...own])); assert.equal(stitched.code, 0, `${stitched}`);
  assert.equal(booked(p)[0].items[0].quote, 'the door is not good, the rest is fine', 'what was left out of a quote comes back into it');
});
test('a clear good word is enough by itself', (t) => {
  const p = project(t), a = says(p, 'I love the door', 'The door is in.'); assert.equal(p.ask(`review ${a.id}`, form({ cover: '1 praise', neutral: null, score: '40 | their own words' }, ['praise: the door | "I love the door" | quality | clear'])).code, 0);
});
test('neutral needs a reason: for the whole message, and for each place where a complaint can hide', (t) => {
  const p = project(t), no = (said, answer, over = {}) => { const a = says(p, said, answer), r = p.ask(`review ${a.id}`, form({ neutral: null, ...over })); assert.equal(r.code, 1, `booked as neutral: ${said}`); return `${r}`; };
  assert.match(no('add a window'), /Say why nothing in this message holds anything against what they got/); assert.match(no('??', 'The door is in.'), /1 a reply without words/);
  assert.match(no('get it to open and stop telling me it does', 'The door opens.'), /asks for a repair/); assert.match(no('that is not what i asked for', 'The door is in.'), /measures it against what was asked/); assert.match(no('what happened to the lock? is it in?', 'The door is in.'), /asks about what was answered/);
  assert.match(no('the new door looks like all the others, unacceptable', 'The door is new.'), /a bad word/); assert.match(no('dont just drop the hinges!?', 'I left the hinges for later.'), /hide in 1 /); assert.match(no('I showed it to my neighbour. There was a silence.', 'The door is in.'), /1 tells how it went; 2/);
  const a = says(p, 'add a bell. can it be brass? the old one was too loud', 'The door is in.'), left = p.ask(`review ${a.id}`, form({ neutral: 'a new wish' })); assert.match(`${left}`, /a complaint can hide in 3/);
  assert.equal(p.ask(`review ${a.id}`, form({ neutral: '3 | the old bell was not ours' })).code, 0); assert.deepEqual(booked(p)[0].answers, [{ names: 'statements 3', text: 'the old bell was not ours' }]);
});
test('a stop has to be explained', (t) => {
  const p = project(t); says(p, 'build me a door'); p.hook('Interrupt', { source: 'user', reason: 'stopped' }); const a = says(p, 'make it red', 'I am building.');
  assert.match(a.told, /They stopped the work 1 time before this message/); assert.match(`${p.ask(`review ${a.id}`, form())}`, /They stopped the work before this message|they stopped the work before this message/); assert.equal(p.ask(`review ${a.id}`, form({ neutral: 'all | they stopped it to name the colour in time' })).code, 0);
});
test('calm messages move the score slowly towards the middle, and add up', (t) => {
  const p = project(t); let a = says(p, 'build me a door'); assert.match(`${p.ask(`review ${a.id}`, form({ score: '6 | calm' }))}`, /leaves the score at 1, because nothing was delivered/); assert.equal(p.ask(`review ${a.id}`, form()).code, 0);
  a = says(p, 'now a window', 'The door is in.'); assert.match(`${p.ask(`review ${a.id}`, form({ score: '500 | calm' }))}`, /allows 1 to 6\. More takes a praise line/); assert.equal(p.ask(`review ${a.id}`, form({ score: '6 | calm' })).code, 0); assert.equal(score(p), 1, 'the judge has not read it yet');
  a = says(p, 'and a bell', 'The window is in.'); assert.match(a.told, /allows 1 to 11/, 'the next step starts where the last one ended'); assert.equal(p.ask(`review ${a.id}`, form({ score: '11 | calm' })).code, 0);
  judge(p, booked(p).map((r) => `${r.id} 500 3 calm`).join('\n')); assert.equal(score(p), 11, 'and no judge lifts it further');
});
test('from above it comes down as slowly, the middle stays, and nothing moves while the step is undecided', (t) => {
  const at = (n, own = {}) => { const { 'score.drift': _, ...rest } = VALUES, p = project(t, {}, { own: { scoreStart: n }, ...own.none ? { values: rest } : {} }); return { p, a: says(p, 'now a window', 'The door is in.') }; };
  const high = at(800); assert.match(high.a.told, /allows 795 to 799/); assert.match(`${high.p.ask(`review ${high.a.id}`, form({ score: '800 | calm', share: '10 | x' }))}`, /allows 795 to 799/); assert.match(`${high.p.ask(`review ${high.a.id}`, form({ score: '600 | calm', share: '10 | x' }))}`, /it falls without a complaint/);
  assert.equal(high.p.ask(`review ${high.a.id}`, form({ score: '795 | calm', share: '10 | x' })).code, 0); assert.equal(score(high.p), 795);
  const mid = at(500); assert.match(mid.a.told, /leaves the score at 500, the middle/); assert.equal(mid.p.ask(`review ${mid.a.id}`, form({ score: '500 | calm', share: '10 | x' })).code, 0);
  const none = at(300, { none: true }); assert.match(none.a.told, /leaves the score at 300, because score\.drift is undecided/); assert.equal(none.p.ask(`review ${none.a.id}`, form({ score: '300 | calm', share: '50 | x' })).code, 0);
});
test('the judge names the complaint that a review does not have', (t) => {
  const p = project(t); says(p, 'x'); p.ask(`review ${booked(p)[0]?.id || rows(p, '.harness/ledger/human/messages.jsonl')[0].id}`, form()); const a = says(p, 'I showed the door to my mother. She climbed in through the window.', 'The door is in.');
  assert.equal(p.ask(`review ${a.id}`, form({ score: '6 | calm' })).code, 0); const first = booked(p)[0].id;
  judge(p, `${first} 1 3 calm\n${a.id} 1 1 "She climbed in through the window"`); assert.match(context(p.hook('PostToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('x') }, tool_response: 'x' })), new RegExp(`The judge hears a complaint that your review does not have: ${a.id}`));
});
const done = (p) => JSON.parse(p.read('.harness/state/done.json')), end = (p, said, over = {}, answer = 'All is in.') => { const a = says(p, said, answer), r = p.ask(`review ${a.id}`, form({ score: '1 | calm', ...over })); return Object.assign(r, { id: a.id }); };
test('a warning signal is shown first, and must be answered by name', (t) => {
  const p = project(t); says(p, 'build me a door'); const a = says(p, 'make it red, I said it again', 'I am building.');
  assert.match(a.told, /These need a "signal", "complaint" or "repeat" line: having to say it again/);
  assert.match(`${p.ask(`review ${a.id}`, form({ neutral: 'all | a calm wish' }))}`, /signal: "having to say it again" \("I said", "again"\) is unanswered/);
  assert.equal(p.ask(`review ${a.id}`, form({ neutral: 'all | a calm wish', signal: 'having to say it again | I repeated it on purpose' })).code, 0);
});
test('only a plain statement counts as "everybody is done"', (t) => {
  const p = project(t), noted = (said, words, about = said) => { const r = end(p, said, { done: `"${words}"`, signal: 'statements that end as questions | a question whether all is done' }); assert.equal(r.code, 0, `${r}`); assert.match(`${r}`, /does not count as "everybody is done"/, about); assert.equal(done(p).said, 0, about); };
  assert.match(`${end(p, 'is everything finished for today, or not?', { done: '"everything is finished for today"' })}`, /is not in the message/); assert.equal(p.ask(`review ${rows(p, '.harness/ledger/human/messages.jsonl')[0].id}`, form({}, ['signal: statements that end as questions | a question that asks for confirmation'])).code, 0);
  for (const said of ['the bell is done, next the lamp', 'is everything done?', 'when everything is done, call me', 'everything is finished except the roof', 'I am so done with this door', 'you said everything is done', 'go on']) noted(said, said);
  noted('tell me: everything is finished for today?', 'everything is finished for today', 'half a question is no answer');
  assert.equal(done(p).said, 0);
  for (const [i, said] of ["That's everything for tonight, you can all stop.", 'no more work on anything until monday', 'yes'].entries()) { const r = end(p, said, { done: `"${said}"`, signal: 'negative words, flat reply | "no", "stop" and "yes" say that the work stops or is agreed, not that it is wrong' }, i === 2 ? 'The roof is in. Is everything finished for now, so that everybody stops?' : undefined); assert.equal(r.code, 0, `${r}`); assert.match(`${r}`, i === 2 ? /h rest all may end the work/ : new RegExp(`time ${i + 1} of 3`)); }
  assert.equal(done(p).ok, true);
});
test('a new message locks it again at once, and new work until it is done', (t) => {
  const p = project(t, { 'a.txt': 'x\n' }), all = (word) => { for (const n of ['now', 'really', 'yes']) end(p, `${word} ${n}, everything is finished, everybody can stop`, { done: '"everything is finished"' }); };
  all('well'); assert.equal(done(p).ok, true); p.birth('w', 'worker', 'paint'); assert.match(`${p.ask('rest all "all is done"')}`, /rests primed/);
  const read = () => refusal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') }, agent_id: 'w', agent_type: 'worker' })); assert.match(read(), /clean end/);
  const a = says(p, 'one more thing: a lamp', 'All is in.'); assert.equal(done(p).ok, false, 'before anyone has read it');
  assert.equal(p.ask(`review ${a.id}`, form({ cover: '1 ask' }, ['ask: a lamp | "a lamp"'])).code, 0); assert.deepEqual([done(p).ok, done(p).said], [false, 0]); assert.equal(read(), '', 'and whoever rested may work');
  all('so'); assert.equal(done(p).ok, true); const b = says(p, 'the lamp is still dark', 'All is in.'); p.ask(`review ${b.id}`, form({ neutral: null, cause: 'check | nobody looked' }, ['complaint: the lamp | "the lamp is still dark" | quality'])); assert.equal(done(p).said, 0, 'a complaint is work too');
  end(p, 'all done'); const c = says(p, 'everything is finished, everybody can stop. but first paint the door red', 'All is in.'); p.ask(`review ${c.id}`, form({ done: '"everything is finished"' }, ['ask: paint | "paint the door red"'])); assert.equal(done(p).said, 1, 'work in the same message starts the count again');
  p.put(BOOK, ['go on', 'make it red', 'nice'].map((q, i) => JSON.stringify({ id: `M-000${i}`, by: 'tier 1', old: 1, score: 1, done: q, items: [], why: {} })).join('\n') + '\n'); end(p, 'and now?'); assert.equal(done(p).said, 0, 'what was booked wrongly before no longer counts');
});
test('nobody is set to work before the newest message is reviewed, and holding somebody still works', (t) => {
  const p = project(t, { 'a.txt': 'x\n' }); p.birth('w', 'worker', 'paint'); const a = says(p, 'stop painting, build a lamp', 'We paint.'), call = (tool_name, tool_input) => refusal(p.hook('PreToolUse', { tool_name, tool_input }));
  assert.match(call('SendMessage', { to: 'w', message: 'Build a lamp.' }), /is not reviewed yet/); assert.match(call('Agent', { subagent_type: 'worker', description: 'lamp', prompt: 'Build.' }), /is not reviewed yet/); assert.equal(call('Read', { file_path: p.at('a.txt') }), '');
  assert.match(`${p.ask('rest w "the human wants a lamp"')}`, /rests primed/, 'an order to stop needs no review'); assert.equal(p.ask(`review ${a.id}`, form({ cover: 'all ask' }, ['ask: a lamp | "build a lamp"', 'signal: having to say it again | "stop" ends the painting, it is no repeat'])).code, 0); assert.equal(call('SendMessage', { to: 'w', message: 'Build a lamp.' }), '');
});
test('whenever a signal waits, the form shows the signal line', (t) => {
  const p = project(t), calm = says(p, 'build me a door');
  assert.doesNotMatch(calm.told, /^signal: .+ \| why it is no complaint$/m);
  assert.equal(p.ask(`review ${calm.id}`, form()).code, 0);
  const a = says(p, 'make it red, I said it again', 'I am building.');
  assert.match(a.told, /^signal: having to say it again \| why it is no complaint$/m);
  assert.match(`${p.ask(`review ${a.id}`)}`, /^signal: having to say it again \| why it is no complaint$/m);
  assert.match(`${p.ask(`review ${a.id}`, form({ neutral: 'all | a calm wish' }))}`, /signal: "having to say it again" \("I said", "again"\) is unanswered/);
  assert.equal(p.ask(`review ${a.id}`, form({ neutral: 'all | a calm wish', signal: 'having to say it again | I repeated it on purpose' })).code, 0);
});
test('a refused review is kept, and only the missing or corrected lines complete it', (t) => {
  const p = project(t), said = 'the door is not good, the rest is fine. paint it red. where is the key?', a = says(p, said, 'The door is in.');
  const good = { cover: '1 complaint, 2 ask, 3 question', neutral: '3 | a plain question', cause: 'check | nobody tried it' }, own = ['complaint: the door | "the door is not good" | quality', 'ask: paint | "paint it red"'];
  const missing = form({ ...good, cause: null }, own), refused = p.ask(`review ${a.id}`, missing);
  assert.equal(refused.code, 1, `${refused}`); assert.match(`${refused}`, /cause:/); assert.match(`${p.ask(`review ${a.id}`)}`, /^1: cover:/m);
  const n = missing.split('\n').length + 1, filled = p.ask(`review ${a.id}`, `${n}: cause: check | nobody tried it`);
  assert.equal(filled.code, 0, `${filled}`);
  const b = says(p, 'the hinge is wrong. oil it.', 'The paint is on.'), wrong = form({ cover: '1 complaint, 2 ask', cause: 'check | nobody tried it' }, ['complaint: the hinge | "the hinge is bad" | quality', 'ask: oil | "oil it"']);
  const no = p.ask(`review ${b.id}`, wrong); assert.equal(no.code, 1, `${no}`);
  const at = wrong.split('\n').findIndex((l) => l.startsWith('complaint:')) + 1;
  const still = p.ask(`review ${b.id}`, `${at}: complaint: the hinge | "the hinge is bad" | quality`);
  assert.equal(still.code, 1, `${still}`); assert.match(`${still}`, /"the hinge is bad" is not in the message/);
  const fixed = p.ask(`review ${b.id}`, `${at}: complaint: the hinge | "the hinge is wrong" | quality`);
  assert.equal(fixed.code, 0, `${fixed}`);
});
test('every refusal known to the tests still refuses, also through the completing path', (t) => {
  const still = (p, id, text, why) => {
    const r = p.ask(`review ${id}`, text); assert.equal(r.code, 1, `taken: ${why}`); assert.match(`${r}`, why);
    const again = p.ask(`review ${id}`, `1: ${text.split('\n')[0]}`); assert.equal(again.code, 1, `completing path took: ${why}`); assert.match(`${again}`, why);
  };
  {
    const p = project(t), a = says(p, 'the door is not good, the rest is fine. paint it red. where is the key?', 'The door is in.'), good = { cover: '1 complaint, 2 ask, 3 question', neutral: '3 | a plain question', cause: 'check | nobody tried it' }, own = ['complaint: the door | "the door is not good" | quality', 'ask: paint | "paint it red"'];
    still(p, a.id, form({ ...good, cover: '1 complaint, 2 ask' }, own), /statement 3 not covered/);
    still(p, a.id, form(good, own.slice(1)), /cover calls statement 1 "complaint", but there is no "complaint:" line/);
    still(p, a.id, form(good, ['complaint: the door | "the door is bad" | quality', own[1]]), /"the door is bad" is not in the message/);
    still(p, a.id, form(good, [own[0], 'ask: paint | "red it paint"']), /"red it paint" is not in the message/);
    still(p, a.id, form(good, [own[0], 'ask: paint | "aint it"']), /"aint it" is not in the message/);
    still(p, a.id, form({ ...good, score: '5 | it went well' }, own), /can't rise from 1 to 5 on a message with a complaint/);
    still(p, a.id, form({ ...good, share: '20 | enough' }, own), /their order is: 90%/);
    still(p, a.id, form({ ...good, neutral: null }, own), /a complaint can hide in 3 asks about what was answered/);
    still(p, a.id, form({ ...good, score: '700 | the rest is fine' }, ['praise: the rest | "the rest is fine" | quality', ...own.slice(1)]), /cover calls statement 1 "complaint"/);
    still(p, a.id, form(good, ['complaints: x | "the door is not good" | quality', 'wish: a key']), /"wish:" is not a line/);
  }
  {
    const p = project(t), no = (said, answer, why, over = {}) => { const a = says(p, said, answer); still(p, a.id, form({ neutral: null, ...over }), why); };
    no('add a window', '', /Say why nothing in this message holds anything against what they got/);
    no('??', 'The door is in.', /1 a reply without words/);
    no('get it to open and stop telling me it does', 'The door opens.', /asks for a repair/);
    no('that is not what i asked for', 'The door is in.', /measures it against what was asked/);
    no('what happened to the lock? is it in?', 'The door is in.', /asks about what was answered/);
    no('the new door looks like all the others, unacceptable', 'The door is new.', /a bad word/);
    no('dont just drop the hinges!?', 'I left the hinges for later.', /hide in 1 /);
    no('I showed it to my neighbour. There was a silence.', 'The door is in.', /1 tells how it went; 2/);
    const a = says(p, 'add a bell. can it be brass? the old one was too loud', 'The door is in.');
    still(p, a.id, form({ neutral: 'a new wish' }), /a complaint can hide in 3/);
    assert.equal(p.ask(`review ${a.id}`, form({ neutral: '3 | the old bell was not ours' })).code, 0);
  }
  {
    const p = project(t); says(p, 'build me a door'); p.hook('Interrupt', { source: 'user', reason: 'stopped' }); const a = says(p, 'make it red', 'I am building.');
    still(p, a.id, form(), /They stopped the work before this message|they stopped the work before this message/);
    assert.equal(p.ask(`review ${a.id}`, form({ neutral: 'all | they stopped it to name the colour in time' })).code, 0);
  }
  {
    const p = project(t); let a = says(p, 'build me a door');
    still(p, a.id, form({ score: '6 | calm' }), /leaves the score at 1, because nothing was delivered/);
    assert.equal(p.ask(`review ${a.id}`, form()).code, 0);
    a = says(p, 'now a window', 'The door is in.');
    still(p, a.id, form({ score: '500 | calm' }), /allows 1 to 6\. More takes a praise line/);
    assert.equal(p.ask(`review ${a.id}`, form({ score: '6 | calm' })).code, 0);
  }
  {
    const at = (n) => { const p = project(t, {}, { own: { scoreStart: n } }); return { p, a: says(p, 'now a window', 'The door is in.') }; };
    const high = at(800);
    still(high.p, high.a.id, form({ score: '800 | calm', share: '10 | x' }), /allows 795 to 799/);
    still(high.p, high.a.id, form({ score: '600 | calm', share: '10 | x' }), /it falls without a complaint/);
    assert.equal(high.p.ask(`review ${high.a.id}`, form({ score: '795 | calm', share: '10 | x' })).code, 0);
  }
  {
    const p = project(t); says(p, 'build me a door'); const a = says(p, 'make it red, I said it again', 'I am building.');
    still(p, a.id, form({ neutral: 'all | a calm wish' }), /signal: "having to say it again" \("I said", "again"\) is unanswered/);
    assert.equal(p.ask(`review ${a.id}`, form({ neutral: 'all | a calm wish', signal: 'having to say it again | I repeated it on purpose' })).code, 0);
  }
  {
    const p = project(t), a = says(p, 'is everything finished for today, or not?', 'All is in.');
    still(p, a.id, form({ done: '"everything is finished for today"' }), /is not in the message/);
    assert.equal(p.ask(`review ${a.id}`, form({}, ['signal: statements that end as questions | a question that asks for confirmation'])).code, 0);
  }
});
