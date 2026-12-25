// A real harness project with a chat in it, driven through the harness's own code the way the app does it: its test helper
// sends the events and writes the records in the app's form. What the harness says about it is its own doing.
//   node live-project.mjs <harness checkout> [seconds to go on]     prints the folder and the record, then keeps working
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const [,, src, secs = '0'] = process.argv
const H = await import(pathToFileURL(path.join(src, '.harness/tests/helper.mjs')).href)
const ends = [], t = { after: (f) => ends.push(f) }
const p = H.project(t, { 'src/ledger.js': 'export const ledger = []\nexport function add(x) { ledger.push(x) }\n', 'src/window.js': 'export const open = () => 1\n', 'README.md': '# Outpost\n' }, { git: true, own: { name: 'Outpost', harness: 'Outpost Harness' }, name: 'outpost-' })
const S = '0f5a1c22-7b1e-4a7e-9f57-3f1d2c6b8a01', c = p.chat(S), M = 6e4, T0 = Date.now() - 58 * M
let n = 0; const iso = (min) => new Date(T0 + min * M).toISOString()
const use = (name, input) => ({ type: 'tool_use', id: 'toolu_' + (++n), name, input })
const lines = (f, rows) => p.lines(f, rows)
const does = (file, min, name, input, back = 'done', bad = false, took = 0.05, out = 220) => { const u = use(name, input); lines(file, [H.step('m' + n, { output_tokens: out }, [u], iso(min)), { ...H.result(u.id, back, bad), timestamp: iso(min + took) }]); return u.id }
const talks = (file, min, text, over = true) => { n++; const s = H.step('m' + n, { output_tokens: 90 }, [{ type: 'text', text }], iso(min)); if (over) s.message.stop_reason = 'end_turn'; lines(file, [s]) }
const you = (min, text) => lines(c.transcript, [{ ...H.asked(text, iso(min)), uuid: 'u' + n }])
const tell = (text) => c.hook('UserPromptSubmit', { prompt: text })
fs.mkdirSync(path.dirname(c.transcript), { recursive: true })
lines(c.transcript, [{ type: 'ai-title', aiTitle: 'Outpost: stable saves' }])
c.hook('SessionStart', { source: 'startup' })
fs.writeFileSync(p.at('.harness/state/limits.json'), JSON.stringify({ at: Date.now() - 2 * M, limits: [{ kind: 'five_hour', percentUsed: 64, resetsAt: new Date(Date.now() + 3.1 * 36e5).toISOString() }, { kind: 'seven_day', percentUsed: 43, resetsAt: new Date(Date.now() + 90 * 36e5).toISOString() }] }))
const L = c.transcript
you(0, 'the saves break when two outposts write at once. find out why and fix it for good'); tell('the saves break when two outposts write at once. find out why and fix it for good')
does(L, 0.6, 'Read', { file_path: p.at('src/ledger.js') }, 'export const ledger'); does(L, 1.1, 'mcp__h__ask', { q: 'uses ledger' }, 'src/ledger.js:2')
does(L, 2, 'Grep', { pattern: 'writeFile' }); does(L, 3.2, 'Bash', { command: 'node --test', description: 'Run the tests that write at once' }, 'not ok 3 - two writers\n  expected 2, got 1', true, 0.6)
c.ask('summon "Ada" --tier manager --field "saves and locks"', 'Careful, reads the failing case before the code.'); c.ask('summon "Bram" --tier worker --field "tests"', 'Writes the smallest test that shows it.'); c.ask('summon "Cleo" --tier manager --field "windows"', 'Looks at what the player sees.')
const birth = (id, role, name, say, min, by) => { const r = c.birth(id, role, say, { prompt: say + '. Ada, Bram and Cleo know the rest. Files: src/ledger.js', by }); const u = use('Agent', { subagent_type: role, description: say, name, prompt: say + '. Ada, Bram and Cleo know the rest. Files: src/ledger.js' }); u.id = 'toolu_' + id; const owner = by ? c.agentFile(by.agent_id) : L; lines(owner, [H.step('b' + id, { output_tokens: 300 }, [u], iso(min))]); const f = c.agentFile(id); fs.rmSync(f, { force: true }); lines(f, [H.asked(say, iso(min))]); c.meta(id, { agentType: role, toolUseId: 'toolu_' + id, description: say, name, spawnDepth: by ? 2 : 1, ...(by ? { parentAgentId: by.agent_id } : {}) }); return { f, r } }
const ada = birth('ada1', 'manager', 'Ada', 'One writer at a time for every save', 5); const bram = birth('bram1', 'worker', 'Bram', 'A test with two writers that fails today', 8, { agent_id: 'ada1', agent_type: 'manager' }), cleo = birth('cleo1', 'manager', 'Cleo', 'What the player sees while a save waits', 12)
if (process.env.TALK) console.error(ada.r, bram.r, cleo.r)
for (let i = 0; i < 26; i++) { const at = 6 + i * 1.9; does(ada.f, at, ['Read', 'Grep', 'Edit', 'Bash'][i % 4], [{ file_path: p.at('src/ledger.js') }, { pattern: 'lock(' + i }, { file_path: p.at('src/ledger.js'), old_string: 'ledger.push(x)', new_string: 'withLock(() => ledger.push(x))' }, { command: 'node --test', description: 'Run the save tests again' }][i % 4], i % 11 === 3 ? 'not ok 1' : 'ok', i % 11 === 3) }
for (let i = 0; i < 17; i++) does(bram.f, 9 + i * 1.4, i % 3 ? 'Bash' : 'Write', i % 3 ? { command: 'node --test tests/two.test.js', description: 'Two writers, run ' + i } : { file_path: p.at('tests/two.test.js'), content: "test('two writers', () => {})\n" }, i % 5 === 1 ? 'not ok 1 - two writers\n  lost one of 2 entries' : 'ok 1', i % 5 === 1)
talks(bram.f, 34, 'The test is in tests/two.test.js and fails on the old code: 1 of 2 entries is lost.'); c.hook('SubagentStop', { agent_id: 'bram1', agent_type: 'worker', last_assistant_message: 'done', agent_transcript_path: bram.f, stop_hook_active: false })
for (let i = 0; i < 12; i++) does(cleo.f, 13 + i * 1.2, i % 4 === 2 ? 'Edit' : 'Read', { file_path: p.at('src/window.js'), ...(i % 4 === 2 ? { old_string: '1', new_string: '2' } : {}) })
talks(cleo.f, 29, 'While a save waits, the button now says so.'); c.hook('SubagentStop', { agent_id: 'cleo1', agent_type: 'manager', last_assistant_message: 'done', agent_transcript_path: cleo.f, stop_hook_active: false })
you(31, 'nice. and make sure it never blocks the game while it waits'); tell('nice. and make sure it never blocks the game while it waits')
does(L, 31.5, 'mcp__h__ask', { q: 'review M-1' }, 'Not saved: the reason is missing', true); does(L, 32, 'mcp__h__ask', { q: 'review M-1' }, 'Saved.'); does(L, 33, 'SendMessage', { to: 'Ada', summary: 'never block the game', message: 'x' }); talks(L, 34.5, 'Ada has the lock. Next is making the wait invisible to the game.')
for (let i = 0; i < 9; i++) does(L, 36 + i * 2, i % 2 ? 'Bash' : 'Read', i % 2 ? { command: 'node bench.js', description: 'How long a save holds the game' } : { file_path: p.at('src/window.js') }, '16 ms', i === 5)
you(55, 'how long does a save hold the game now?'); tell('how long does a save hold the game now?')
does(L, 55.6, 'Bash', { command: 'node bench.js --long', description: 'Measure the longest save' }, 'longest: 2 ms'); talks(L, 56.4, '2 ms at most, down from 480 ms.', false)
c.hook('PostToolUse', { tool_name: 'Read', tool_use_id: 'x1', tool_input: { file_path: p.at('src/window.js') }, tool_response: 'x' })
p.h(['panel']); (await import('node:child_process')).spawnSync(process.execPath, ['.harness/h.mjs', 'background'], { cwd: p.dir, env: { ...process.env, ...p.env } })
console.log(JSON.stringify({ cwd: p.dir, record: c.transcript, app: p.app, session: S }))
const stop = Date.now() + Number(secs) * 1e3; let i = 0
while (Date.now() < stop) { await new Promise((r) => setTimeout(r, 1500)); const at = (Date.now() - T0) / M; i++; does(i % 3 ? ada.f : L, at, i % 2 ? 'Bash' : 'Read', i % 2 ? { command: 'node --test', description: 'Two writers for a minute, round ' + i } : { file_path: p.at('src/ledger.js') }, i % 7 === 4 ? 'not ok 2 - lost an entry' : 'ok', i % 7 === 4, 0.01); c.hook('PostToolUse', { tool_name: 'Read', tool_use_id: 'y' + i, tool_input: { file_path: p.at('src/window.js') }, tool_response: 'x', ...(i % 3 ? { agent_id: 'ada1', agent_type: 'manager' } : {}) }) }
if (Number(secs)) for (const f of ends) await f()
process.exit(0)
