import test from 'node:test';
import assert from 'node:assert/strict';
import { B6, isB6Agent, smallStart } from '../core/context.mjs';

function filler(marker, n) {
  return Array.from({ length: n }, (_, i) => `${marker} line ${i} ` + 'x'.repeat(60)).join('\n');
}

function makeSystem() {
  const codeMode = [
    '# Code Mode',
    filler('CODE_MODE_FILLER', 40),
    '# Working under the Agnostic Harness',
    filler('ORDERS_FILLER', 40),
    '# Judge',
    'You judge.',
  ].join('\n');
  return [
    { type: 'text', text: 'Base prompt.\nFollow the rules.' },
    { type: 'text', text: '# Your Model\n- Name: DeepSeek V4.1 Flash\n- Provider: deepseek' },
    { type: 'text', text: codeMode },
    { type: 'text', text: 'Closing tail instructions.' },
  ];
}
function makeTools(names) {
  return Object.fromEntries(names.map((n) => [n, { description: `tool ${n}`, input: { type: 'object', properties: {} } }]));
}
const totalChars = (system) => system.reduce((a, p) => a + String(p?.text ?? '').length, 0);

test('B6 keep lists and isB6Agent', () => {
  assert.equal(isB6Agent('judge'), true);
  assert.equal(isB6Agent('artist'), true);
  assert.equal(isB6Agent('build'), false);
  assert.deepEqual(B6.judge.keepTools, ['read', 'grep', 'glob']);
  assert.deepEqual(B6.artist.keepTools, ['read', 'write', 'edit', 'glob', 'grep', 'generate_image']);
});

test('smallStart judge keeps only read,grep,glob and strips Code Mode + harness orders system sections', () => {
  const system = makeSystem();
  const names = ['read', 'grep', 'glob', 'edit', 'write', 'shell', 'execute', 'skill', 'subagent', 'webfetch', 'question', 'h'];
  const tools = makeTools(names);
  const beforeChars = totalChars(system);
  const res = smallStart({ agent: 'judge', system, tools });

  // tools
  assert.deepEqual(Object.keys(res.tools).sort(), ['glob', 'grep', 'read']);
  assert.equal(res.tools.read.description, 'tool read');
  assert.deepEqual([...res.measure.removedTools].sort(), ['edit', 'execute', 'h', 'question', 'shell', 'skill', 'subagent', 'webfetch', 'write']);
  assert.deepEqual([...res.measure.beforeTools].sort(), [...names].sort());
  assert.deepEqual([...res.measure.afterTools].sort(), ['glob', 'grep', 'read']);

  // system: kept role prompt parts
  assert.ok(res.system.every((p) => p && p.type === 'text'));
  const parts = res.system.map((p) => p.text);
  const joined = parts.join('\n');
  assert.ok(parts.some((t) => t.includes('# Your Model') && t.includes('DeepSeek V4.1 Flash')));
  assert.ok(parts.some((t) => t.includes('# Judge') && t.includes('You judge.')));
  assert.ok(joined.includes('Base prompt.'));
  assert.ok(joined.includes('Closing tail instructions.'));

  // system: cut sections gone
  assert.equal(joined.includes('# Code Mode'), false);
  assert.equal(joined.includes('CODE_MODE_FILLER'), false);
  assert.equal(joined.includes('# Working under the Agnostic Harness'), false);
  assert.equal(joined.includes('ORDERS_FILLER'), false);

  // measure
  const afterChars = totalChars(res.system);
  assert.equal(res.measure.agent, 'judge');
  assert.equal(res.measure.beforeChars, beforeChars);
  assert.equal(res.measure.afterChars, afterChars);
  assert.equal(res.measure.beforeEstTokens, Math.ceil(beforeChars / 4));
  assert.equal(res.measure.afterEstTokens, Math.ceil(afterChars / 4));
  assert.ok(res.measure.beforeEstTokens > res.measure.afterEstTokens);
  assert.ok(res.measure.removedChars > 0);
  assert.equal(res.measure.removedChars, beforeChars - afterChars);
});

test('smallStart artist keeps visual tools and drops execute/skill/subagent', () => {
  const system = makeSystem();
  const names = ['read', 'write', 'edit', 'glob', 'grep', 'generate_image', 'execute', 'skill', 'subagent', 'shell', 'h'];
  const tools = makeTools(names);
  const res = smallStart({ agent: 'artist', system, tools });
  assert.deepEqual(Object.keys(res.tools).sort(), ['edit', 'generate_image', 'glob', 'grep', 'read', 'write']);
  const removed = [...res.measure.removedTools].sort();
  for (const n of ['execute', 'skill', 'subagent']) assert.ok(removed.includes(n), n);
  assert.ok(removed.includes('shell'));
  assert.ok(removed.includes('h'));
  const joined = res.system.map((p) => p.text).join('\n');
  assert.ok(joined.includes('# Your Model'));
  assert.ok(joined.includes('# Judge'));
  assert.equal(joined.includes('# Code Mode'), false);
  assert.equal(joined.includes('ORDERS_FILLER'), false);
  assert.ok(res.measure.beforeEstTokens > res.measure.afterEstTokens);
});

test('smallStart build returns system and tools unchanged with no trim', () => {
  const system = makeSystem();
  const names = ['read', 'grep', 'glob', 'edit', 'write', 'shell', 'execute', 'skill', 'subagent', 'webfetch', 'question', 'h'];
  const tools = makeTools(names);
  const snapshotSystem = structuredClone(system);
  const snapshotTools = structuredClone(tools);
  const res = smallStart({ agent: 'build', system, tools });
  assert.equal(res.system, system);
  assert.deepEqual(res.system, snapshotSystem);
  assert.equal(res.tools, tools);
  assert.deepEqual(res.tools, snapshotTools);
  assert.deepEqual(Object.keys(res.tools).sort(), [...names].sort());
  assert.deepEqual(res.measure.removedTools, []);
  assert.equal(res.measure.removedChars, 0);
  assert.equal(res.measure.beforeChars, res.measure.afterChars);
  assert.equal(res.measure.beforeEstTokens, res.measure.afterEstTokens);
  assert.deepEqual(res.measure.beforeTools, names);
  assert.deepEqual(res.measure.afterTools, names);
});
