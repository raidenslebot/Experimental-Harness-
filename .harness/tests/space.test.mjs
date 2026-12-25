// The disk is a budget, and a folder is named when another harness reaches into it. Silent while there is room and nothing reaches in.
// The temp folder and the harness state are scratch folders for this file, so a run never touches the copies of the real temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'h-test-space-'));
process.env.TEMP = process.env.TMP = SCRATCH; process.env.HARNESS_STATE = path.join(SCRATCH, 'state');
process.on('exit', () => fs.rmSync(SCRATCH, { recursive: true, force: true }));

const mod = (f) => import(pathToFileURL(path.join(import.meta.dirname, '..', f)).href);
const scratch = (t, name) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), name)); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('a folder with only our own hook is not named for it', async (t) => {
  const { reachedBy } = await mod('prove/reach.mjs'), home = scratch(t, 'h-test-home-'), folder = scratch(t, 'h-test-clean-');
  const was = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = home;
  fs.mkdirSync(path.join(folder, '.claude'));
  fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: `node "${path.join(import.meta.dirname, '..', 'h.mjs')}" hook` }] }] } }));
  try { assert.doesNotMatch(reachedBy(folder), new RegExp(`hook in ${folder.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`)); } finally { process.env.CLAUDE_CONFIG_DIR = was; }
});

test('a hook of another harness in the folder is named by its folder', async (t) => {
  const { reachedBy } = await mod('prove/reach.mjs'), home = scratch(t, 'h-test-home-'), folder = scratch(t, 'h-test-planted-');
  fs.mkdirSync(path.join(folder, '.claude'));
  fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "C:/tools/otherharness/hook.js" stop' }] }] } }));
  const was = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = home;
  try { assert.match(reachedBy(folder), /Another harness reaches into .*, by otherharness[,:].*hook in .*settings\.json/); } finally { process.env.CLAUDE_CONFIG_DIR = was; }
});

test('the disk is quiet while there is room, and tight when the line is raised above what is free', async () => {
  const { tight } = await mod('prove/space.mjs'), was = process.env.HARNESS_SPACE_LOW;
  try {
    delete process.env.HARNESS_SPACE_LOW; assert.equal(tight(), '');
    process.env.HARNESS_SPACE_LOW = String(2 ** 60); assert.match(tight(), /The disk is tight/);
  } finally { if (was === undefined) delete process.env.HARNESS_SPACE_LOW; else process.env.HARNESS_SPACE_LOW = was; }
});

test('what the harness made in the temp folder is moved to a bin and back; a fresh copy and a folder not made by the harness stay', async () => {
  const { clear, back } = await mod('prove/space.mjs');
  const mine = fs.mkdtempSync(path.join(os.tmpdir(), 'h-gate-test-')), fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'h-gate-fresh-')), other = fs.mkdtempSync(path.join(os.tmpdir(), 'not-ours-'));
  fs.writeFileSync(path.join(mine, 'f.txt'), 'x'); const old = new Date(Date.now() - 3600e3); fs.utimesSync(mine, old, old);
  const id = clear().match(/h space back (\S+)/)[1];
  assert.ok(!fs.existsSync(mine), 'moved away'); assert.ok(fs.existsSync(fresh), 'a copy of the last ten minutes stays'); assert.ok(fs.existsSync(other), 'something else stays');
  back(id); assert.equal(fs.readFileSync(path.join(mine, 'f.txt'), 'utf8'), 'x');
  for (const d of [mine, fresh, other]) fs.rmSync(d, { recursive: true, force: true });
});
