// When the harness cannot be checked, the tools that could change something are refused: at least everything the living guard refuses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acts } from '../run/blind.mjs';

const pre = (tool_name) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input: { command: 'ls' } });

test('blind: every tool the living guard refuses is refused here too', () => {
  for (const tool of ['LSP', 'BashOutput', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'SubagentHandback', 'a tool nobody knows yet', 'Edit', 'Bash', 'PowerShell'])
    assert.equal(acts(pre(tool)), true, tool);
});

test('blind: the tools that only look stay open', () => {
  for (const tool of ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch', 'Skill', 'ToolSearch', 'TodoRead', 'TodoWrite', 'TaskGet', 'TaskList', 'TaskCreate', 'TaskUpdate', 'TaskOutput', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode', 'mcp__h__h'])
    assert.equal(acts(pre(tool)), false, tool);
});

test('blind: the harness itself, its own commands, go through, as the living guard lets them, so a fault cannot lock everybody out', () => {
  const own = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'node .harness/h.mjs doctor' } };
  assert.equal(acts(own), false);
  assert.equal(acts({ ...own, tool_input: { command: 'node other.mjs' } }), true);
});
