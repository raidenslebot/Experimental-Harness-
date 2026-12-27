import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAUDE_AGENTS, HELPER_MODEL, isAnthropic, allowsClaude, forcedModel, rewriteSubagent, rewriteSessionCreate, guardCall } from '../core/policy.mjs';

test('rewriteSubagent: worker with Claude model is rewritten to deepseek low', () => {
  const r = rewriteSubagent({ agent: 'worker', model: 'anthropic/claude-opus-5-6' });
  assert.equal(r.changed, true);
  assert.equal(r.agent, 'worker');
  assert.equal(r.input.model, 'deepseek/deepseek-flash#low');
  assert.equal(r.from, 'anthropic/claude-opus-5-6');
  assert.equal(r.to, 'deepseek/deepseek-flash#low');
  assert.equal(r.refuse, undefined);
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
  assert.equal(r2.changed, true);
  assert.equal(r2.input.model, 'deepseek/deepseek-flash#high');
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
  assert.ok(r.refuse, 'refuse is truthy');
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

test('rewriteSessionCreate: deepseek agent with an anthropic model becomes a deepseek model object', () => {
  const input = { agent: 'deepseek', model: { providerID: 'anthropic', id: 'claude-opus-5-6' } };
  const r = rewriteSessionCreate(input);
  assert.equal(r.changed, true);
  assert.equal(r.agent, 'deepseek');
  assert.equal(r.to, 'deepseek/deepseek-flash#high');
  assert.deepEqual(r.input.model, { providerID: 'deepseek', id: 'deepseek-flash', variant: 'high' });
  // original input is not mutated
  assert.deepEqual(input.model, { providerID: 'anthropic', id: 'claude-opus-5-6' });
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
  assert.equal(r.refuse, undefined);
  assert.equal('refuse' in r, false);
  assert.equal(r.guard, 'digest-guard');
  assert.match(r.error, /nope/);
  // a healthy guard returns its value and gets its args
  assert.equal(guardCall('keys-guard', (a, b) => a + b, 2, 3), 5);
});
