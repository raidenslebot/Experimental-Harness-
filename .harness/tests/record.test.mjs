// What the human said is recorded word for word and once, however it gets here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

const rows = (p, f) => p.read(f).split('\n').filter(Boolean).map((l) => JSON.parse(l));
test('the same words said again are a message of their own, the same message twice is not', (t) => {
  const p = project(t, { 'old.jsonl': ['10:00', '11:00', '12:00'].map((h, i) => JSON.stringify({ at: `2026-01-01T${h}:00Z`, text: i < 2 ? 'go on' : 'build it' })).join('\n') });
  assert.match(`${p.ask('human import old.jsonl')}`, /^3 messages recorded, 0 known already/); assert.match(`${p.ask('human import old.jsonl')}`, /^0 messages recorded, 3 known already/);
  p.hook('UserPromptSubmit', { prompt: 'go on' }); assert.equal(rows(p, '.harness/ledger/human/messages.jsonl').length, 4);
  p.put('again.jsonl', `${JSON.stringify({ at: new Date(Date.now() - 3000).toISOString(), text: 'go on' })}\n`);
  assert.match(`${p.ask('human import again.jsonl')}`, /^0 messages recorded, 1 known already/, 'the app notes a message seconds before or after the harness does');
});
