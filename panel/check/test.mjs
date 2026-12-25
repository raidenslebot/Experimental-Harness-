// node test.mjs <harness checkout>     the panel against a real harness project, real programs and a real reader, in a stand-in
// for the app. Every line says what was really seen.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { app } from './stand.mjs'
const DIR = path.resolve(import.meta.dirname, '../harness-panel'), SRC = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms)), CHECKED = /found it working|Not fully|not connected|switched off or in need/
const make = () => JSON.parse(execFileSync(process.execPath, [path.join(import.meta.dirname, 'live-project.mjs'), SRC], { encoding: 'utf8' }).trim().split('\n').at(-1))
let bad = 0, n = 0; const test = async (name, fn) => { n++; try { await fn(); console.log('ok    ' + name) } catch (e) { bad++; console.log('FAIL  ' + name + '\n      ' + String(e.stack).split('\n').slice(0, 6).join('\n      ')) } }
const P = make(), SP = path.join(os.tmpdir(), 'space-test-' + process.pid), env = { CLAUDE_CONFIG_DIR: P.app, HARNESS_SPACE_DIR: SP }, open = async (o = {}) => { const a = await app({ dir: DIR, cwd: P.cwd, record: P.record, session: P.session, env, ...o }); await a.begin(); return a }, state = (f) => path.join(P.cwd, '.harness/state', f)
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

