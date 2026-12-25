// Runs the real program against a scripted model: node --test keeper.test.mjs   (CLAUDE_PROGRAM = path of the program)
import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process'; import { after, describe, test } from 'node:test'; import { fileURLToPath } from 'node:url';
import { call, off, on, configOf, began, look } from './keeper.mjs'; import { startMock } from './mock.mjs';
const KEEPER = fileURLToPath(new URL('./keeper.mjs', import.meta.url)), PROGRAM = process.env.CLAUDE_PROGRAM || fs.realpathSync(execFileSync('which', ['claude'], { encoding: 'utf8' }).trim());
const nap = (ms) => new Promise((r) => { setTimeout(r, ms); }), used = [];
const until = async (f, what, ms = 25000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`waited in vain: ${what}`); await nap(50); } };
const flat = (b) => JSON.stringify(b.messages), alive = (p) => Boolean(began(p));
async function house(steps = 6, change = {}, scenario = null) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'keeper-')), dir = path.join(top, 'keeper'), project = path.join(top, 'project'), log = path.join(top, 'log.jsonl'); fs.mkdirSync(dir); fs.mkdirSync(project);
  const slow = (i) => ({ tool: 'Bash', input: { command: `sleep 0.4; echo step ${i}` } }), mock = await startMock({ scenario: scenario || { roles: { mind: 'MIND' }, mind: [...Array.from({ length: steps }, (_, i) => slow(i)), { say: 'FINISHED' }] }, logFile: log, project });
  const config = { program: PROGRAM, project, permission: 'acceptEdits', most: 5, memory: 100, rest: 0, tries: 2, pause: 0.2, grace: 5, back: true, trail: 3, letter: 64, ceiling: 'leader.json', effort: { worker: 'medium', odd: 'low' }, roles: { worker: ['--model', 'claude-haiku-5-5', '--setting-sources', '', '--strict-mcp-config', '--tools', 'Bash', '--allowedTools', 'Bash'], odd: ['--no-such-flag'] }, env: { CLAUDE_CONFIG_DIR: path.join(top, 'app'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${mock.port}`, ANTHROPIC_API_KEY: 'dummy', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', IS_SANDBOX: '1' }, ...change };
  const set = (o) => fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(Object.assign(config, o))); set({}); const leader = (effort) => fs.writeFileSync(path.join(dir, 'leader.json'), JSON.stringify({ effort })); leader('high');
  const h = { top, dir, set, leader, ask: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.role === 'mind') : []), hand: (name, text = 'MIND long job', role = 'worker') => call(dir, { do: 'hand', name, text, role }), who: async (n) => (await call(dir, { do: 'list' })).minds.find((m) => m.name === n), news: (wait = 25) => call(dir, { do: 'news', wait }), file: (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) };
  h.at = (n, count) => until(() => h.ask().filter((r) => flat(r.body).includes(n)).length >= count, `${n} at step ${count}`);
  used.push(async () => { await off(dir); mock.close(); fs.rmSync(top, { recursive: true, force: true }); }); return h;
}
after(async () => { for (const u of used) await u().catch(() => {}); });
const knock = (h, headers, body = '{"do":"list"}') => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: h.file('door.json').port, method: 'POST', headers }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }); q.on('error', no); q.end(body); });

describe('keeper', { concurrency: 4 }, () => {
  test('hands work, reports back, and wakes the same process for the next piece', async () => {
    const h = await house(2); await h.hand('Ada'); const [r] = await h.news(); assert.equal(r.text, 'FINISHED'); assert.equal(r.what, 'report'); assert.equal(r.jobs.length, 1);
    const a = await h.who('Ada'); assert.equal(a.state, 'primed'); const before = h.ask().length; await nap(1500); assert.equal(h.ask().length, before, 'waiting asks the model nothing');
    await h.hand('Ada', 'MIND more'); await h.news(); assert.equal((await h.who('Ada')).pid, a.pid); assert.deepEqual(await h.news(0), [], 'news come once');
  });
  test('a message during work reaches the next step, and one report closes both', async () => {
    const h = await house(6); await h.hand('Ada'); await h.at('MIND', 2); await h.hand('Ada', 'STEER left'); const [r] = await h.news(); assert.equal(r.jobs.length, 2);
    const i = h.ask().findIndex((q) => flat(q.body).includes('STEER left')); assert.ok(i > 0 && i < 6, `seen in request ${i}`); assert.equal((await h.who('Ada')).open, 0);
  });
  test('a mind that waits for helpers of its own reports only once they have answered', async () => {
    const help = (n, s) => ({ tool: 'Agent', input: { description: n, prompt: `KID ${n}: sleep ${s}`, subagent_type: 'general-purpose', run_in_background: true } });
    const h = await house(0, {}, { roles: { mind: 'MIND', kid: 'KID' }, mind: [{ tools: [help('one', 1), help('two', 3)] }, { say: 'both are at work' }, { say: 'one is here' }, { say: 'FINISHED' }], kid: [{ tool: 'Bash', input: { command: 'sleep 2' } }, { say: 'kid done' }] });
    const role = ['--model', 'claude-haiku-5-5', '--setting-sources', '', '--strict-mcp-config', '--tools', 'Bash,Agent', '--allowedTools', 'Bash,Agent']; h.set({ roles: { worker: role } });
    await h.hand('Ada'); await until(() => h.file('minds.json').Ada?.helpers === 2, 'two helpers'); assert.equal((await h.who('Ada')).state, 'working');
    const [r, ...more] = await h.news(); assert.notEqual(r.text, 'both are at work'); assert.equal(r.jobs.length, 1); assert.ok(r.usage.out > 0); assert.equal(more.length, 0); await nap(500); const a = h.file('minds.json').Ada; assert.equal(a.helpers, 0); assert.equal(a.state, 'primed');
  });
  test('a crashed mind comes back with all it knew and finishes', async () => {
    const h = await house(8); await h.hand('Ada'); await h.at('MIND', 4); const { pid } = await h.who('Ada'), old = h.ask().at(-1).body.messages.length; process.kill(-pid, 'SIGKILL');
    const [r] = await h.news(); assert.equal(r.text, 'FINISHED'); const back = h.ask().find((q) => flat(q.body).includes('ended in the middle')); assert.ok(back.body.messages.length >= old, 'nothing forgotten'); assert.notEqual((await h.who('Ada')).pid, pid);
  });
  test('a mind that can not run is given up after the allowed tries, and somebody is told', async () => {
    const h = await house(); await h.hand('Odd', 'MIND x', 'odd'); const [r] = await h.news(); assert.equal(r.what, 'down'); assert.match(r.text, /Crashed 3 times.*no-such-flag/s); assert.equal((await h.who('Odd')).state, 'down');
  });
  test('the keeper itself is killed: it returns alone, and the work is finished by one process', async () => {
    const h = await house(9); await h.hand('Ada'); await h.at('MIND', 3); const { pid } = await h.who('Ada'), was = h.file('door.json').pid; process.kill(was, 'SIGKILL');
    await until(() => { try { return h.file('door.json').pid !== was; } catch { return false; } }, 'a new keeper'); const [r] = await h.news(); assert.equal(r.text, 'FINISHED'); assert.ok(!alive(pid)); assert.notEqual((await h.who('Ada')).pid, pid);
  });
  test('without `back` a broken keeper stays down until the next command', async () => {
    const h = await house(9, { back: false }); await h.hand('Ada'); await h.at('MIND', 3); const was = h.file('door.json').pid; process.kill(was, 'SIGKILL'); await nap(2500); assert.equal(h.file('door.json').pid, was, 'nobody took its place');
    assert.equal((await h.news())[0].text, 'FINISHED'); assert.notEqual(h.file('door.json').pid, was);
  });
  test('the end of whoever started it reaches nobody', async () => {
    const h = await house(9), code = `import{call}from${JSON.stringify(KEEPER)};await call(${JSON.stringify(h.dir)},{do:'hand',name:'Ada',text:'MIND long job',role:'worker'});setInterval(()=>{},1000)`;
    const boss = spawn(process.execPath, ['--input-type=module', '-e', code], { detached: true, stdio: 'ignore' }); await h.at('MIND', 3); process.kill(-boss.pid, 'SIGKILL'); const [r] = await h.news(); assert.equal(r.text, 'FINISHED');
  });
  test('the switch ends everything at once, keeps it off, and nobody loses anything', async () => {
    const h = await house(20); await h.hand('Ada'); await h.hand('Bo', 'MIND second job'); await h.at('second', 3); const pids = [(await h.who('Ada')).pid, (await h.who('Bo')).pid, h.file('door.json').pid], t = Date.now();
    assert.match(await off(h.dir), /Ada.*Bo/); assert.ok(Date.now() - t < 5000); for (const p of pids) assert.ok(!alive(p)); const n = h.ask().length; await nap(2000); assert.equal(h.ask().length, n); await assert.rejects(h.hand('Ada'), /switched off/);
    on(h.dir); assert.equal((await h.who('Ada')).state, 'stopped'); await nap(1500); assert.equal(h.ask().length, n, 'on alone starts nobody'); await h.hand('Ada', 'MIND go on'); await h.at('go on', 1); const m = flat(h.ask().at(-1).body); assert.match(m, /step 1/); assert.match(m, /in the middle of this work/);
  });
  test('the switch works while the keeper hangs', async () => {
    const h = await house(20); await h.hand('Ada'); await h.at('MIND', 2); const { pid } = await h.who('Ada'), k = h.file('door.json').pid; process.kill(k, 'SIGSTOP'); await off(h.dir); assert.ok(!alive(pid)); assert.ok(!alive(k));
  });
  test('stopping one leaves the others alone', async () => {
    const h = await house(8); await h.hand('Ada'); await h.hand('Bo', 'MIND second job'); await h.at('second', 2); const { pid } = await h.who('Ada'); await call(h.dir, { do: 'stop', name: 'Ada' }); await until(() => !alive(pid), 'Ada ends'); const [r] = await h.news(); assert.equal(r.name, 'Bo'); assert.equal((await h.who('Ada')).state, 'stopped');
  });
  test('only the holder of the key gets in', async () => {
    const h = await house(); await call(h.dir, { do: 'ping' }); const { port, key } = h.file('door.json'), good = { authorization: `Bearer ${key}`, host: `127.0.0.1:${port}` };
    assert.equal(await knock(h, good), 200); assert.equal(await knock(h, {}), 403); assert.equal(await knock(h, { ...good, authorization: `Bearer ${'0'.repeat(64)}` }), 403); assert.equal(await knock(h, { ...good, origin: 'http://127.0.0.1' }), 403); assert.equal(await knock(h, { ...good, host: 'evil.example' }), 403);
    assert.equal(await knock(h, good, '{"do":"constructor"}'), 400); assert.equal(await knock(h, good, 'x'.repeat(70000)), 400); assert.equal(fs.statSync(path.join(h.dir, 'door.json')).mode & 0o77, 0);
  });
  test('most and the pace decide who works; what waits says why and starts by itself', async () => {
    const h = await house(3, { most: 1 }); await h.hand('Ada'); await h.hand('Bo', 'MIND second job'); assert.match((await h.who('Bo')).why, /most is 1/); assert.deepEqual([(await h.news())[0].name, (await h.news())[0].name], ['Ada', 'Bo']);
    const pace = path.join(h.dir, 'pace.json'); fs.writeFileSync(pace, JSON.stringify({ run: 0, why: '95% used', until: Date.now() + 2500 })); h.set({ pace: 'pace.json' }); const n = h.ask().length; await h.hand('Ada', 'MIND third'); assert.match((await h.who('Ada')).why, /95% used/); assert.equal(h.ask().length, n); assert.equal((await h.news())[0].name, 'Ada', 'goes on after the reset');
    fs.rmSync(pace); await h.hand('Ada', 'MIND fourth'); assert.match((await h.who('Ada')).why, /can't be read/);
  });
  test('after the computer was off nobody starts alone', async () => {
    const h = await house(9); await h.hand('Ada'); await h.at('MIND', 3); const { pid } = await h.who('Ada'); await off(h.dir); on(h.dir); const f = path.join(h.dir, 'minds.json'), all = h.file('minds.json'); Object.assign(all.Ada, { state: 'working', pid, began: 'long ago' }); fs.writeFileSync(f, JSON.stringify(all)); fs.writeFileSync(path.join(h.dir, 'boot.json'), '{"boot":1000}');
    const n = h.ask().length; const [r] = await h.news(); assert.equal(r.what, 'cut'); await nap(1200); assert.equal(h.ask().length, n); assert.equal((await h.who('Ada')).state, 'cut');
  });
  test('a primed mind goes to disk after its rest and returns whole', async () => {
    const h = await house(2, { rest: 0.01 }); await h.hand('Ada'); await h.news(); await until(async () => (await h.who('Ada')).state === 'banked', 'Ada in the bank'); await h.hand('Ada', 'MIND again'); await h.news(); assert.match(flat(h.ask().at(-1).body), /step 1.*again/s);
  });
  test('a display sees every step, also when the keeper hangs or is off', async () => {
    const h = await house(6); assert.deepEqual(look(h.dir).minds, []); assert.equal(look(h.dir).keeper, false, 'looking starts nobody');
    await h.hand('Ada'); await h.at('MIND', 3); const k = h.file('door.json').pid; process.kill(k, 'SIGSTOP'); let v = look(h.dir); assert.equal(v.minds[0].state, 'working'); assert.match(v.minds[0].step.text, /Bash: sleep/); assert.equal(v.minds[0].task, 'MIND long job'); process.kill(k, 'SIGCONT');
    await h.news(); v = look(h.dir).minds[0]; assert.equal(v.state, 'primed'); assert.equal(v.report, 'FINISHED'); assert.equal(v.steps.length, 3); assert.ok(v.size > 0 && v.spent.out > 0);
    await off(h.dir); v = look(h.dir); assert.equal(v.on, false); assert.equal(v.keeper, false); assert.equal(v.minds[0].state, 'banked');
  });
  test('effort changes while a mind lives, everything said before stays, and nobody works above the leader', async () => {
    const h = await house(8), level = () => h.ask().at(-1).body.output_config.effort, said = () => h.ask().at(-1).body.messages.filter((m) => m.output_config).map((m) => m.output_config.effort).join('>');
    await h.hand('Ada'); await h.at('MIND', 2); assert.equal(level(), 'medium'); assert.match(await call(h.dir, { do: 'effort', name: 'Ada', level: 'max' }), /works at high .* not at max/);
    h.leader('low'); await until(() => level() === 'low', 'the ceiling reaches a mind at work'); assert.equal(said(), 'medium>low'); assert.equal(look(h.dir).minds[0].effort, 'low');
    const all = await h.news(); await nap(1500); all.push(...await h.news(0)); assert.equal(all.length, 1, 'the ceiling makes no report of its own');
    h.leader('high'); const { pid } = await h.who('Ada'); await h.hand('Ada', 'MIND more'); await h.news(); assert.equal(level(), 'high'); assert.equal((await h.who('Ada')).pid, pid);
    fs.rmSync(path.join(h.dir, 'leader.json')); await h.hand('Ada', 'MIND again'); await h.news(); assert.equal(level(), 'low', 'an unknown ceiling is the lowest');
    h.set({ roles: { worker: ['--effort', 'max'], odd: [] } }); assert.throws(() => configOf(h.dir), /escape the ceiling/);
  });
  test('a reader that leaves takes no news along', async () => {
    const h = await house(3); await h.hand('Ada'); const c = new AbortController(), lost = call(h.dir, { do: 'news', wait: 20 }, { signal: c.signal }); await nap(300); c.abort(); await assert.rejects(lost); assert.equal((await h.news())[0].text, 'FINISHED');
  });
  test('says what is undecided and refuses to work without permission checks', async () => {
    const h = await house(); h.set({ most: undefined }); assert.throws(() => configOf(h.dir), /most \(number\)/); h.set({ most: 1, permission: 'bypassPermissions' }); assert.throws(() => configOf(h.dir), /never works without/); h.set({ permission: 'auto', roles: { w: ['--dangerously-skip-permissions'] } }); assert.throws(() => configOf(h.dir), /never works without/);
  });
});
