// The lead's watch says when a five-hour limit was reset, with the time it reset and who may go on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetNotice } from '../lead/minds.mjs';

test('a reset of the five-hour limit is said with its time and who may go on', () => {
  const text = resetNotice({ fresh: true, l: { resets: Date.parse('2026-12-25T18:00:00Z') } });
  assert.match(text, /^The 5-hour limit was reset at .+\. Everybody who rests primed may go on\.$/);
});
