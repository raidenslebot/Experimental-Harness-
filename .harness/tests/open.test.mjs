// A conversation that was open before the harness came is led without being closed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

const kinds = (p) => [...new Set(Object.values(JSON.parse(p.read('.claude/settings.json')).hooks).flat().flatMap((g) => g.hooks).map((h) => h.type))].sort().join();
const says = (p, session_id, prompt) => p.hook('UserPromptSubmit', { session_id, prompt }), starts = (p, session_id, source) => p.hook('SessionStart', { session_id, source });

test('an open conversation is reached by commands until it was opened again', (t) => {
  const p = project(t); p.h(['repair']); assert.equal(kinds(p), 'command,mcp_tool');
  says(p, 'old', 'go on'); assert.equal(kinds(p), 'command', 'its first message switches every event');
  starts(p, 'new', 'startup'); says(p, 'new', 'hello'); assert.equal(kinds(p), 'command', 'a new one beside it changes nothing for the old one');
  starts(p, 'old', 'compact'); assert.equal(kinds(p), 'command', 'condensing starts no new process');
  starts(p, 'old', 'resume'); says(p, 'old', 'go on'); assert.equal(kinds(p), 'command,mcp_tool', 'opened again, the running process answers');
});
test('where nobody was there before, nothing is switched', (t) => {
  const p = project(t); p.h(['repair']); starts(p, 'a', 'startup'); says(p, 'a', 'hello'); starts(p, 'b', 'clear'); says(p, 'b', 'more');
  assert.equal(kinds(p), 'command,mcp_tool');
});
