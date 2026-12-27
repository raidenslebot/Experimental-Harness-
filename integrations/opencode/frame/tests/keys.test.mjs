import test from 'node:test';
import assert from 'node:assert/strict';
import { secretRequest, loadSecrets, redact, denyPathMatches } from '../core/keys.mjs';

function refused(r, label) {
  assert.equal(r.refuse, true, label);
  assert.equal(r.guard, 'keys-guard', label);
  assert.equal(typeof r.reason, 'string', label);
  assert.ok(r.reason.length > 0, label);
}

test('secretRequest: refuses reading key files, .env and the human ledger', () => {
  refused(secretRequest('read', { path: 'C:/Users/x/.claude/.cgc/deepseek-key' }), 'cgc read');
  refused(secretRequest('read', { path: '.env' }), '.env read');
  refused(secretRequest('read', { path: '.harness/ledger/human/messages.jsonl' }), 'ledger read');
  assert.deepEqual(secretRequest('read', { path: 'src/app.mjs' }), { refuse: false });
});

test('secretRequest: refuses shell reads/prints of env secrets and key files', () => {
  refused(secretRequest('shell', { command: 'echo $env:DEEPSEEK_API_KEY' }), 'env print');
  refused(secretRequest('shell', { command: 'Get-Content C:/x/.claude/.cgc/deepseek-key' }), 'key file read');
  assert.deepEqual(secretRequest('shell', { command: 'node check.mjs' }), { refuse: false });
});

test('secretRequest: grep pattern .cgc refused, glob src/** allowed', () => {
  refused(secretRequest('grep', { pattern: '.cgc' }), 'grep cgc');
  assert.deepEqual(secretRequest('glob', { pattern: 'src/**' }), { refuse: false });
});

test('redact: replaces a given secret literal with [key]', () => {
  assert.equal(redact('token=SUPERSECRET1234', ['SUPERSECRET1234']), 'token=[key]');
  assert.equal(redact('a SUPERSECRET1234 b SUPERSECRET1234 c', ['SUPERSECRET1234']), 'a [key] b [key] c');
});

test('redact: replaces key shapes sk-ant and Bearer', () => {
  assert.equal(redact('key sk-ant-abcdefgh12345678 end', []), 'key [key] end');
  assert.equal(redact('Authorization: Bearer abcdefghijkl123456', []), 'Authorization: Bearer [key]');
});

test('redact: replaces DEEPSEEK_API_KEY= value', () => {
  assert.equal(redact('DEEPSEEK_API_KEY=abcd1234efgh', []), 'DEEPSEEK_API_KEY=[key]');
});

test('loadSecrets skips values shorter than 8', () => {
  assert.deepEqual(loadSecrets({}), []);
  const got = loadSecrets({
    DEEPSEEK_API_KEY: 'short',
    ANTHROPIC_AUTH_TOKEN: 'abcdefg',
    ANTHROPIC_API_KEY: '12345678',
    OPENCODE_PASSWORD: '123456789',
  });
  assert.deepEqual(got, ['123456789', '12345678']);
  assert.equal(got.includes('short'), false);
  assert.equal(got.includes('abcdefg'), false);
  // duplicates collapse, longest first
  assert.deepEqual(loadSecrets({ DEEPSEEK_API_KEY: '12345678', ANTHROPIC_API_KEY: '12345678' }), ['12345678']);
  assert.equal(denyPathMatches('.env'), true);
  assert.equal(denyPathMatches('src/app.mjs'), false);
});
