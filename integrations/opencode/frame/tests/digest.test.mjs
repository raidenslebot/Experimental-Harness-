import test from 'node:test';
import assert from 'node:assert/strict';
import { hash, estTokens } from '../core/util.mjs';
import { DEFAULTS, isSlice, shouldDigest, digest, capSlice, readKey } from '../core/digest.mjs';

const CLAUDE = { providerID: 'anthropic', id: 'claude-opus-5-6' };
const DEEPSEEK = { providerID: 'deepseek', id: 'deepseek-flash' };
const ALL_TOOLS = ['read', 'grep', 'glob', 'shell', 'execute', 'webfetch', 'edit', 'write', 'h', 'skill'];
const claudeBig = 'x'.repeat(3000 * 4 + 1); // 12001 chars -> 3001 est tokens
const claudeAt = 'x'.repeat(3000 * 4); // 12000 chars -> 3000 est tokens
const deepseekBig = 'x'.repeat(1500 * 4 + 1); // 6001 chars -> 1501 est tokens
const deepseekAt = 'x'.repeat(1500 * 4); // 6000 chars -> 1500 est tokens

test('shouldDigest: codemode:true never digests', () => {
  assert.equal(estTokens(claudeBig), 3001);
  for (const tool of ALL_TOOLS) {
    const r = shouldDigest({ model: CLAUDE, tool, codemode: true, input: {}, text: claudeBig });
    assert.equal(r.digest, false, `tool ${tool}`);
    assert.equal(r.reason, 'codemode-never');
  }
  const d = shouldDigest({ model: DEEPSEEK, tool: 'shell', codemode: true, input: {}, text: deepseekBig });
  assert.equal(d.digest, false);
  assert.equal(d.reason, 'codemode-never');
});

test('shouldDigest: Claude digests every tool above 3000 tokens, never at or below', () => {
  for (const tool of ALL_TOOLS) {
    const r = shouldDigest({ model: CLAUDE, tool, input: {}, text: claudeBig });
    assert.equal(r.digest, true, `tool ${tool}`);
    assert.equal(r.kind, 'claude');
    assert.equal(r.N, DEFAULTS.claudeN);
  }
  assert.equal(estTokens(claudeAt), 3000);
  for (const tool of ALL_TOOLS) {
    const r = shouldDigest({ model: CLAUDE, tool, input: {}, text: claudeAt });
    assert.equal(r.digest, false, `tool ${tool}`);
    assert.equal(r.reason, 'below-threshold');
  }
});

test('shouldDigest: DeepSeek digests only shell/webfetch/execute above 1500 tokens', () => {
  assert.equal(estTokens(deepseekBig), 1501);
  for (const tool of ['shell', 'webfetch', 'execute']) {
    const r = shouldDigest({ model: DEEPSEEK, tool, input: {}, text: deepseekBig });
    assert.equal(r.digest, true, `tool ${tool}`);
    assert.equal(r.kind, 'deepseek');
    assert.equal(r.N, DEFAULTS.deepseekN);
  }
  for (const tool of ['read', 'grep', 'glob']) {
    const r = shouldDigest({ model: DEEPSEEK, tool, input: {}, text: deepseekBig });
    assert.equal(r.digest, false, `tool ${tool}`);
    assert.equal(r.reason, 'cheap-model-tool');
  }
  // read stays never even well above Claude's 3000 token threshold
  const huge = 'x'.repeat(4000 * 4 + 8);
  assert.ok(estTokens(huge) > 4000);
  const r = shouldDigest({ model: DEEPSEEK, tool: 'read', input: { path: 'a.txt' }, text: huge });
  assert.equal(r.digest, false);
  assert.equal(r.reason, 'cheap-model-tool');
  // at and below threshold never
  assert.equal(estTokens(deepseekAt), 1500);
  for (const tool of ['shell', 'webfetch', 'execute']) {
    const b = shouldDigest({ model: DEEPSEEK, tool, input: {}, text: deepseekAt });
    assert.equal(b.digest, false, `tool ${tool}`);
    assert.equal(b.reason, 'below-threshold');
  }
});

test('shouldDigest: explicit read ranges and h more are slices, never digested', () => {
  assert.equal(isSlice('read', { path: 'a.txt', offset: 1 }), true);
  assert.equal(isSlice('read', { path: 'a.txt', limit: 50 }), true);
  assert.equal(isSlice('read', { path: 'a.txt', offset: 10, limit: 50 }), true);
  assert.equal(isSlice('read', { path: 'a.txt' }), false);
  assert.equal(isSlice('h', { cmd: 'more abc 1-20' }), true);
  assert.equal(isSlice('h', { cmd: '  more abc 1-20' }), true);
  assert.equal(isSlice('h', { cmd: 'status' }), false);
  const slices = [
    ['read', { path: 'a.txt', offset: 5 }],
    ['read', { path: 'a.txt', limit: 10 }],
    ['read', { path: 'a.txt', offset: 5, limit: 10 }],
    ['h', { cmd: 'more abc 1-20' }],
  ];
  for (const [tool, input] of slices) {
    for (const model of [CLAUDE, DEEPSEEK]) {
      const r = shouldDigest({ model, tool, input, text: claudeBig });
      assert.equal(r.digest, false, `${tool} ${JSON.stringify(input)}`);
      assert.equal(r.reason, 'slice');
    }
  }
});

function bigOutput() {
  const lines = ['HEAD_MARKER start of output'];
  for (let i = 0; i < 400; i++) lines.push(`line ${String(i).padStart(3, '0')} ${'abcdefghij'.repeat(4)}`);
  lines.splice(200, 0, 'Error: boom exploded in the middle');
  lines.push('TAIL_MARKER end of output');
  return lines.join('\n');
}

