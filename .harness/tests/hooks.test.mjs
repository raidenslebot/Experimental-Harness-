import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asked, context, project, refusal, result, step } from './helper.mjs';

const REVIEW = 'cover: 1 ask\ncore: a faster tool\nintent: they want it done\nask: make it faster | "Please make the tool faster"\nbias: might be impatience\nscore: 1 | a new request, neutral, nothing delivered yet\nshare: 95 | below 200\nnext: work: find the slow part';
const long = (n) => Array.from({ length: n }, (_, i) => `export function part${i}(a, b) {\n  return a + b + ${i};\n}`).join('\n');

test('a session starts with the role, the open work and what is undecided', (t) => {
  const p = project(t);
  p.put('.claude/harness/ledger/NOW.md', 'Halfway through the parser. Next: strings.\n');
  const text = context(p.hook('SessionStart', { source: 'startup' }));
  assert.match(text, /Tier 1/); assert.match(text, /Next: strings/);
  assert.match(context(project(t, {}, { values: {} }).hook('SessionStart', { source: 'startup' })), /values undecided/);
  assert.equal(p.errors(), '');
});
test('a message is recorded and reviewed before any other work', (t) => {
  const p = project(t);
  const text = context(p.hook('UserPromptSubmit', { prompt: 'Please make the tool faster' })), id = /M-[0-9a-z]{4}/.exec(text)[0];
  assert.match(text, /cover:/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } })), new RegExp(id));
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'worker', prompt: 'x' } })), new RegExp(id));
  assert.equal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('.claude/rules/harness.md') } }), null, 'looking things up is allowed');
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: `node .claude/h.mjs review ${id} <<'EOF'\n${REVIEW}\nEOF` } }), null);
  const saved = p.h(['review', id], REVIEW);
  assert.equal(saved.code, 0, `${saved}`);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), null);
  const again = context(p.hook('UserPromptSubmit', { prompt: 'And add a log.' }));
  assert.doesNotMatch(again, /cover: 1-2 ask/, 'the form comes once per context');
  p.hook('SessionStart', { source: 'compact' });
  assert.match(context(p.hook('UserPromptSubmit', { prompt: 'And a third thing.' })), /cover: 1-2 ask/, 'and again after a compaction');
});
test('turns that no user wrote are not reviewed', (t) => {
  const p = project(t);
  for (const prompt of ['<task-notification>\n<task-id>a</task-id>\n</task-notification>', '<designer>Try the index on Rust.</designer>', '/compact']) p.hook('UserPromptSubmit', { prompt });
  assert.equal(p.exists('.claude/harness/ledger/tier0/messages.jsonl'), false);
});
test('a wrong path is answered with the real one, a large file with its outline first', (t) => {
  const p = project(t, { 'src/engine/parser.js': long(60) });
  p.h(['index']);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('src/parser.js') } })), /src\/engine\/parser\.js/);
  const read = { tool_name: 'Read', tool_input: { file_path: p.at('src/engine/parser.js') } };
  assert.match(refusal(p.hook('PreToolUse', read)), /part59/);
  assert.equal(p.hook('PreToolUse', read), null, 'asking again reads it all');
  assert.equal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { ...read.tool_input, offset: 1, limit: 20 }, agent_id: 'a1', agent_type: 'worker' }), null);
  assert.match(context(p.hook('PostToolUseFailure', { tool_name: 'Bash', tool_input: { command: 'cat src/parser.js' }, error: 'Exit code 1\ncat: src/parser.js: No such file or directory' })), /src\/engine\/parser\.js/);
});
test('a brief that names things that do not exist goes back', (t) => {
  const p = project(t, { 'src/engine/parser.js': long(3) });
  p.h(['index']);
  const start = (prompt) => p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'worker', prompt } });
  assert.match(refusal(start('Fix the bug in `src/engin/parser.js:3`.')), /src\/engine\/parser\.js/);
  assert.equal(refusal(start('Fix the bug in `src/engine/parser.js:3`.')), '');
  assert.equal(refusal(start('Create `src/engine/lexer.js`.')), '');
});
test('an agent is warned near its budget, stopped at it, and can still hand over', (t) => {
  const p = project(t), w = { agent_id: 'w1', agent_type: 'worker' };
  assert.match(context(p.hook('SubagentStart', w)), /w1.*1,000 tokens/s);
  p.lines(p.agentFile('w1'), [asked('Do it.'), step('m1', { input_tokens: 500, output_tokens: 350, cache_read_input_tokens: 900000 })]);
  const call = { tool_name: 'Bash', tool_input: { command: 'npm test' }, ...w };
  assert.match(context(p.hook('PreToolUse', call)), /85% of this agent/);
  assert.equal(p.hook('PreToolUse', call), null, 'the warning comes once');
  p.lines(p.agentFile('w1'), [step('m2', { output_tokens: 200 })]);
  assert.match(refusal(p.hook('PreToolUse', call)), /budget/);
  assert.equal(p.hook('PreToolUse', { tool_name: 'SendMessage', tool_input: { to: 'main', message: 'x' }, ...w }), null);
});
test('a report is checked against the files before anyone builds on it', (t) => {
  const p = project(t, { 'src/engine/parser.js': long(3) }), w = { agent_id: 'w2', agent_type: 'worker' };
  p.h(['index']);
  p.lines(p.agentFile('w2'), [asked('Fix it.'), step('m1', {}, [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: p.at('src/engine/parser.js') } }]), result('t1', 'ok')]);
  const bad = p.hook('SubagentStop', { ...w, last_assistant_message: 'DONE. Changed `src/engine/parse.js:4`. All tests pass.' });
  assert.equal(bad.decision, 'block');
  assert.match(bad.reason, /parse\.js/); assert.match(bad.reason, /ran no check/);
  p.lines(p.agentFile('w2'), [step('m2', {}, [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test' } }]), result('t2', 'ok')]);
  assert.equal(p.hook('SubagentStop', { ...w, last_assistant_message: 'DONE. Changed `src/engine/parser.js:4`. `npm test` passes.' }), null);
  p.hook('SubagentStart', { agent_id: 'w3', agent_type: 'worker' });
  p.lines(p.agentFile('w3'), [asked('x')]);
  p.hook('SubagentStop', { agent_id: 'w3', agent_type: 'worker', last_assistant_message: 'It is in `src/nowhere.js:1`.' });
  assert.equal(p.hook('SubagentStop', { agent_id: 'w3', agent_type: 'worker', last_assistant_message: 'It is in `src/nowhere.js:1`.' }), null, 'after the agreed number of returns it passes');
  assert.match(context(p.hook('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: '', stderr: '' } })), /w3 still has these mistakes/, 'and tier 1 hears of it');
});
test('long output keeps its errors, and the same error again and again is named', (t) => {
  const p = project(t);
  const stdout = `${Array.from({ length: 3000 }, (_, i) => `compiling module number ${i} of the project`).join('\n')}\nsrc/a.c:7: error: missing semicolon\n${Array.from({ length: 3000 }, (_, i) => `linking object ${i}`).join('\n')}`;
  const r = p.hook('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'make' }, tool_response: { stdout, stderr: '', interrupted: false, isImage: false } }).hookSpecificOutput.updatedToolOutput;
  assert.match(r.stdout, /missing semicolon/); assert.ok(r.stdout.length < stdout.length / 10); assert.equal(r.interrupted, false);
  const fail = { tool_name: 'Bash', tool_input: { command: 'make' }, error: 'Exit code 2\nerror: undefined symbol foo' };
  assert.equal(p.hook('PostToolUseFailure', fail), null); p.hook('PostToolUseFailure', fail);
  assert.match(context(p.hook('PostToolUseFailure', fail)), /3 times now/);
  assert.equal(p.errors(), '');
});
test('a message that came while tier 1 was working is caught at the end of the turn', (t) => {
  const p = project(t);
  p.hook('SessionStart', { source: 'startup' });
  p.lines(p.transcript, [{ type: 'attachment', timestamp: '2026-01-01T10:00:00.000Z', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'Stop using tabs.' } }]);
  const r = p.hook('Stop', { last_assistant_message: 'Finished.' });
  assert.equal(r.decision, 'block'); assert.match(r.reason, /Stop using tabs|M-[0-9a-z]{4}/);
  assert.match(p.read('.claude/harness/ledger/tier0/messages.jsonl'), /Stop using tabs/);
  assert.equal(p.errors(), '');
});
test('an agent of the type "plain" works without the harness, and a broken hook lets the work go on', (t) => {
  const p = project(t, { 'src/a.js': long(60) });
  assert.equal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('src/b.js') }, agent_id: 'x', agent_type: 'plain' }), null);
  p.put('.claude/harness/project.json', '{ broken');
  assert.match(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }).systemMessage, /not valid JSON/);
  assert.match(p.errors(), /PreToolUse/);
});
