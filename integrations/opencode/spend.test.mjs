import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DEEPSEEK_PRICE, check, deepseekCost, open, records, spent } from './spend.mjs';

function synthetic() {
  const db = new DatabaseSync(':memory:');
  db.exec('create table session_v2 (id text primary key, title text, directory text, agent text); create table session_message (id text primary key, session_id text, type text, time_created integer, data text);');
  const session = db.prepare('insert into session_v2 values (?, ?, ?, ?)');
  const message = db.prepare('insert into session_message values (?, ?, ?, ?, ?)');
  session.run('s1', 'private title one', 'C:/x', 'deepseek');
  session.run('s2', 'private title two', 'C:/x', 'build');
  // 1M cache-miss input, 2M cache-hit reads, 0.5M output + 0.5M reasoning tokens.
  const a = { input: 1_000_000, output: 500_000, reasoning: 500_000, cache: { read: 2_000_000, write: 0 } };
  message.run('m1', 's1', 'assistant', 1000, JSON.stringify({ model: { providerID: 'deepseek', id: 'deepseek-flash' }, tokens: a, cost: deepseekCost(a) }));
  // 1000 miss input, 2000 cache reads, 300 output + 400 reasoning.
  const b = { input: 1000, output: 300, reasoning: 400, cache: { read: 2000, write: 0 } };
  message.run('m2', 's1', 'assistant', 2000, JSON.stringify({ model: { providerID: 'deepseek', id: 'deepseek-flash' }, tokens: b, cost: deepseekCost(b) }));
  // Claude keeps whatever OpenCode recorded.
  const c = { input: 100, output: 50, reasoning: 0, cache: { read: 10, write: 0 } };
  message.run('m3', 's2', 'assistant', 3000, JSON.stringify({ model: { providerID: 'anthropic', id: 'claude-opus-5-6' }, tokens: c, cost: 1.2345 }));
  return db;
}

test('DeepSeek token formula uses cache hit, cache miss and output with reasoning priced as output', () => {
  assert.equal(DEEPSEEK_PRICE.cacheHit, 0.003);
  assert.equal(DEEPSEEK_PRICE.cacheMiss, 0.15);
  assert.equal(DEEPSEEK_PRICE.output, 0.6);
  assert.match(DEEPSEEK_PRICE.source, /^https:\/\/api-docs\.deepseek\.com\//);
  // 0.15 + 2 * 0.003 + (0.5 + 0.5) * 0.6 = 0.756
  assert.ok(Math.abs(deepseekCost({ input: 1_000_000, output: 500_000, reasoning: 500_000, cache: { read: 2_000_000, write: 0 } }) - 0.756) < 1e-12);
  // (1000 * 0.15 + 2000 * 0.003 + 700 * 0.6) / 1e6 = 0.000576
  assert.ok(Math.abs(deepseekCost({ input: 1000, output: 300, reasoning: 400, cache: { read: 2000, write: 0 } }) - 0.000576) < 1e-15);
});

test('spent keeps Claude cost as recorded and totals DeepSeek by the same formula', () => {
  const s = spent(synthetic(), 0);
  const ds = s.models.find((m) => m.key === 'deepseek/deepseek-flash'), claude = s.models.find((m) => m.key === 'anthropic/claude-opus-5-6');
  assert.equal(ds.steps, 2);
  assert.equal(ds.read, 2_002_000);
  assert.equal(ds.fresh, 1_001_000);
  assert.equal(ds.out, 1_000_700);
  assert.ok(Math.abs(ds.cost - (0.756 + 0.000576)) < 1e-12);
  assert.equal(claude.steps, 1);
  assert.equal(claude.cost, 1.2345);
  assert.ok(Math.abs(s.total - (0.756 + 0.000576 + 1.2345)) < 1e-12);
});

test('check agrees with a synthetic DB', () => {
  const c = check(synthetic(), 0);
  assert.equal(c.deepseek.rows, 2);
  assert.equal(c.deepseek.mismatched, 0);
  assert.ok(Math.abs(c.deepseek.recorded - 0.756576) < 1e-12);
  assert.ok(Math.abs(c.deepseek.formula - 0.756576) < 1e-12);
  assert.equal(c.other.rows, 1);
  assert.equal(c.other.recorded, 1.2345);
});

test('real OpenCode DB: recorded DeepSeek cost equals the official token formula', (t) => {
  const file = records();
  if (!fs.existsSync(file)) return t.skip('no OpenCode database on this machine');
  const c = check(open(file), 0), s = spent(open(file), 0);
  console.log(`real DeepSeek: rows=${c.deepseek.rows} recorded=$${c.deepseek.recorded.toFixed(6)} formula=$${c.deepseek.formula.toFixed(6)} hit=${c.deepseek.tokens.hit} miss=${c.deepseek.tokens.miss} out=${c.deepseek.tokens.out} mismatched=${c.deepseek.mismatched}; other: rows=${c.other.rows} recorded=$${c.other.recorded.toFixed(6)}`);
  assert.ok(c.deepseek.rows > 0, 'expected DeepSeek assistant rows in the real DB');
  assert.equal(c.deepseek.mismatched, 0);
  assert.ok(Math.abs(c.deepseek.recorded - c.deepseek.formula) < 1e-6);
  assert.ok(Math.abs(s.total - (c.deepseek.recorded + c.other.recorded)) < 1e-6);
});
