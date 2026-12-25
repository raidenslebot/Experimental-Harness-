// A mind that is not the lead gets nothing from the human's system when it starts: no greeting, no voice, no carried record, no scan of what was said.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { start } from '../run/systems/human.mjs';
import { seen } from '../run/memo.mjs';

test('a mind that is not the lead gets nothing from the human system at its start', async () => {
  const session = `not-lead-${process.pid}-${Date.now()}`, file = seen(session, 'scan');
  const e = { main: false, own: true, session_id: session, source: 'startup', transcript_path: '', caller: '', notes: [] };
  try {
    await start(e);
    assert.deepEqual(e.notes, []);
    assert.equal(fs.existsSync(file), false, 'the scan of what was said must not run for a mind that is not the lead');
  } finally { fs.rmSync(file, { force: true }); }
});
