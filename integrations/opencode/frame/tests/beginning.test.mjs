import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hash } from '../core/util.mjs';
import {
  OWN_TOOLS, beginKey, modelKey, schemaOf, schemaHash, snapshot, revalidate, restore,
  deleteOwnTools, beginningFile, loadSession, saveSession,
} from '../core/beginning.mjs';

const BASE = path.join(os.tmpdir(), 'frame-unit');
fs.mkdirSync(BASE, { recursive: true });
const tmp = fs.mkdtempSync(path.join(BASE, 'beginning-'));
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });

function makeTools() {
  return {
    read: { description: 'read files', input: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    grep: { description: 'search contents', input: { type: 'object', properties: { pattern: { type: 'string' } } } },
    glob: { description: 'find files', input: { type: 'object', properties: { pattern: { type: 'string' } } } },
  };
}
function makeSystem() {
  return [
    { type: 'text', text: 'You are a careful judge.' },
    { type: 'text', text: '# Your Model\n- Name: DeepSeek V4.1 Flash' },
  ];
}

test('beginKey includes sessionID and provider/id', () => {
  assert.equal(beginKey('ses_123', { providerID: 'anthropic', id: 'claude-opus-5-6' }), 'ses_123:anthropic/claude-opus-5-6');
  const k = beginKey('abc', { providerID: 'deepseek', id: 'deepseek-flash' });
  assert.ok(k.includes('abc'));
  assert.ok(k.includes('deepseek'));
  assert.ok(k.includes('deepseek-flash'));
  assert.notEqual(
    beginKey('abc', { providerID: 'deepseek', id: 'deepseek-flash' }),
    beginKey('abc', { providerID: 'anthropic', id: 'claude-opus-5-6' }),
  );
  assert.notEqual(
    beginKey('abc', { providerID: 'deepseek', id: 'deepseek-flash' }),
    beginKey('xyz', { providerID: 'deepseek', id: 'deepseek-flash' }),
  );
  assert.equal(modelKey({ providerID: 'anthropic', id: 'claude-opus-5-6' }), 'anthropic/claude-opus-5-6');
});

test('snapshot captures system, tools and schema as deep clones', () => {
  const system = makeSystem();
  const tools = makeTools();
  const at = 1234567890;
  const snap = snapshot({ system, tools, at, flags: { agent: 'judge' } });
  assert.equal(snap.at, at);
  assert.equal(snap.agent, 'judge');
  assert.deepEqual(snap.system, system);
  assert.deepEqual(snap.tools, tools);
  assert.deepEqual(Object.keys(snap.schema), ['glob', 'grep', 'read']);
  for (const n of Object.keys(tools)) assert.equal(snap.schema[n], hash(JSON.stringify(tools[n].input)));
  assert.equal(snap.schemaHash, schemaHash(tools));
  assert.equal(snap.schemaHash, hash(JSON.stringify(schemaOf(tools))));
  assert.equal(snap.ttl, undefined);
  assert.equal(snap.ttlSet, false);
  // later edits to the sources do not touch the snapshot
  tools.read.description = 'MUTATED';
  tools.read.input.properties.extra = { type: 'number' };
  system[0].text = 'MUTATED';
  assert.equal(snap.tools.read.description, 'read files');
  assert.equal(snap.tools.read.input.properties.extra, undefined);
  assert.equal(snap.system[0].text, 'You are a careful judge.');
});

test('restore replaces system byte-identically, deletes added tools, restores changed tools, reports drift', () => {
  const system = makeSystem();
  const tools = makeTools();
  const snap = snapshot({ system, tools, at: 1 });
  const event = {
    system: [
      { type: 'text', text: 'changed part 1' },
      { type: 'text', text: 'changed part 2' },
      { type: 'text', text: 'extra' },
    ],
    tools: {
      read: { description: 'MUTATED description', input: { type: 'object', properties: { path: { type: 'number' } } } },
      grep: structuredClone(tools.grep),
      glob: structuredClone(tools.glob),
      h: { description: 'frame own tool', input: { type: 'object' } },
      brand_new: { description: 'added later', input: { type: 'object' } },
    },
  };
  const drift = restore(event, snap);
  assert.equal(JSON.stringify(event.system), JSON.stringify(snap.system));
  assert.equal(drift.systemChanged, true);
  assert.deepEqual([...drift.toolsAdded].sort(), ['brand_new', 'h']);
  assert.deepEqual(drift.toolsChanged, ['read']);
  assert.equal('h' in event.tools, false);
  assert.equal('brand_new' in event.tools, false);
  assert.deepEqual(Object.keys(event.tools).sort(), ['glob', 'grep', 'read']);
  assert.equal(event.tools.read.description, 'read files');
  assert.deepEqual(event.tools.read.input, tools.read.input);
  assert.equal(JSON.stringify(event.tools.read.input), JSON.stringify(snap.tools.read.input));
  assert.deepEqual(event.tools.grep, snap.tools.grep);
  assert.deepEqual(event.tools.glob, snap.tools.glob);
});

test('restore reports no drift when system and tools already match', () => {
  const system = makeSystem();
  const tools = makeTools();
  const snap = snapshot({ system, tools });
  const event = { system: structuredClone(snap.system), tools: structuredClone(snap.tools) };
  const drift = restore(event, snap);
  assert.deepEqual(drift, { systemChanged: false, toolsAdded: [], toolsChanged: [] });
  assert.equal(JSON.stringify(event.system), JSON.stringify(snap.system));
  assert.deepEqual(event.tools, snap.tools);
});

test('revalidate: a newly added tool (warm-load h case) does not unfreeze', () => {
  const tools = makeTools();
  const snap = snapshot({ system: makeSystem(), tools });
  assert.equal('h' in snap.tools, false);
  const h = { description: 'frame h', input: { type: 'object', properties: { cmd: { type: 'string' } } } };
  const r = revalidate(snap, { ...makeTools(), h });
  assert.deepEqual(r, { ok: true, missing: [], changed: [] });
  const r2 = revalidate(snap, { ...makeTools(), h, extra: { description: 'x', input: {} } });
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.missing, []);
  assert.deepEqual(r2.changed, []);
  assert.deepEqual(revalidate(null, { ...makeTools(), h }), { ok: false, reason: 'no-snapshot' });
});

