// What the harness writes for the app, next to what a project already has.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const json = (p, f) => JSON.parse(p.read(f));
const OWN = {
  '.claude/settings.json': JSON.stringify({ model: 'opus', outputStyle: 'Mine', env: { A: '1' }, permissions: { allow: ['Bash(npm test)'], deny: ['WebFetch'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'own.sh' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'look.sh' }] }] } }),
  '.claude/settings.local.json': '{ "enabledPlugins": { "x": false } }',
  '.claude/agents/worker.md': '---\nname: worker\ndescription: Mine.\n---\nMine.\n',
  '.claude/agents/painter.md': '---\nname: painter\ndescription: Mine.\n---\nMine.\n',
  '.claude/skills/own/SKILL.md': '---\nname: own\ndescription: Mine.\n---\nMine.\n',
  '.mcp.json': JSON.stringify({ mcpServers: { other: { command: 'other' } } }),
};

test('a project that has its own settings, roles, skills and servers keeps all of them', (t) => {
  const p = project(t, OWN), r = p.h(['repair']), s = json(p, '.claude/settings.json');
  assert.equal(r.code, 0, `${r}`);
  assert.equal(s.model, 'opus'); assert.equal(s.env.A, '1'); assert.equal(s.env.CLAUDE_CODE_FORK_SUBAGENT, '1');
  assert.deepEqual(s.permissions, { allow: ['Bash(npm test)', 'mcp__h__h'], deny: ['WebFetch'] });
  assert.equal(s.outputStyle, 'harness', 'the orders of tier 1 lead');
  assert.deepEqual(s.hooks.Stop.map((g) => g.hooks[0].command || g.hooks[0].server), ['own.sh', 'h', 'node']);
  assert.equal(s.hooks.PreToolUse[0].matcher, 'Bash');
  for (const f of ['.claude/settings.local.json', '.claude/agents/painter.md', '.claude/skills/own/SKILL.md', '.claude/agents/worker.md']) assert.equal(p.read(f), OWN[f], f);
  assert.match(`${r}`, /Left alone, because the project has its own: agents\/worker\.md/);
  assert.match(`${p.h(['doctor'])}`, /has its own agents\/worker\.md, so the harness's part of that name is missing/);
  assert.deepEqual(Object.keys(json(p, '.mcp.json').mcpServers), ['other', 'h']);
  assert.match(p.read('.claude/agents/manager.md'), /^model: sonnet$/m); assert.match(p.read('.claude/agents/manager.md'), /^autoCompactWindow: 150000$/m);
  assert.match(p.read('.claude/output-styles/harness.md'), /^---\nname: harness/);
});
test('writing again changes nothing, and what the harness no longer wants disappears without a trace', (t) => {
  const p = project(t, OWN, { own: { off: ['NotebookEdit'], orders: { main: 'Speak in rhymes.' } } });
  p.put('.harness/host/roles/extra.md', '---\nname: extra\ndescription: One more.\n---\nHello.\n'); p.put('.harness/host/skills/extra/SKILL.md', '---\nname: extra\ndescription: One more.\n---\nHello.\n');
  p.h(['repair']);
  const all = () => Object.fromEntries(fs.readdirSync(p.at('.claude'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [`${e.parentPath}/${e.name}`, fs.readFileSync(`${e.parentPath}/${e.name}`, 'utf8')])), first = all(), mcp = p.read('.mcp.json');
  assert.ok(p.exists('.claude/agents/extra.md')); assert.match(p.read('.claude/output-styles/harness.md'), /Speak in rhymes/);
  assert.deepEqual(json(p, '.claude/settings.json').permissions.deny, ['WebFetch', 'NotebookEdit']);
  const again = p.h(['repair']);
  assert.doesNotMatch(`${again}`, /new or changed/); assert.deepEqual(all(), first); assert.equal(p.read('.mcp.json'), mcp);
  // The next version has neither the role nor the skill, and the project wants its tool back.
  fs.rmSync(p.at('.harness/host/roles/extra.md')); fs.rmSync(p.at('.harness/host/skills/extra'), { recursive: true });
  p.put('.harness/project.json', JSON.stringify({ name: 'Test', harness: 'Test Harness', goals: 'Pass.' }));
  assert.equal(p.ask('values set', 'compact.main = 150000 | measured').code, 0);
  assert.equal(p.exists('.claude/agents/extra.md'), false); assert.equal(p.exists('.claude/skills/extra'), false, 'not even an empty folder stays');
  assert.deepEqual(json(p, '.claude/settings.json').permissions, { allow: ['Bash(npm test)', 'mcp__h__h'], deny: ['WebFetch'] });
  assert.equal(json(p, '.claude/settings.json').autoCompactWindow, 150000); assert.equal(json(p, '.claude/settings.json').hooks.Stop.length, 3);
  for (const f of ['.claude/agents/painter.md', '.claude/skills/own/SKILL.md', '.claude/settings.local.json']) assert.equal(p.read(f), OWN[f], f);
});
test('files the harness writes are not edited by hand, and if it happens, nothing is lost', (t) => {
  const p = project(t); p.h(['repair']);
  for (const f of ['.claude/settings.json', '.claude/agents/worker.md', '.claude/skills/solve/SKILL.md', '.claude/skills/harness-force/hooks/register.js', '.claude/output-styles/harness.md']) assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at(f) } })), /The harness writes this file/, f);
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('.claude/skills/own/SKILL.md') } })), '');
  fs.appendFileSync(p.at('.claude/agents/worker.md'), 'By hand.\n');
  assert.match(`${p.h(['repair'])}`, /Changed by hand and written again: agents\/worker\.md/);
  assert.doesNotMatch(p.read('.claude/agents/worker.md'), /By hand/); assert.match(p.read('.harness/state/changed/agents/worker.md'), /By hand/);
});
test('the check of the installation names what is missing, and one command brings it back', (t) => {
  const p = project(t);
  assert.match(`${p.h(['doctor'])}`, /Not wired in \.claude\/settings\.json: SessionStart/);
  assert.equal(p.h(['repair']).code, 0); p.h(['index']);
  assert.doesNotMatch(`${p.h(['doctor'])}`, /Not wired|undecided|no index|not in \.mcp\.json/);
  p.put('.claude/settings.local.json', '{"disableAllHooks":true}');
  assert.match(`${p.h(['doctor'])}`, /disableAllHooks is on in \.claude\/settings\.local\.json/);
});
