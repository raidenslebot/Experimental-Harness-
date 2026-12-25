// What an answer hands back to the human: a warning that quotes the sentence, never a refusal. Quoted text, code and reports of what
// somebody else asked are no hits; a step that costs, reaches outside or cannot be undone may be asked about.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hands } from '../human/hands.mjs';
import { project } from './helper.mjs';

const hit = (text) => hands(text).map((h) => h.sentence);

test('a sentence that hands a step back to the human is caught, and quoted as it stands', () => {
  assert.deepEqual(hit('The branch is ready. Shall I merge it into the main line?'), ['Shall I merge it into the main line?']);
  assert.deepEqual(hit('The fix is in. Do you want me to also clean up the old worktree?'), ['Do you want me to also clean up the old worktree?']);
  assert.deepEqual(hit('Tests pass. Tell me if you want the panel changed too.'), ['Tell me if you want the panel changed too.']);
  assert.deepEqual(hit('Done here. Come back to this when you\'re here and click Approve in the panel.'), ['Come back to this when you\'re here and click Approve in the panel.']);
  assert.deepEqual(hit('The draft is written. Waiting for your word before I continue.'), ['Waiting for your word before I continue.']);
  assert.deepEqual(hit('Two options exist. Would you prefer the short version or the long one?'), ['Would you prefer the short version or the long one?']);
  assert.deepEqual(hit('Done. Please confirm and I will carry on.'), ['Please confirm and I will carry on.']);
  assert.deepEqual(hit('The check is done. Which one do you prefer?'), ['Which one do you prefer?']);
  assert.deepEqual(hit('The text is ready. Reply yes to go on.'), ['Reply yes to go on.']);
});

test('ordinary sentences are no hits', () => {
  assert.deepEqual(hit('Pushed nothing; the branch answer-line is at the commit I made.'), []);
  assert.deepEqual(hit('The hook confirms the warning, and the test counts are printed below.'), []);
  assert.deepEqual(hit('Click events are not in the list of checked sentences.'), []);
  assert.deepEqual(hit('I did not touch the parent folder, and I will report the commit id when the run finishes.'), []);
  assert.deepEqual(hit('Nothing needs your approval; the step is finished.'), []);
  assert.deepEqual(hit('The worker decided to split the file into two modules because it was long.'), []);
  assert.deepEqual(hit('The reviewer will tell the team which sentences were caught.'), []);
  assert.deepEqual(hit('All tests pass: 40 of 40 with the clean environment.'), []);
});

test('quoted text, code and reports of what somebody else asked are no hits', () => {
  assert.deepEqual(hit('The reviewer asked, "shall I merge this into main?" and I left it alone.'), []);
  assert.deepEqual(hit('The reviewer asked whether I should keep the old rule. I kept it.'), []);
  assert.deepEqual(hit('The log line reads "when you\'re here, click Approve" and it is only a test string.'), []);
  assert.deepEqual(hit('Stored text:\n```\nShall I merge it? Tell me if you want more.\n```\nThat was all.'), []);
  assert.deepEqual(hit('The draft says `tell me if` in one place.'), []);
  assert.deepEqual(hit('> Shall I merge this?\nThe quote above is from the review.'), []);
});

test('a step that costs, reaches outside or cannot be undone may be asked about', () => {
  assert.deepEqual(hit('The branch is clean. Shall I push it to the remote?'), []);
  assert.deepEqual(hit('The text is ready. Shall I send it to the public list?'), []);
  assert.deepEqual(hit('The draft is ready. Shall I pay for the extra hosting?'), []);
});

test('a hit in the answer is a warning that quotes the sentence, not a refusal', (t) => {
  const p = project(t, {});
  const out = p.hook('Stop', { last_assistant_message: 'The fix is in. Shall I merge it into the main line?' });
  assert.notEqual(out?.decision, 'block', 'a hit never refuses the end of a turn');
  assert.match(out?.systemMessage || '', /Shall I merge it into the main line\?/, 'the warning quotes the sentence');
  const clean = p.hook('Stop', { last_assistant_message: 'The fix is in and the tests pass.' });
  assert.doesNotMatch(clean?.systemMessage || '', /hands a step back/, 'an ordinary answer gets no warning');
});
