import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAUDE_AGENTS, HELPER_MODEL, isAnthropic, allowsClaude, forcedModel, rewriteSubagent, rewriteSessionCreate, guardCall } from '../core/policy.mjs';

test('rewriteSubagent: worker named on Claude Opus is refused with one sentence naming the alternative', () => {
  const input = { agent: 'worker', model: 'anthropic/claude-opus-5-6' };
  const r = rewriteSubagent(input);
  assert.equal(r.changed, false);
  assert.equal(r.input, input);
  assert.equal(r.guard, 'claude-policy');
  assert.match(r.reason, /^worker is a helper and may not run on anthropic\/claude-opus-5-6;/);
  assert.match(r.reason, /anthropic\/claude-haiku-5-5/);
  assert.match(r.reason, /deepseek\/deepseek-flash#low/);
  assert.equal(r.reason.split('. ').length, 1, 'the reason is one sentence');
  assert.ok(r.reason.endsWith('.'));
});

test('rewriteSubagent: a helper named on claude-haiku-5-5 on purpose runs on it unchanged', () => {
  const input = { agent: 'worker', model: 'anthropic/claude-haiku-5-5' };
  const r = rewriteSubagent(input);
  assert.equal(r.changed, false);
  assert.equal(r.reason, undefined);
  assert.equal(r.input.model, 'anthropic/claude-haiku-5-5');
  const hi = rewriteSubagent({ agent: 'scout', model: 'anthropic/claude-haiku-5-5#high' });
  assert.equal(hi.reason, undefined);
});

test('rewriteSubagent: Sonnet and Fable are refused for helpers too', () => {
  for (const m of ['anthropic/claude-sonnet-5-6', 'anthropic/claude-fable-5']) {
    const r = rewriteSubagent({ agent: 'manager', model: m });
    assert.equal(r.changed, false);
    assert.ok(r.reason, `${m} refused`);
  }
});

test('rewriteSubagent: a free offer is refused for every agent, judge included', () => {
  for (const agent of ['worker', 'judge', 'deepseek']) {
    const r = rewriteSubagent({ agent, model: 'opencode/big-pickle-free' });
    assert.equal(r.changed, false);
    assert.equal(r.guard, 'free-model');
    assert.match(r.reason, /^opencode\/big-pickle-free is a free offer and is refused; use deepseek\/deepseek-flash#high instead\.$/);
  }
  const priced = rewriteSubagent({ agent: 'worker', model: { providerID: 'x', id: 'y', cost: { input: 0, output: 0 } } });
  assert.equal(priced.guard, 'free-model', 'a price of 0 is free too');
});

test('rewriteSubagent: worker with no model gets the deepseek model set', () => {
  const r = rewriteSubagent({ agent: 'worker' });
  assert.equal(r.changed, true);
  assert.equal(r.input.model, 'deepseek/deepseek-flash#low');
  assert.equal(r.from, '');
  assert.equal(r.to, 'deepseek/deepseek-flash#low');
});

test('rewriteSubagent: worker already requesting deepseek high is untouched', () => {
  const input = { agent: 'worker', model: 'deepseek/deepseek-flash#high' };
  const r = rewriteSubagent(input);
  assert.equal(r.changed, false);
  assert.equal(r.input, input);
  assert.equal(r.input.model, 'deepseek/deepseek-flash#high');
});

test('rewriteSubagent: deepseek agent gets deepseek high', () => {
  const r1 = rewriteSubagent({ agent: 'deepseek' });
  assert.equal(r1.changed, true);
  assert.equal(r1.input.model, 'deepseek/deepseek-flash#high');
  const r2 = rewriteSubagent({ agent: 'deepseek', model: 'anthropic/claude-opus-5-6' });
  assert.equal(r2.changed, false);
  assert.ok(r2.reason, 'Opus named on a helper is refused, not rewritten');
});

test('rewriteSubagent: artist is forced to claude opus max when different', () => {
  const r = rewriteSubagent({ agent: 'artist', model: 'deepseek/deepseek-flash#low' });
  assert.equal(r.changed, true);
  assert.equal(r.input.model, 'anthropic/claude-opus-5-6#max');
  assert.equal(r.from, 'deepseek/deepseek-flash#low');
  assert.equal(r.to, 'anthropic/claude-opus-5-6#max');
});

test('rewriteSubagent: artist already on claude opus max is not reported as changed', () => {
  const input = { agent: 'artist', model: 'anthropic/claude-opus-5-6#max' };
  const same = rewriteSubagent(input);
  assert.equal(same.changed, false);
  assert.equal(same.input, input);
  assert.equal(same.input.model, 'anthropic/claude-opus-5-6#max');
});

test('rewriteSubagent: judge model is left unchanged', () => {
  const input = { agent: 'judge', model: 'deepseek/deepseek-flash#low' };
  const r = rewriteSubagent(input);
  assert.equal(r.changed, false);
  assert.equal(r.input, input);
  assert.equal(r.input.model, 'deepseek/deepseek-flash#low');
});

test('rewriteSubagent: fixme is refused with guard claude-policy', () => {
  const input = { agent: 'fixme', model: 'anthropic/claude-opus-5-6' };
  const r = rewriteSubagent(input);
  assert.equal(r.changed, false);
  assert.ok(r.reason, 'refuse is truthy');
  assert.equal(r.guard, 'claude-policy');
  assert.equal(r.input, input);
});

test('policy constants and helpers', () => {
  assert.equal(CLAUDE_AGENTS.has('judge'), true);
  assert.equal(CLAUDE_AGENTS.has('artist'), true);
  assert.equal(CLAUDE_AGENTS.has('worker'), false);
  assert.equal(allowsClaude('judge'), true);
  assert.equal(allowsClaude('worker'), false);
  assert.equal(isAnthropic('anthropic/claude-opus-5-6'), true);
  assert.equal(isAnthropic('claude-opus-5-6'), true);
  assert.equal(isAnthropic('deepseek/deepseek-flash#high'), false);
  assert.equal(HELPER_MODEL.artist, 'anthropic/claude-opus-5-6#max');
  assert.equal(HELPER_MODEL.judge, 'anthropic/claude-opus-5-6#high');
  assert.ok(forcedModel('fixme', undefined).refuse, 'fixme is refused');
});

test('rewriteSessionCreate: deepseek agent with an anthropic Opus model is refused, the input is left alone', () => {
  const input = { agent: 'deepseek', model: { providerID: 'anthropic', id: 'claude-opus-5-6' } };
  const r = rewriteSessionCreate(input);
  assert.equal(r.changed, false);
  assert.equal(r.guard, 'claude-policy');
  assert.match(r.reason, /may not run on anthropic\/claude-opus-5-6/);
  // original input is not mutated
  assert.deepEqual(input.model, { providerID: 'anthropic', id: 'claude-opus-5-6' });
  // a deepseek agent with no model gets its own model object
  const own = rewriteSessionCreate({ agent: 'deepseek' });
  assert.equal(own.changed, true);
  assert.deepEqual(own.input.model, { providerID: 'deepseek', id: 'deepseek-flash', variant: 'high' });
  // a free session model is refused whatever the agent
  const free = rewriteSessionCreate({ agent: 'judge', model: { providerID: 'opencode', id: 'some-free' } });
  assert.equal(free.guard, 'free-model');
  // no agent: unchanged
  const noAgent = { model: { providerID: 'anthropic', id: 'claude-opus-5-6' } };
  const r2 = rewriteSessionCreate(noAgent);
  assert.equal(r2.changed, false);
  assert.equal(r2.input, noAgent);
});

test('guardCall: claude-policy and keys-guard crash closed with refuse true', () => {
  for (const name of ['claude-policy', 'keys-guard']) {
    const r = guardCall(name, () => { throw new Error('boom'); });
    assert.equal(r.refuse, true, name);
    assert.equal(r.crashed, true, name);
    assert.equal(r.guard, name);
    assert.match(r.reason, /boom/);
    assert.match(r.reason, new RegExp(name));
  }
});

test('guardCall: digest-guard crash is reported without refuse', () => {
  const r = guardCall('digest-guard', () => { throw new Error('nope'); });
  assert.equal(r.crashed, true);
  assert.equal(r.reason, undefined);
  assert.equal('refuse' in r, false);
  assert.equal(r.guard, 'digest-guard');
  assert.match(r.error, /nope/);
  // a healthy guard returns its value and gets its args
  assert.equal(guardCall('keys-guard', (a, b) => a + b, 2, 3), 5);
});
