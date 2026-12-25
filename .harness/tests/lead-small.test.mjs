// After condensing, the lead starts again from the handover and the standing rules, word for word, in a short text.
// A worker is condensed at the app's smallest setting, so its conversation stays as short as the app will take.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { cost } from '../core/util.mjs';
import { context, project, refusal, step, VALUES } from './helper.mjs';

const RULES = [
  { t: 'rule', at: '2026-01-01T00:00:00Z', id: 'A-cellar', m: 'M-aaaa', text: 'the cellar is left alone', quote: 'dont you dare go near the cellar', name: 'cellar', when: 'work below the house' },
  { t: 'rule', at: '2026-01-01T00:00:00Z', id: 'A-gate', m: 'M-aaaa', text: 'the gate is closed at night', quote: 'Always close the gate at night.', name: 'gate', when: 'night' },
  { t: 'rule', at: '2026-01-01T00:00:00Z', id: 'A-paint', m: 'M-bbbb', text: 'the cellar is never painted', quote: 'Never paint the cellar.', name: 'paint', when: 'painting' },
];
const HANDOVER = 'Next: finish the roof before rain, then oil the north hinge.';
const LONG = 'Look at every board in the shed and write down the grain, the knots and the nails, one board after another, until the whole shed is on the list.';
// The compact carry is the handover and the standing rules. A long conversation must not ride along.
const MOST = 2000;

const plant = (p) => {
  p.put('.harness/ledger/NOW.md', `${HANDOVER}\n`);
  p.put('.harness/ledger/human/asks.jsonl', `${RULES.map((x) => JSON.stringify(x)).join('\n')}\n`);
  p.hook('SessionStart', { source: 'startup' });
  for (let i = 0; i < 40; i += 1) p.hook('UserPromptSubmit', { prompt: `${LONG} This is message ${i}.` });
};

const words = (a) => a.quote || a.text;

test('after condensing every standing rule is still there word for word, with the handover, and the carried text stays under a set size', (t) => {
  const p = project(t, { 'a.js': 'export const a = 1;\n' });
  plant(p);
  const carried = `${p.hook('PreCompact', { trigger: 'auto' })}`;
  assert.ok(carried.includes(HANDOVER), 'the handover state is carried');
  for (const r of RULES) assert.ok(carried.includes(words(r)), r.quote);
  assert.ok(cost(carried) < MOST, `carried text costs ${cost(carried)}, not under ${MOST}`);
  assert.equal(carried.includes(LONG), false, 'the long preserved rows of the conversation are left out');
  assert.equal(carried.includes('Leave out the rest of the conversation'), false, 'the carried text does not tell to leave out everything else');
  for (const named of ['agreed', 'under way', 'next step']) assert.ok(carried.includes(named), `the carried text names ${named}`);
  p.lines(p.transcript, [{ type: 'system', subtype: 'compact_boundary', timestamp: new Date().toISOString(), compactMetadata: { trigger: 'auto', preTokens: 117000 } }]);
  const restart = [context(p.hook('SessionStart', { source: 'compact' }))];
  for (let i = 0; i < 20; i += 1) { const more = context(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.js') } })); if (!more) break; restart.push(more); }
  const told = restart.join('\n');
  assert.ok(told.includes(HANDOVER), 'the restart still has the handover');
  for (const r of RULES) assert.ok(told.includes(words(r)), `restart: ${r.quote}`);
});

test('the force gives the lead the same short carry when its memory is condensed', async (t) => {
  const p = project(t), hooks = [];
  p.h(['repair']);
  fs.copyFileSync(p.at('.claude/skills/harness-force/hooks/register.js'), p.at('force.mjs'));
  (await import(pathToFileURL(p.at('force.mjs')).href)).register((event, only, hook) => { hooks.push({ event, hook: typeof only === 'function' ? only : hook }); return { catch: () => {} }; });
  plant(p);
  const $ = { session: { root: async () => p.dir }, agent: { list: async () => [] }, tool: { list: async () => [] }, fs: { read: async (f) => fs.readFileSync(f, 'utf8'), list: async (d) => fs.readdirSync(d).map((name) => ({ name })), write: async (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); } } };
  let seen;
  const compact = hooks.find((h) => h.event === 'session.compact');
  await compact.hook($, { trigger: 'auto' }, async (e) => { seen = e; return e; });
  const carried = seen.instructions || '';
  assert.ok(carried.includes(HANDOVER), 'the handover state is in the compact instructions');
  for (const r of RULES) assert.ok(carried.includes(words(r)), r.quote);
  assert.ok(cost(carried) < MOST, `compact instructions cost ${cost(carried)}, not under ${MOST}`);
  assert.equal(carried.includes(LONG), false, 'the long conversation is left out of the compact instructions');
});

test('a manager still meets the lifetime budget of new tokens', (t) => {
  const p = project(t, { 'a.js': 'export const a = 1;\n' }, { values: { ...VALUES, 'budget.manager': 1000 } });
  p.birth('m1', 'manager', 'plan', { prompt: 'Plan the shed.' });
  p.lines(p.agentFile('m1'), [step('m1a', { input_tokens: 400, cache_read_input_tokens: 80, output_tokens: 400 }), step('m1b', { input_tokens: 400, cache_read_input_tokens: 80, output_tokens: 400 })]);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.js') }, agent_id: 'm1', agent_type: 'manager' })), /budget of .* tokens is used up/, 'a manager still meets the lifetime budget');
});

test('a worker is condensed at the smallest size the app accepts', (t) => {
  const p = project(t, {}, { values: {} });
  p.put('.claude/settings.json', JSON.stringify({ autoCompactEnabled: false, autoCompactWindow: 1000000 }));
  assert.equal(p.h(['repair']).code, 0);
  assert.match(p.read('.claude/agents/worker.md'), /^autoCompactWindow: 100000$/m);
});
