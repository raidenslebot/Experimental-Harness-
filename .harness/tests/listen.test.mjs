// How well the harness listens, counted on invented messages of many kinds of people: tests/said.jsonl. "unseen" marks those
// that nobody looked at while the cues were chosen, so they tell what to expect from somebody new.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { readLines } from '../core/util.mjs';
import { against } from '../human/against.mjs';
import { saysDone } from '../human/done.mjs';
import { ownWords, statements } from '../human/signals.mjs';

const all = readLines(path.join(import.meta.dirname, 'said.jsonl')).map((x) => ({ ...x, st: statements(ownWords(x.said).text) })), share = (rows, fits) => rows.filter(fits).length / rows.length;
const twice = (x) => against(x.st, x.after).length > 0, done = (x) => x.st.some((s) => saysDone(s, x.after)), complains = (x) => /complaint|mixed/.test(x.is);
test('most complaints are pointed out by themselves, and most calm messages are left alone', (t) => {
  const got = { complaints: share(all.filter(complains), twice), unseen: share(all.filter((x) => x.unseen && complains(x)), twice), calm: share(all.filter((x) => x.is === 'neutral'), twice), praise: share(all.filter((x) => x.is === 'praise'), twice) };
  t.diagnostic(`looked at twice: ${Object.entries(got).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ')}`);
  assert.ok(got.complaints >= 0.9, 'complaints'); assert.ok(got.unseen >= 0.8, 'complaints nobody chose the cues for'); assert.ok(got.calm <= 0.45, 'calm messages'); assert.ok(got.praise <= 0.55, 'praise');
});
test('"everybody is done" is never heard where nobody said it', () => {
  assert.deepEqual(all.filter((x) => !x.done && done(x)).map((x) => x.said), []); assert.ok(share(all.filter((x) => x.done), done) >= 0.85);
});
test('kinds of complaints that sound like a question, an order or a remark', () => {
  const ids = (said, after = 'The door is in and works.') => against(statements(ownWords(said).text), after).map((x) => x.id);
  for (const said of ['???', '...', 'huh?', 'fix it', 'put the old door back', 'the door should open', 'and the lock?', 'why is there a hole', 'it’s nice but it squeaks', 'I said oak', 'never mind, i did it myself', 'you said an hour, three hours ago', 'My mother asked me where the door was.']) assert.ok(ids(said).length, said);
  for (const said of ['now a window, please', 'love it', '🔥', 'thanks!', 'Nothing wrong with it.', 'could you also paint it?', 'go on']) assert.deepEqual(ids(said), [], said);
  for (const said of ['oak', 'the second one', 'no', 'red, and not too dark']) assert.deepEqual(ids(said, 'Which door do you want?'), [], `${said}: an answer to a question`);
  assert.deepEqual(ids('a customer writes: "your door is broken and ugly, fix it"', ''), [], 'somebody else\'s words'); assert.ok(ids('"works"? it does not even close').includes('brings back what was said'), 'our own words held up');
});