await test('/harness opens it, shows what the record holds, and closes it again with its reader', async () => {
  const a = await open(); assert.equal(a.$.command.known.name, 'harness'); assert.equal(a.$.command.known.immediate, true); assert.deepEqual(await a.type(), {}); const t = await a.until((x) => CHECKED.test(x)); for (const w of ['Outpost Harness', 'Who is at work', 'Ada: One writer at a time for every save', 'how long does a save hold the game now?', 'This week', '43%', 'score, of 1,000']) assert.ok(t.includes(w), w)
  const kid = [...a.children][0].pid; assert.equal(a.children.size, 1); await a.type(); assert.equal(a.isOpen(), false); await wait(6200); assert.equal(a.children.size, 0); assert.equal(alive(kid), false); a.end()
})
await test('its numbers are those of the record, counted another way', async () => {
  let steps = 0, failed = 0; const files = [P.record, ...fs.readdirSync(P.record.replace(/\.jsonl$/, '') + '/subagents').filter((f) => f.endsWith('.jsonl')).map((f) => P.record.replace(/\.jsonl$/, '') + '/subagents/' + f)]
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)) { const x = JSON.parse(l); for (const b of Array.isArray(x.message?.content) ? x.message.content : []) { if (b.type === 'tool_use') steps++; if (b.type === 'tool_result' && b.is_error) failed++ } }
  const a = await open(); await a.type(); const t = await a.until('steps taken'), ls = t.split('\n'); assert.equal(ls[ls.indexOf('steps taken') - 1], String(steps)); assert.equal(ls[ls.indexOf('steps failed') - 1], String(failed)); a.end()
})
await test('a message leads to what was done after it, a step opens word for word, one button leads back', async () => {
  const a = await open(); await a.type(); await a.until('Your messages'); const said = async (w) => (await a.keys('said-')).find(([, l]) => l.includes(w))[0]; await a.press(await said('never blocks')); let t = await a.text(); assert.ok(t.includes('What was done after it')); assert.match(t, /12 steps, 2 failed until your next message/); assert.ok(!t.includes('Run the tests that write at once'))
  const own = await a.keys('step-'); await a.press(own.find(([, l]) => l.startsWith('Wrote to Ada'))[0]); t = await a.until('What it handed over'); await a.press('back'); t = await a.text(); assert.ok(t.includes('Your messages')); await a.press('mind-ada1'); t = await a.until('Tokens written'); assert.ok(t.includes('What it did, newest first')); await a.press((await a.keys('step-')).find(([, l]) => l.startsWith('Changed ledger.js'))?.[0] || (await a.keys('same-')).find(([, l]) => l.startsWith('Changed ledger.js'))[0]); t = await a.until('withLock'); assert.ok(t.includes('-ledger.push(x)')); a.end()
})
await test('a new step shows by itself within two seconds', async () => {
  const a = await open(); await a.type(); await a.until('steps taken'); const t = new Date().toISOString(); fs.appendFileSync(P.record, JSON.stringify({ type: 'assistant', timestamp: t, message: { id: 'new1', role: 'assistant', content: [{ type: 'tool_use', id: 'tu_new', name: 'Bash', input: { command: 'x', description: 'A step nobody saw before' } }], usage: { output_tokens: 5 } } }) + '\n'); await a.until('A step nobody saw before', 2000); a.end()
})
await test('the space opens for this very chat, once, and a second press uses the same server', async () => {
  const a = await open(); await a.type(); await a.until('steps taken'); const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'bin-')); fs.writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh\necho "$1" >> ${bin}/seen\n`, { mode: 0o755 }); a.end()
  const b = await open({ env: { ...env, PATH: bin + ':' + process.env.PATH } }); await b.type(); await b.until('steps taken'); await b.press('page'); await b.until('It is open there'); const one = JSON.parse(fs.readFileSync(SP + '/server.json')); await b.press('page'); await wait(400); const two = JSON.parse(fs.readFileSync(SP + '/server.json')); assert.equal(one.pid, two.pid)
  const seen = fs.readFileSync(bin + '/seen', 'utf8').trim().split('\n'); assert.equal(seen.length, 2); const u = new URL(seen[0]); assert.equal(u.searchParams.get('chat'), P.session); assert.equal(u.hostname, 'localhost')
  const go = await fetch(seen[0], { redirect: 'manual' }); assert.equal(go.status, 302); const live = await fetch(u.origin + '/live?' + new URLSearchParams({ chat: P.session }), { headers: { cookie: go.headers.get('set-cookie').split(';')[0] } }), rd = live.body.getReader(); let got = ''; while (!got.includes('event: scene')) got += Buffer.from((await rd.read()).value).toString(); await rd.cancel(); assert.ok(got.includes(P.session)); b.end()
  spawnSync(process.execPath, ['/home/user/pc/panel/live/server.mjs', '--leave'], { env: { ...process.env, ...env } }); await wait(300); await assert.rejects(fetch(u.origin + '/here'))
})
await test('without the page on this computer the space is there all the same, only the way to the browser is missing', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-')); fs.cpSync(DIR, d, { recursive: true }); fs.rmSync(d + '/space.json', { force: true }); const a = await app({ dir: d, cwd: P.cwd, record: P.record, session: P.session, env }); await a.begin(); await a.type(); const t = await a.until('steps taken'); assert.ok(!t.includes('Open it in the browser')); assert.equal(await a.find('page'), null); assert.ok(await a.find('space')); a.end()
})
await test('places and the full stop go through the harness, the stop only after a second press', async () => {
  const a = await open(); await a.type(); await a.until('Stop everybody'); await a.press('more-worker'); await a.until('29 places'); await a.press('fewer-worker'); await a.until('28 places'); await a.press('stop'); assert.equal(fs.existsSync(state('off.json')), false); await a.press('stop-no'); assert.equal(await a.find('stop-now'), null); await a.press('stop'); await a.press('stop-now'); assert.equal(fs.existsSync(state('off.json')), true); await a.until('Everybody is stopped since'); await a.press('go'); assert.equal(fs.existsSync(state('off.json')), false); await a.until((t) => !t.includes('Everybody is stopped since')); a.end()
})
await test('a damaged status file is called damaged, and the rest stays', async () => {
  const keep = fs.readFileSync(state('panel.json')); const a = await open(); fs.writeFileSync(state('panel.json'), '{"score": 5, "tie'); await a.type(); const t = await a.until('status file is damaged'); assert.ok(t.includes('steps taken')); fs.writeFileSync(state('panel.json'), keep); await a.until((x) => !x.includes('damaged')); a.end()
})
await test('a harness that has fallen silent while the chat went on is named', async () => {
  const keep = fs.readFileSync(state('panel.json')), o = JSON.parse(keep); fs.writeFileSync(state('panel.json'), JSON.stringify({ ...o, at: Date.now() - 40 * 6e4 })); const a = await open(); await a.type(); await a.until('The harness has said nothing since'); fs.writeFileSync(state('panel.json'), keep); a.end()
})
await test('fields that are missing are left out, not made up', async () => {
  const keep = fs.readFileSync(state('panel.json')); fs.writeFileSync(state('panel.json'), '{}'); const lim = fs.readFileSync(state('limits.json')); fs.rmSync(state('limits.json')); const a = await open(); await a.type(); const t = await a.until('no score yet'); assert.ok(t.includes('No reading yet')); assert.ok(!/undefined|NaN|null/.test(t)); assert.equal(await a.find('more-worker'), null); fs.writeFileSync(state('panel.json'), keep); fs.writeFileSync(state('limits.json'), lim); a.end()
})
await test('switched off with "harness off" it says how to switch it on', async () => { fs.writeFileSync(state('silent.json'), '{"at":"x"}'); const a = await open(); await a.type(); await a.until('write in the chat: harness on'); assert.equal(await a.find('stop'), null); fs.rmSync(state('silent.json')); a.end() })
await test('a separate working copy shows its main project', async () => {
  const w = P.cwd + '-copy'; execFileSync('git', ['worktree', 'add', '-q', w], { cwd: P.cwd }); const a = await open({ cwd: w }); await a.type(); const t = await a.until('Stop everybody'); assert.ok(t.includes('separate working copy')); assert.ok(t.includes('Outpost Harness')); a.end(); execFileSync('git', ['worktree', 'remove', '--force', w], { cwd: P.cwd })
})
await test('a chat without a harness shows itself and says what is missing', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-')); const a = await open({ cwd: d }); await a.type(); const t = await a.until('This project has no harness'); assert.ok(t.includes('Who is at work')); assert.ok(!t.includes('Is it working?')); assert.ok(!t.includes('score')); a.end()
})
await test('a brand-new chat with no record yet', async () => { const a = await open({ record: null }); await a.type(); const t = await a.until('Nothing has happened in this chat yet'); assert.ok(!/undefined|NaN/.test(t)); a.end() })
await test('another chat: everything of the first one is gone', async () => {
  const Q = make(), a = await open(); await a.type(); await a.until('Your messages'); await a.press((await a.keys('said-'))[1][0]); Object.assign(a.$.state, { cwd: Q.cwd, record: Q.record, session: 'other-chat-0001' }); await wait(5400); const t = await a.until('steps taken'); assert.ok(!t.includes('What was done after')); assert.ok(a.log.some((l) => l.includes(Q.record))); await wait(5500); assert.equal(a.children.size, 1); a.end(); for (const x of [Q.cwd, Q.app]) fs.rmSync(x, { recursive: true, force: true })
})
await test('without Node.js the panel says so', async () => { const a = await open({ node: '/no/such/node' }); await a.type(); await a.until('It needs Node.js on this computer'); assert.ok(await a.find('again')); a.end() })
await test('the word beside the message box fits the room, and moves below only when there is none', async () => {
  const a = await open(); await wait(300); const at = async (r) => { const x = await a.beside(r); return x.type === 'engine' ? null : x.props.children[0] }; assert.match(await at(30), /at work$/); assert.match(await at(4), /^● \d$/); assert.equal(await at(1), '●'); assert.deepEqual(await a.mode(), []); assert.equal(await at(0), null); assert.match((await a.mode())[0], /at work$/); a.end()
})
await test('closed, it starts no program and reads one small file', async () => { const a = await open(); await wait(5300); assert.equal(a.log.length, 0); a.end() })
await test('every size and both looks of the panel hold the app’s rules', async () => { for (const [c, p] of [[28, 'dock'], [48, 'inline'], [30, 'widget'], [150, 'full'], [104, 'dock']]) { const a = await open({ columns: c, placement: p }); await a.type(); await a.until('Outpost'.slice(0, p === 'widget' ? 0 : 7)); for (const k of ['checks', 'over', 'stepped', 'score', 'days']) if (await a.find(k)) await a.press(k); await a.pane(); a.end() } })
await test('nothing in it calls anybody an AI, agent, model or bot', async () => { const a = await open(); await a.type(); await a.until((x) => CHECKED.test(x)); for (const k of ['checks', 'over', 'stepped']) if (await a.find(k)) await a.press(k); const t = (await a.text()).replace(/The app’s|the app’s/g, ''); assert.ok(!/\b(?:AI|agents?|models?|bots?|Claude)\b/i.test(t), /.{20}\b(?:AI|agents?|models?|bots?|Claude)\b.{20}/i.exec(t)?.[0]); a.end() })
for (const d of [P.cwd, P.app, SP]) fs.rmSync(d, { recursive: true, force: true })
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0)