test('digest: deterministic and small', () => {
  const text = bigOutput();
  const a = digest(text);
  const b = digest(text);
  assert.equal(a, b);
  assert.equal(digest(text, { sha: 'fixedsha' }), digest(text, { sha: 'fixedsha' }));
  const tokens = estTokens(a);
  assert.ok(tokens <= DEFAULTS.digestTokens + 150, `digest was ${tokens} est tokens`);
});

test('digest: includes error line, head, tail and h more footer with sha', () => {
  const text = bigOutput();
  const sha = hash(text);
  const out = digest(text);
  assert.ok(out.includes('error lines:'));
  assert.ok(out.includes('Error: boom exploded in the middle'));
  assert.ok(out.includes('head:'));
  assert.ok(out.includes('HEAD_MARKER start of output'));
  assert.ok(out.includes('tail:'));
  assert.ok(out.includes('TAIL_MARKER end of output'));
  assert.match(out, /\.\.\. \d+ lines omitted \.\.\./);
  assert.ok(out.includes(`full output saved to state/out/${sha}.txt (redacted);`));
  assert.ok(out.includes(`h more ${sha} <from>-<to>`));
  assert.ok(out.startsWith(`[frame digest result: ${text.split('\n').length} lines, ${text.length} chars, sha256 `));

  const custom = digest(text, { sha: 'deadbeef', outPath: '/tmp/custom.txt', tool: 'shell', totalLines: 999 });
  assert.ok(custom.startsWith('[frame digest shell: 999 lines'));
  assert.ok(custom.includes('full output saved to /tmp/custom.txt (redacted);'));
  assert.ok(custom.includes('h more deadbeef <from>-<to> (1-999)'));
});

test('capSlice: small slice is not capped', () => {
  const r = capSlice('read', { path: 'a.txt' }, 'short text');
  assert.deepEqual(r, { capped: false, text: 'short text' });
  const justUnder = 'x'.repeat(8000 * 4);
  const r2 = capSlice('read', { path: 'a.txt' }, justUnder);
  assert.equal(r2.capped, false);
  assert.equal(r2.text, justUnder);
  const overDefault = 'x'.repeat(8000 * 4 + 1);
  const r3 = capSlice('read', { path: 'a.txt' }, overDefault);
  assert.equal(r3.capped, true);
});

function numberedLines(n) {
  const lines = [];
  for (let i = 0; i < n; i++) lines.push(`row ${String(i).padStart(2, '0')} abc`);
  return lines;
}

test('capSlice: read slice over max is capped and the note names next.offset', () => {
  const max = 20;
  const lines = numberedLines(30);
  const text = lines.join('\n');
  const input = { path: 'src/a.mjs', offset: 10, limit: 100 };
  const r = capSlice('read', input, text, { max });
  assert.equal(r.capped, true);
  assert.ok(r.next);
  const m = /next: read offset=(\d+) limit=(\d+)\]/.exec(r.text);
  assert.ok(m, r.text);
  assert.equal(Number(m[1]), r.next.offset);
  assert.equal(Number(m[2]), r.next.limit);
  assert.ok(r.text.includes(`[frame slice capped at ${max} tokens; next: read offset=${r.next.offset} limit=${r.next.limit}]`));
  const keptPart = r.text.split('\n[frame slice capped')[0];
  const keptCount = keptPart.split('\n').length;
  assert.ok(keptCount > 0 && keptCount < lines.length);
  assert.equal(r.next.offset, 10 + keptCount);
  assert.equal(keptPart, lines.slice(0, keptCount).join('\n'));
});

test('capSlice: h more slice over max is capped with h more <id> <from>-<to> note', () => {
  const max = 20;
  const lines = numberedLines(30);
  const text = lines.join('\n');
  const input = { cmd: 'more abc123 10-30' };
  const r = capSlice('h', input, text, { max });
  assert.equal(r.capped, true);
  assert.ok(r.next);
  const keptPart = r.text.split('\n[frame slice capped')[0];
  const keptCount = keptPart.split('\n').length;
  assert.ok(keptCount > 0 && keptCount < lines.length);
  const m = /next: h more (\S+) (\d+)-(\d+)\]/.exec(r.text);
  assert.ok(m, r.text);
  assert.equal(m[1], 'abc123');
  assert.equal(Number(m[2]), r.next.from);
  assert.equal(Number(m[3]), r.next.to);
  assert.equal(r.next.from, 10 + keptCount);
  assert.equal(r.next.to, Math.min(30, 10 + keptCount + keptCount - 1));
  assert.ok(r.text.includes(`[frame slice capped at ${max} tokens; next: h more abc123 ${r.next.from}-${r.next.to}]`));
  assert.equal(keptPart, lines.slice(0, keptCount).join('\n'));
});

test('readKey differs by path, offset and limit', () => {
  const base = readKey({ path: 'a.txt' });
  const off = readKey({ path: 'a.txt', offset: 10 });
  const lim = readKey({ path: 'a.txt', limit: 10 });
  const both = readKey({ path: 'a.txt', offset: 10, limit: 10 });
  const other = readKey({ path: 'b.txt' });
  assert.equal(base, 'a.txt||');
  assert.equal(off, 'a.txt|10|');
  assert.equal(lim, 'a.txt||10');
  assert.equal(both, 'a.txt|10|10');
  assert.notEqual(base, off);
  assert.notEqual(base, lim);
  assert.notEqual(off, lim);
  assert.notEqual(off, both);
  assert.notEqual(lim, both);
  assert.notEqual(base, other);
  assert.equal(readKey({ path: 'a.txt', offset: 10, limit: 10 }), both);
});
