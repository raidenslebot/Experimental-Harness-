// The way out: it has to work when nothing else does, leave everybody else's settings alone, and come back whole.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const settings = (p) => JSON.parse(p.read('.claude/settings.json')), hooks = (p) => JSON.stringify(settings(p).hooks);
const said = (p, prompt, extra = {}) => { const r = spawnSync('node', [p.at('.harness/off.mjs'), 'said'], { cwd: p.dir, env: { ...process.env, ...p.env }, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt, ...extra }), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout) : null; };
const others = { permissions: { allow: ['Bash(ls)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'theirs.sh' }] }] } };

test('off takes only the harness out, and on brings all of it back', (t) => {
  const p = project(t, { '.claude/settings.json': JSON.stringify(others), '.mcp.json': '{"mcpServers":{"mine":{"command":"x"}}}' }, { own: { settings: { hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node .harness/adapters/local-x/part.mjs' }] }] } } } });
  p.h(['repair']); const before = p.read('.claude/settings.json');
  assert.match(before, /theirs\.sh/); assert.match(before, /part\.mjs/); assert.ok(fs.existsSync(p.at('.claude/skills/harness-force')));
  const r = said(p, 'Harness off'); assert.equal(r.decision, 'block'); assert.match(r.reason, /is off/);
  assert.match(hooks(p), /theirs\.sh/); assert.doesNotMatch(hooks(p), /h\.mjs|"server":"h"|part\.mjs/); assert.match(hooks(p), /off\.mjs/, 'somebody still listens for "harness on"');
  assert.equal(settings(p).outputStyle, undefined); assert.deepEqual(settings(p).permissions.allow.includes('Bash(ls)'), true);
  assert.deepEqual(Object.keys(JSON.parse(p.read('.mcp.json')).mcpServers), ['mine']); assert.ok(!fs.existsSync(p.at('.claude/skills/harness-force')));
  assert.match(`${p.h(['repair'])}`, /switched off/, 'nothing brings it back by itself'); assert.doesNotMatch(hooks(p), /"server":"h"/);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }), null, 'a conversation that still asks gets no answer');
  assert.match(said(p, 'harness on!').reason, /is on/); assert.equal(p.read('.claude/settings.json'), before); assert.ok(fs.existsSync(p.at('.claude/skills/harness-force')));
  p.h(['repair']); assert.equal(p.read('.claude/settings.json'), before, 'writing it again adds nothing');
});
test('off works when the harness itself is broken, and on says so and stays off', (t) => {
  const p = project(t, {}); p.h(['repair']);
  p.put('.harness/run/main.mjs', 'const broken = ;');
  assert.match(said(p, 'harness off').reason, /is off/); assert.doesNotMatch(hooks(p), /h\.mjs/);
  assert.match(said(p, 'harness on').reason, /stays off/); assert.doesNotMatch(hooks(p), /h\.mjs/);
});
test('only these words switch it, and they are neither recorded nor reviewed', (t) => {
  const p = project(t, {}); p.h(['repair']);
  for (const w of ['turn the harness off when you are done', 'harness', 'harness off and go on', 'is the harness working?', '/goal clear']) assert.equal(said(p, w), null, w);
  assert.equal(said(p, 'harness off', { agent_id: 'a1' }), null, 'only the human');
  for (const command of ['node .harness/off.mjs', 'cmd /c .harness\\off.cmd', 'cat x; node .harness/off.mjs on']) assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command } })), /belongs to the human/, command);
  assert.equal(p.hook('UserPromptSubmit', { session_id: 's', prompt: 'harness working?' }), null);
  assert.match(said(p, 'harness working?').reason, /own records/);
});
test('off or taken out, the work in the background stays undone and leaves nothing behind', (t) => {
  const p = project(t, {}); p.h(['repair']); p.h(['background']);
  assert.deepEqual(fs.existsSync(p.at('.harness/state/background')) ? fs.readdirSync(p.at('.harness/state/background')) : [], [], 'no mark left');
  p.run('node', ['.harness/off.mjs', 'off']); fs.rmSync(p.at('.harness/state/index'), { recursive: true, force: true }); const before = fs.readdirSync(p.at('.harness/state')).sort();
  p.h(['background']); assert.deepEqual(fs.readdirSync(p.at('.harness/state')).sort(), before);
});
test('whatever of the settings is damaged, off counts at once, says what is left, and takes it out when asked again', (t) => {
  const p = project(t, { '.claude/settings.json': JSON.stringify(others), '.mcp.json': '{"mcpServers":{"mine":{"command":"x"}}}' }), passes = (why) => assert.equal(`${p.h(['hook'], JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }))}`, '', why);
  p.h(['repair']); const servers = p.read('.mcp.json'), whole = p.read('.claude/settings.json');
  p.put('.mcp.json', servers.slice(0, 40)); assert.match(said(p, 'harness off').reason, /is off.*\.mcp\.json.*can't be read/s);
  assert.doesNotMatch(hooks(p), /h\.mjs/, 'the rest is taken out all the same'); passes('and what still asks is let through');
  p.put('.mcp.json', servers); assert.match(said(p, 'harness off').reason, /is off\./); assert.deepEqual(Object.keys(JSON.parse(p.read('.mcp.json')).mcpServers), ['mine']);
  assert.match(said(p, 'harness off').reason, /off already/); assert.match(said(p, 'harness on').reason, /is on/); assert.equal(p.read('.claude/settings.json'), whole);
  p.put('.claude/settings.json', `${whole.slice(0, 200)}`); assert.match(said(p, 'harness off').reason, /is off.*settings\.json.*can't be read/s); passes('no settings, no harness'); assert.equal(p.read('.claude/settings.json'), whole.slice(0, 200), 'what nobody can read is left to the human');
});