test('revalidate: a missing frozen tool unfreezes with reason tool-missing', () => {
  const tools = makeTools();
  const snap = snapshot({ system: makeSystem(), tools });
  const current = { grep: structuredClone(tools.grep), glob: structuredClone(tools.glob), h: { description: 'frame h', input: {} } };
  const r = revalidate(snap, current);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'tool-missing');
  assert.deepEqual(r.missing, ['read']);
  assert.deepEqual(r.changed, []);
});

test('revalidate: a changed input schema of a common tool unfreezes with reason schema-changed', () => {
  const tools = makeTools();
  const snap = snapshot({ system: makeSystem(), tools });
  const current = makeTools();
  current.grep.input = { type: 'object', properties: { pattern: { type: 'number' } } };
  const r = revalidate(snap, current);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'schema-changed');
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.changed, ['grep']);
  // a description-only change is not a schema change
  const descOnly = makeTools();
  descOnly.glob.description = 'other words';
  assert.equal(revalidate(snap, descOnly).ok, true);
});

test('deleteOwnTools removes h only', () => {
  assert.deepEqual(OWN_TOOLS, ['h']);
  const tools = { ...makeTools(), h: { description: 'frame tool', input: {} }, edit: { description: 'edit', input: {} } };
  const removed = deleteOwnTools(tools);
  assert.deepEqual(removed, ['h']);
  assert.equal('h' in tools, false);
  for (const n of ['read', 'grep', 'glob', 'edit']) assert.ok(n in tools, n);
  assert.deepEqual(deleteOwnTools(tools), []);
  assert.deepEqual(Object.keys(tools).sort(), ['edit', 'glob', 'grep', 'read']);
});

test('saveSession/loadSession roundtrip persists model snapshots including ttl fields', () => {
  const system = makeSystem();
  const snapA = snapshot({ system, tools: makeTools(), at: 111 });
  snapA.ttl = 3600;
  snapA.ttlSet = true;
  const snapB = snapshot({ system, tools: makeTools(), at: 222 });
  snapB.ttl = 600;
  snapB.ttlSet = true;
  const store = { models: { 'anthropic/claude-opus-5-6': snapA, 'deepseek/deepseek-flash': snapB } };
  const sid = 'ses_roundtrip-1';
  saveSession(tmp, sid, store);
  const file = beginningFile(tmp, sid);
  assert.equal(file, path.join(tmp, `${sid}.json`));
  assert.ok(fs.existsSync(file));
  const loaded = loadSession(tmp, sid);
  assert.equal(loaded.version, 1);
  assert.equal(loaded.sessionID, sid);
  assert.deepEqual(Object.keys(loaded.models).sort(), ['anthropic/claude-opus-5-6', 'deepseek/deepseek-flash']);
  assert.deepEqual(loaded.models['anthropic/claude-opus-5-6'], snapA);
  assert.deepEqual(loaded.models['deepseek/deepseek-flash'], snapB);
  assert.equal(loaded.models['anthropic/claude-opus-5-6'].ttl, 3600);
  assert.equal(loaded.models['anthropic/claude-opus-5-6'].ttlSet, true);
  assert.equal(loaded.models['deepseek/deepseek-flash'].ttl, 600);
  assert.equal(loaded.models['deepseek/deepseek-flash'].ttlSet, true);
  assert.equal(JSON.stringify(loaded.models['anthropic/claude-opus-5-6'].system), JSON.stringify(snapA.system));
  assert.equal(loaded.models['anthropic/claude-opus-5-6'].schemaHash, snapA.schemaHash);
  // missing session returns an empty store
  assert.deepEqual(loadSession(tmp, 'ses_missing'), { version: 1, sessionID: 'ses_missing', models: {} });
  // unsafe session ids map to a safe filename
  assert.equal(beginningFile(tmp, 'a/b:c'), path.join(tmp, 'a_b_c.json'));
});
