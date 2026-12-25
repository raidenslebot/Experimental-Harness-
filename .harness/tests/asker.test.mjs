// Who asks: only tier 1 decides, whichever way the call comes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { node } from '../grow/gate.mjs';
import { project, refusal } from './helper.mjs';

const H = 'node .harness/h.mjs', SET = "values set 'slots.worker = 500 | more'", worker = { agent_id: 'w1', agent_type: 'worker' };
const value = (p) => /slots\.worker = (\d+)/.exec(p.ask('values slots.worker'))?.[1];
// A command in the shell of a conversation: the app asks first, then starts it. step: false for one that the app never heard of.
let n = 0;
const shell = (p, command, who = {}, { input = '', heard = true, args = command.split(H)[1], env = {} } = {}) => {
  n += 1; const no = heard ? refusal(p.pipe('PreToolUse', { tool_name: 'Bash', tool_use_id: `t${n}`, tool_input: { command }, ...who })) : '';
  if (no) return no;
  const r = node(p.dir, ['.harness/h.mjs', ...(args.match(/'[^']*'|\S+/g) || []).map((a) => a.replace(/^'|'$/g, ''))], { env: { ...p.env, CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: p.session, ...env }, input });
  return `${r.stdout}${r.stderr}`;
};
const open = (p) => p.put('.harness/state/open.json', JSON.stringify({ served: {}, open: { s1: Date.now() } }));

test('a value that a worker sets in a shell stays as it was, and tier 1 sets it the same way', (t) => {
  const p = project(t); open(p); const before = value(p);
  assert.match(shell(p, `${H} ${SET}`, worker), /Only tier 1 does that/); assert.equal(value(p), before);
  assert.match(shell(p, `${H} ${SET}`), /Decided: slots\.worker = 500/); assert.equal(value(p), '500');
  assert.match(shell(p, `${H} values set <<'EOF'\nslots.worker = 30 | enough\nEOF`, {}, { args: ' values set', input: 'slots.worker = 30 | enough\n' }), /Decided: slots\.worker = 30/);
  assert.match(shell(p, `cd src; ${H} ${SET} 2>&1 | tail -1`, worker, { args: ` ${SET}` }), /Only tier 1/);
  assert.match(shell(p, `${H} ${SET} 2>&1 | tail -1`, {}, { args: ` ${SET}` }), /Decided: slots\.worker = 500/);
  assert.equal(p.errors(), '');
});
test('a command that no step asked for decides nothing, and looks around as before', (t) => {
  const p = project(t); open(p); const before = value(p), no = { heard: false };
  assert.match(shell(p, `${H} ${SET}`, {}, no), /nobody can say whose step this is/); assert.equal(value(p), before);
  assert.match(shell(p, `${H} values slots.worker`, {}, no), /slots\.worker/); assert.match(shell(p, `${H} minds`, worker), /slots/);
  // The pass of one step is good for these words, once.
  p.pipe('PreToolUse', { tool_name: 'Bash', tool_use_id: 'x', tool_input: { command: `${H} ${SET}` } });
  assert.match(shell(p, `${H} values set 'slots.worker = 501 | more'`, {}, no), /nobody can say/);
  assert.match(shell(p, `${H} ${SET}`, {}, no), /Decided/); assert.match(shell(p, `${H} ${SET}`, {}, no), /nobody can say/);
  // Whoever is refused gets none.
  assert.notEqual(shell(p, `${H} ${SET} && rm -rf ~`), ''); assert.match(shell(p, `${H} ${SET}`, {}, no), /nobody can say/);
});
test('the human\'s own terminal, and a conversation that never met the harness, work as ever', (t) => {
  const p = project(t); assert.equal(p.h(['values', 'set', 'slots.worker = 40 | mine']).code, 0); assert.equal(value(p), '40');
  assert.match(shell(p, `${H} ${SET}`, {}, { heard: false }), /Decided/);
});
test('waking somebody works from a shell too, because it knows the conversation now', (t) => {
  const p = project(t); open(p);
  assert.match(shell(p, `${H} arm Nobody`), /Nobody is called/); assert.match(shell(p, `${H} arm Nobody`, worker), /Only tier 1/);
});
