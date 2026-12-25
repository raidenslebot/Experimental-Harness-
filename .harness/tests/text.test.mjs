// A count that nobody has is shown as unknown, never as 0 (the improve command crashed on it before).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plural } from '../core/text.mjs';

test('plural shows a missing count as unknown and keeps known counts', () => {
  assert.equal(plural(undefined, 'mind'), 'unknown minds');
  assert.equal(plural(null, 'mind'), 'unknown minds');
  assert.equal(plural(0, 'mind'), '0 minds');
  assert.equal(plural(1, 'mind'), '1 mind');
  assert.equal(plural(1200, 'mind'), '1,200 minds');
});
