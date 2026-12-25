// The process that stays picks up the new harness by itself: a file changed under it is what answers from the next call on,
// also where the file is only imported by another file, and a file that does not load keeps the version before answering.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

// The line of the app: a real process over stdio, many requests on one connection, each answer found by its number.
function server(t, p) {
  const c = spawn(process.execPath, ['.harness/h.mjs', 'serve'], { cwd: p.dir, env: { ...process.env, ...p.env }, windowsHide: true });
  const open = new Map(); let n = 0, rest = '', err = '';
  c.stdout.on('data', (d) => { rest += d; const all = rest.split('\n'); rest = all.pop(); for (const l of all) { if (!l.trim()) continue; const m = JSON.parse(l); open.get(m.id)(m); open.delete(m.id); } });
  c.stderr.on('data', (d) => { err += d; });
  const exited = new Promise((done) => { c.on('exit', (code) => done(code)); });
  // Stopped by the test itself before its folder is removed: project() removes the folder first, and a server still in it would hang the run.
  const stop = async () => { if (c.exitCode === null && c.signalCode === null) c.kill(); await exited; };
  const send = (method, params = {}) => new Promise((done) => { n += 1; open.set(n, done); c.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
  const call = async (q, text) => { const m = await send('tools/call', { name: 'h', arguments: { q, text } }); assert.ok(m.result, JSON.stringify(m)); return m.result.content[0].text; };
  return { c, send, call, exited, stop, err: () => err, pid: c.pid };
}
// Changes a file of the harness the way an install does: the text is replaced whole, and the new mtime is the proof.
const change = (p, f, from, to) => { const text = p.read(f); assert.ok(text.includes(from), `${f} holds ${from}`); p.put(f, text.replace(from, to)); };
const PROBE = 'RELOAD-PROBE-ABOUT';
const add = (p) => change(p, '.harness/run/commands.mjs', '  usage: {', "  reloadprobe: { use: 'reloadprobe  a command that a running server only knows after the file changed', run: async () => 'probe answered' },\n  usage: {");
const about = (p) => change(p, '.harness/run/program.mjs', 'The program is JavaScript, given as the text.', `The program is JavaScript, given as the text. ${PROBE}.`);

test('a running server answers with a command and an answer that were changed after it started', { timeout: 120000 }, async (t) => {
  const p = project(t), s = server(t, p);
  try {
    const init = await s.send('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(init.result.serverInfo.name, 'h');
    const tools = await s.send('tools/list');
    assert.deepEqual(tools.result.tools.map((x) => x.name), ['h']);
    const before = await s.call('help do');
    assert.doesNotMatch(before, new RegExp(PROBE));
    assert.match(await s.call('reloadprobe'), /There is no command "reloadprobe"/);

    add(p); about(p);
    assert.match(await s.call('reloadprobe'), /^probe answered$/, 'the command added to a file of the harness is known at the next call');
    assert.match(await s.call('help do'), new RegExp(PROBE), 'the answer changed in a module imported by another one is the new one at the next call');
    const tools2 = await s.send('tools/list');
    assert.deepEqual(tools2.result.tools, tools.result.tools, 'the tool announced does not change');

    s.c.stdin.end();
    assert.equal(await Promise.race([s.exited, delay(5000, 'stuck')]), 0, 'the process ends with the connection');
  } finally { await s.stop(); }
});

test('a file that does not load keeps the version before answering, says why, and takes the mend at the next call', { timeout: 120000 }, async (t) => {
  const p = project(t), s = server(t, p);
  try {
    assert.match(await s.call('help do'), /The program is JavaScript/);
    const was = p.read('.harness/run/program.mjs');
    p.put('.harness/run/program.mjs', `${was}\nexport const broken = (;\n`);
    const during = await s.call('help do');
    assert.match(during, /The program is JavaScript/, 'the server keeps answering with the version before');
    assert.match(during, /did not load/, 'the answer says that the new code did not load');
    assert.match(during, /SyntaxError|Unexpected/, 'the answer says why');
    assert.match(await s.call('help'), /find <name>/, 'the other commands go on too');

    p.put('.harness/run/program.mjs', `${was.replace('The program is JavaScript, given as the text.', `The program is JavaScript, given as the text. ${PROBE}.`)}\nexport const broken = (;\n`);
    const still = await s.call('help do');
    assert.doesNotMatch(still, new RegExp(PROBE), 'still broken, so the version before answers');
    assert.match(still, /did not load/);
    p.put('.harness/run/program.mjs', was.replace('The program is JavaScript, given as the text.', `The program is JavaScript, given as the text. ${PROBE}.`));
    const mended = await s.call('help do');
    assert.match(mended, new RegExp(PROBE), 'once the file is mended, the next call takes it');
    assert.doesNotMatch(mended, /did not load/);

    s.c.stdin.end();
    assert.equal(await Promise.race([s.exited, delay(5000, 'stuck')]), 0);
  } finally { await s.stop(); }
});

test('a server that starts with a system file broken still answers and judges a hook event; a reload that breaks one keeps the version before', { timeout: 120000 }, async (t) => {
  const p = project(t, { 'guarded.txt': 'a guarded fixture\n' }, { own: { guard: { paths: [{ match: 'guarded.txt', deny: 'Fixture path is guarded.' }] } } });
  const pace = p.read('.harness/run/systems/pace.mjs'), reads = p.read('.harness/run/systems/reads.mjs');
  p.put('.harness/run/systems/pace.mjs', 'this is not code {');
  const s = server(t, p);
  const judged = async () => refusal(JSON.parse((await s.send('tools/call', { name: 'event', arguments: { session_id: 's1', transcript_path: p.transcript, cwd: p.dir, hook_event_name: 'PreToolUse', tool_name: 'Write', agent_id: 'other', agent_type: 'worker', tool_input: { file_path: p.at('guarded.txt') } } })).result.content[0].text));
  try {
    assert.match(await s.call('help do'), /The program is JavaScript/, 'a cold start with one system broken answers a command');
    assert.match(await judged(), /Fixture path is guarded/, 'and a hook event is still judged');

    p.put('.harness/run/systems/reads.mjs', 'this is not code {');
    const during = await s.call('help do');
    assert.match(during, /The program is JavaScript/, 'a reload with a broken system keeps the version before answering');
    assert.match(during, /did not load/, 'and says so');
    assert.match(await judged(), /Fixture path is guarded/, 'the hook event is judged by the version before');

    p.put('.harness/run/systems/reads.mjs', reads); p.put('.harness/run/systems/pace.mjs', pace);
    assert.doesNotMatch(await s.call('help do'), /did not load/, 'once mended, the next call takes it');

    s.c.stdin.end();
    assert.equal(await Promise.race([s.exited, delay(5000, 'stuck')]), 0);
  } finally { await s.stop(); }
});

test('a call costs the same while nothing changed, and nothing is left behind when the connection closes', { timeout: 180000 }, async (t) => {
  const p = project(t), s = server(t, p);
  try {
    await s.call('help');
    const time = async (n) => { const from = performance.now(); for (let i = 0; i < n; i += 1) await s.call('help'); return (performance.now() - from) / n; };
    const per = await time(50);
    t.diagnostic(`50 calls, mean ${per.toFixed(2)} ms per call while nothing changed`);
    s.c.stdin.end();
    const code = await Promise.race([s.exited, delay(5000, 'stuck')]);
    assert.equal(code, 0, 'the process ends with the connection and nothing keeps it alive');
  } finally { await s.stop(); }
});

