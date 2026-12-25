// The watch and the newest message name what has nobody on it. A mind the app ended on an error is a fault mendable now, and it is
// said by itself, with no field set by hand. Declared standing lines and that fault stay above a newer message. Each test runs the
// harness in its own folder, so nothing of the project it runs in is read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { staffing } from '../lead/minds.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = (p) => pathToFileURL(fileURLToPath(new URL(p, import.meta.url))).href;
// A fresh home and state folder, with a project file that declares the given standing lines.
function world(standing) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-above-'));
  fs.mkdirSync(path.join(dir, 'home'));
  fs.writeFileSync(path.join(dir, 'home', 'project.json'), JSON.stringify({ standing }));
  fs.mkdirSync(path.join(dir, 'state'));
  return dir;
}
// Runs a script in a child process with the folder's home and state, and returns what it printed as JSON.
function run(dir, body) {
  const script = `const L = () => import(${JSON.stringify(here('../lead/minds.mjs'))});\n${body}`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE: path.join(dir, 'state') }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').at(-1));
}
const agent = (dir) => ({ agent_id: 'mind-1', agent_type: 'worker', session_id: 'sess-1', transcript_path: path.join(dir, 'main.jsonl') });
// A mind the app ends: it is started, then cut off, and the notice is read back in the same process.
const ended = (dir, stop) => `const { noteAgent, gapLines } = await L();
const { cutOff } = await import(${JSON.stringify(here('../run/systems/minds.mjs'))});
const i = ${JSON.stringify(agent(dir))};
noteAgent('start', i, { task: 'usage notes' });
await cutOff({ ...i, ${stop} });
console.log(JSON.stringify(gapLines(undefined, [])));`;

test('a mind the app ended on an error is said as a fault nobody is on, with no field set by hand', () => {
  const dir = world([]);
  const got = run(dir, ended(dir, "error: 'API error: overloaded', last_assistant_message: 'The index step failed.'"));
  assert.ok(got.some((l) => /^Mend now, nobody on it: ended by the app: The index step failed\./.test(l)), JSON.stringify(got));
});

test('a mind the app ended without an error (a limit) leaves no fault to mend, so the notice is silent', () => {
  const dir = world([]);
  assert.deepEqual(run(dir, ended(dir, '')), []);
});

test('a declared standing line with nobody on it is kept above the newest message', () => {
  const dir = world(['usage notes']);
  const got = run(dir, `const { kept } = await import(${JSON.stringify(here('../run/systems/human.mjs'))});
console.log(JSON.stringify(kept()));`);
  assert.equal(got, 'Line of work with nobody on it: usage notes');
});

test('nothing declared, nothing broken: the notice above a message is silent', () => {
  const dir = world([]);
  const got = run(dir, `const { kept } = await import(${JSON.stringify(here('../run/systems/human.mjs'))});
console.log(JSON.stringify(kept()));`);
  assert.equal(got, '');
});

test('the newest message is shown after the notice above it, in the same note list', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../run/systems/human.mjs', import.meta.url)), 'utf8');
  assert.match(src, /e\.notes\.push\(kept\(\), sheet\(rec,/);
});

test('a fault leaves when a live mind under the same name is on it; the other faults stay', () => {
  const rows = [
    { id: 'a', name: 'Ada', stopped: 5, trouble: [{ t: 1, text: 'taken up', mend: true }] },
    { id: 'b', name: 'Ada', stopped: 0, trouble: [] },
    { id: 'c', name: 'Bo', stopped: 6, trouble: [{ t: 2, text: 'still open', mend: true }] },
  ];
  assert.deepEqual(staffing(rows, []).faults.map((f) => f.text), ['still open']);
});

test('the watch reads the stopped minds too, so a fault is said', () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../lead/minds.mjs', import.meta.url)), 'utf8');
  assert.match(src, /staffing\(look\(\{ all: true \}\), \[\]\)\.faults/);
});
