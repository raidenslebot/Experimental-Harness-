// The ground check inside the real app: two workers, each in a copy of its own, change one function and one file.
import path from 'node:path'
import fs from 'node:fs'
import { project, VALUES } from '/home/user/eh/.harness/tests/helper.mjs'
import { flat, openSession } from '/home/user/eh/.harness/bench/run.mjs'
const last = [], GUN = 'class Turret {\n  fire(target) {\n    return target;\n  }\n  heat() {\n    return 1;\n  }\n}\n', p = project({ after: (f) => last.push(f) }, { 'src/turret.js': GUN }, { git: true, name: 'h app ', values: { ...VALUES, 'budget.worker': 0 } }); p.h(['setup'])
const said = (b) => b.messages.map((m) => flat(m.content)).join('\n'), REVIEW = 'cover: 1 ask\ncore: run the scenario\nintent: they want it done\nask: run the scenario | "run the scenario"\nbias: none\nscore: 1 | a new request, nothing delivered yet\nshare: 95 | below 200\nnext: harness: go on'
const h = (q, text) => ({ tool: 'mcp__h__h', input: { q, ...(text ? { text } : {}) } }), start = (task, changes) => ({ tool: 'Agent', input: { subagent_type: 'worker', description: `${task}: gun`, prompt: `${task}\n${changes ? `Changes: ${changes}\n` : ''}Do it.`, run_in_background: true, isolation: 'worktree' } })
const cwd = (b) => /(\/[^\n"]*\.claude\/worktrees\/[\w-]+)/.exec(`${flat(b.system)}\n${said(b)}`)?.[1]
const edit = (from, to) => (b) => ({ tool: 'Edit', input: { file_path: `${cwd(b)}/src/turret.js`, old_string: from, new_string: to } }), look = (b) => ({ tool: 'Read', input: { file_path: `${cwd(b)}/src/turret.js` } })
const scenario = { roles: { main: 'MAIN-TASK', one: 'ONE-TASK', two: 'TWO-TASK' }, main: [(b) => h(`focus harness "the proof"\nreview ${[...said(b).matchAll(/h review (M-\w{4}), with/g)].at(-1)?.[1]}`, REVIEW), { tools: [start('ONE-TASK', 'src/turret.js#fire'), start('TWO-TASK')] }, { tools: [start('TWO-TASK', 'src/turret.js#fire')] }, { tools: [start('TWO-TASK', 'src/turret.js#heat')] }, h('ground'), { say: 'At work.' }],
  one: [look, edit('return target;', 'return target.x;'), { tool: 'Bash', input: { command: 'sleep 3', description: 'x' } }, { say: 'DONE. Changed.' }], two: [{ tool: 'Bash', input: { command: 'sleep 1', description: 'x' } }, look, edit('return 1;', 'return 2;'), edit('return target;', 'return null;'), { say: 'DONE. Changed.' }] }
const s = await openSession({ project: p.dir, scenario, args: ['--allowedTools', 'Bash,Edit'], home: p.app, env: { HARNESS_QUIET: '1' } })
await s.say('MAIN-TASK, run the scenario', 60000); await new Promise((r) => setTimeout(r, 5000)); await s.say('SAY again', 30000); await s.close()
const all = s.requests(), end = (r) => said(all.filter((x) => x.role === r).at(-1)?.body || { messages: [] })
for (const r of ['main', 'one', 'two']) console.log(`==== ${r}\n${end(r).split('\n').filter((l) => /Changes|there already|turret\.js|copy|other|at work/i.test(l)).map((l) => l.slice(0, 260)).join('\n')}`)
console.log('errors:', p.errors()); try { console.log(fs.readFileSync(p.at('.harness/state/changes.jsonl'), 'utf8')) } catch { console.log('no changes') } ; for (const r of ['one', 'two']) for (const m of all.filter((x) => x.role === r).at(-1).body.messages) for (const c of Array.isArray(m.content) ? m.content : []) if (c.type === 'tool_use' || c.type === 'tool_result') console.log(r, JSON.stringify(c).slice(0, 700)); for (const f of last) await f()
