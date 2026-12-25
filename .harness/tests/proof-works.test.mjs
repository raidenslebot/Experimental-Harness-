// The proof says "works" for the events check only when steps really passed through the harness. A chat in which the harness
// heard something at a session start, but no step of the run passed through it, is seen, not working.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROOF = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'proof.mjs');
for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PID', 'HARNESS_CALLER']) delete process.env[k];

// A project whose settings wire every event to the harness, and one chat with the given records.
function eventsCheck(records) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-works-'));
  try {
    const root = path.join(base, 'project'), user = path.join(base, 'user');
    fs.mkdirSync(path.join(root, '.harness', 'state'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
    const hook = { type: 'command', command: 'node .harness/h.mjs event' };
    const events = ['SessionStart', 'PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'SubagentStart', 'SubagentStop', 'Stop'];
    fs.writeFileSync(path.join(root, '.claude', 'settings.json'), JSON.stringify({ hooks: Object.fromEntries(events.map((ev) => [ev, [{ matcher: '', hooks: [hook] }]])) }));
    fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { h: { command: 'node' } } }));
    const dir = path.join(user, 'projects', root.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.jsonl'), records(root, (ms) => new Date(Date.now() - ms).toISOString()).map((l) => JSON.stringify(l)).join('\n') + '\n');
    const out = execFileSync(process.execPath, [PROOF, root], { env: { ...process.env, CLAUDE_CONFIG_DIR: user }, encoding: 'utf8', timeout: 60000 });
    const check = JSON.parse(out).checks.find((c) => c.id === 'events');
    assert.ok(check, 'the events check is in the report');
    return check;
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

const step = (cwd, at) => [
  { type: 'assistant', timestamp: at(60000), cwd, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'echo hi' } }] } },
  { type: 'user', timestamp: at(59000), cwd, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'hi' }] } },
];

test('events check is not works when no step passed through the harness', () => {
  const check = eventsCheck((cwd, at) => [
    ...step(cwd, at),
    { type: 'attachment', timestamp: at(30000), cwd, attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: 'node .harness/h.mjs event' } },
  ]);
  assert.notEqual(check.state, 'works', check.line);
  assert.equal(check.state, 'quiet', check.line);
});

test('events check is works when a step passed through the harness', () => {
  const check = eventsCheck((cwd, at) => [
    ...step(cwd, at),
    { type: 'attachment', timestamp: at(60500), cwd, attachment: { type: 'hook_success', hookEvent: 'PreToolUse', toolUseID: 'tu1', command: 'node .harness/h.mjs event' } },
  ]);
  assert.equal(check.state, 'works', check.line);
});
