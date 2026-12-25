// The light mode as a part of the app: written by setup and repair, removed and put back by h light, and shown by h doctor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project } from './helper.mjs';

const SRC = path.resolve(import.meta.dirname, '../host/light');
const PART = '.claude/skills/harness-light';
const PARTS = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.js'];

test('repair writes the light mode into the app where the project mods are loaded, byte for byte from its source', (t) => {
  const p = project(t);
  assert.equal(p.h(['repair']).code, 0);
  for (const f of PARTS) assert.equal(p.read(`${PART}/${f}`), fs.readFileSync(path.join(SRC, f), 'utf8'), f);
});

test('setup writes the light mode as well', (t) => {
  const p = project(t);
  assert.equal(p.h(['setup']).code, 0);
  for (const f of PARTS) assert.ok(p.exists(`${PART}/${f}`), f);
});

test('installation prepares the directory where the app keeps refused reports', (t) => {
  const p = project(t);
  assert.equal(p.h(['repair']).code, 0);
  assert.ok(p.exists('.harness/state/light/letters'));
});

test('the manifest and the hook registration have the same shape as the force part the app already loads', (t) => {
  const p = project(t);
  p.h(['repair']);
  const forceDir = path.resolve(import.meta.dirname, '../host/force');
  const mine = JSON.parse(p.read(`${PART}/.claude-plugin/plugin.json`));
  const theirs = JSON.parse(fs.readFileSync(path.join(forceDir, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(mine.name, 'harness-light');
  assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort());
  assert.deepEqual(JSON.parse(p.read(`${PART}/hooks/hooks.json`)).modules, ['./register.js']);
});

test('h light off removes the light mode again, and a repair does not put it back', (t) => {
  const p = project(t);
  p.h(['repair']);
  const off = p.h(['light', 'off']);
  assert.equal(off.code, 0, `${off}`);
  assert.equal(p.exists(`${PART}/hooks/register.js`), false);
  assert.equal(p.h(['repair']).code, 0);
  assert.equal(p.exists(`${PART}/hooks/register.js`), false);
});

test('h light on puts the light mode back after it was removed', (t) => {
  const p = project(t);
  p.h(['light', 'off']);
  assert.equal(p.h(['light', 'on']).code, 0);
  for (const f of PARTS) assert.ok(p.exists(`${PART}/${f}`), f);
});

test('doctor says unknown when the light mode is installed and the app has never shown a sign', (t) => {
  const p = project(t);
  p.h(['repair']);
  const d = `${p.h(['doctor'])}`;
  assert.match(d, /light mode is installed/);
  assert.match(d, /unknown/);
  assert.doesNotMatch(d, /the light mode is loaded inside the app/);
});

test('doctor says the light mode is not installed when its files are missing', (t) => {
  const p = project(t);
  p.h(['repair']);
  fs.rmSync(path.join(p.dir, PART, 'hooks/register.js'));
  assert.match(`${p.h(['doctor'])}`, /light mode is not installed in \.claude\/skills\/harness-light\. Run: h repair/);
});

test('doctor says the light mode is removed when it was switched off', (t) => {
  const p = project(t);
  p.h(['light', 'off']);
  assert.match(`${p.h(['doctor'])}`, /light mode is removed\. Run: h light on/);
});

test('the app loading the light mode leaves a sign that doctor shows with its time', async (t) => {
  const p = project(t);
  p.h(['repair']);
  const { register } = await import(`${pathToFileURL(path.join(p.dir, PART, 'hooks/register.js')).href}?install=1`);
  const H = {};
  register((ev, a, b) => { (H[ev] ??= []).push(b ?? a); });
  const $ = { session: { root: async () => p.dir }, fs: { read: async (f) => fs.readFileSync(f, 'utf8'), write: async (f, text) => fs.writeFileSync(f, text) } };
  for (const h of H['session.start']) await h($, {}, async (e) => e);
  assert.ok(p.exists('.harness/state/light.json'), 'the sign is written into the state folder');
  const d = `${p.h(['doctor'])}`;
  assert.match(d, /the light mode is loaded inside the app \(last sign \d{4}-\d{2}-\d{2}T[\d:]+Z\)/);
  assert.doesNotMatch(d, /light mode is installed, but/);
});
