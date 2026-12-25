// Proves the harness inside the real app, with a scripted server in the place of everyone who thinks: no account, no cost,
// ten seconds. What only the app can make true is tried once each: that its events arrive and their answers count, that the
// tool knows who asks, that the mod holds, what everyone reads before their task, and how long it takes. h doctor asks for
// it after every new version of the app: node .harness/bench/app.mjs [--show]   (--show: each line about the reader left)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { now, STATE, writeJson } from '../core/util.mjs';
import { unsaid } from '../grow/lint.mjs';
import { project } from '../tests/helper.mjs';
import { flat, openSession, summarise } from './run.mjs';

// Stands between the app and the process that stays, and writes down what passes, with its time.
function between(log, command) {
  const c = spawn(process.execPath, command, { stdio: ['pipe', 'pipe', 'inherit'] }), note = (from, to) => { let rest = ''; from.on('data', (d) => { rest += d; const all = rest.split('\n'); rest = all.pop(); for (const l of all) if (l.trim()) { const m = JSON.parse(l), a = m.params?.arguments; fs.appendFileSync(log, `${JSON.stringify({ t: performance.timeOrigin + performance.now(), id: m.id, asks: m.method && (a?.hook_event_name || m.params?.name || m.method), tool: a?.tool_name, who: a?.agent_id })}\n`); } to.write(d); }); };
  note(process.stdin, c.stdin); note(c.stdout, process.stdout);
  process.stdin.on('end', () => c.stdin.end()); c.on('exit', (code) => process.exit(code ?? 0));
}

const lines = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');
const FILES = { 'src/engine/parser.js': lines(60, (i) => `export function part${i}(a, b) {\n  return a + b + ${i};\n}`), 'src/engine/small.js': 'export const small = 1;\n', 'say.mjs': 'for (let i = 0; i < 900; i++) console.log(i === 500 ? "src/a.c:7: error: missing semicolon" : `compiling module ${i}`);\n', 'CLAUDE.md': '# Rules of this place\nKeep the borders.\n' };
const TASK = { main: 'MAIN-TASK', worker: 'ONE-TASK', second: 'TWO-TASK', manager: 'LEAD-TASK', scout: 'LEARN-TASK', artist: 'DRAW-TASK', dreamer: 'DREAM-TASK', judge: 'Read and score.' };
const REVIEW = 'cover: 1 ask\ncore: run the scenario\nintent: they want it done\nask: run the scenario | "run the scenario"\nbias: they may want more than that\nneutral: 1 | a plain request, nothing held against the work\nscore: 1 | a new request, nothing delivered yet\nshare: 95 | below 200\nnext: harness: go on';
const bash = (command) => ({ tool: 'Bash', input: { command, description: 'x' } }), h = (q, text) => ({ tool: 'mcp__h__h', input: { q, ...(text ? { text } : {}) } }), say = (text) => ({ say: text });
const said = (b) => b.messages.map((m) => flat(m.content)).join('\n'), review = (b) => h(`focus harness "the proof"\nreview ${[...said(b).matchAll(/h review (M-\w{4}), with/g)].at(-1)?.[1]}`, REVIEW);
const start = (role, task = TASK[role]) => ({ tool: 'Agent', input: { subagent_type: role, description: `${role}: the proof`, prompt: `${task} Look at \`src/engine/parser.js\`.\nChanges: nothing`, run_in_background: true } });

export async function prove() {
  const last = [], p = project({ after: (f) => last.push(f) }, FILES, { git: true, name: 'h app ' }), log = p.at('between.jsonl'), checks = [], check = (name, ok, more = '') => checks.push({ name, ok: !!ok, more });
  p.h(['setup']);
  const mcp = JSON.parse(p.read('.mcp.json')); mcp.mcpServers.h.args = [import.meta.filename, 'between', log, ...mcp.mcpServers.h.args]; p.put('.mcp.json', JSON.stringify(mcp));
  const others = fs.readdirSync(p.at('.claude/agents')).map((f) => path.basename(f, '.md')).filter((r) => TASK[r] && r !== 'worker'), first = (b) => /agentId: (\w+)/.exec(said(b))?.[1] || 'none';
  const turns = {
    one: [bash('echo early'), review, { tools: [h('find part1'), { tool: 'Read', input: { file_path: p.at('src/small.js') } }] }, bash('node say.mjs'), { tools: [start('worker'), start('worker', TASK.second), ...others.map((r) => start(r))] }, (b) => ({ tools: [{ tool: 'TaskStop', input: { task_id: first(b) } }, bash('cd src/engine && pwd')] }), say('It is in `src/engine/nowhere.js:4`.'), say('They are at work.')],
    two: [review, h('minds'), say('Heard.')], three: [review, bash('echo back'), say('Heard again.')],
  };
  const main = [(b) => { const i = b.messages.findLastIndex((m) => m.role === 'user' && /(?:MAIN-TASK|SAY) \w+,/.test(flat(m.content))), steps = turns[[...flat(b.messages[i]?.content).matchAll(/(?:MAIN-TASK|SAY) (\w+),/g)].at(-1)?.[1]] || [say('Good.')], s = steps[Math.min(b.messages.slice(i + 1).filter((m) => m.role === 'assistant').length, steps.length - 1)]; return typeof s === 'function' ? s(b) : s; }];
  const scenario = { roles: TASK, main, worker: [h('find part2\nfocus work "mine"'), bash('sleep 3'), say('DONE. Changed `src/engine/parse.js:4`. All tests pass.'), say('DONE. Looked at `src/engine/parser.js:4`. Nothing was changed.')], second: [h('find part3'), bash('sleep 2'), say('DONE. Looked at `src/engine/small.js:1`.')], ...Object.fromEntries(others.map((r) => [r, [say('DONE. Nothing.')]])) };
  const s = await openSession({ project: p.dir, scenario, args: ['--allowedTools', 'Bash'], home: p.app, env: { HARNESS_QUIET: '1' } }), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  await s.say(`${TASK.main} one, run the scenario`, 90000); await wait(5500);
  await s.say('SAY two, run the scenario', 90000);
  const { pid } = JSON.parse(p.read('.harness/state/serve.json')); process.kill(pid); await wait(300);
  await s.say('SAY three, run the scenario', 90000); await s.close();

  const requests = s.requests(), all = Object.fromEntries(Object.keys(TASK).map((r) => [r, requests.filter((x) => x.role === r).map((x) => x.body)])), end = Object.fromEntries(Object.entries(all).map(([r, b]) => [r, b.length ? said(b.at(-1)) : ''])), begin = (r) => all[r][0];
  const version = s.all.find((m) => m.subtype === 'init')?.claude_code_version || '', passed = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), took = {};
  const open = new Map(); for (const x of passed) if (x.asks) open.set(x.id, x); else if (open.has(x.id)) { const q = open.get(x.id); open.delete(x.id); (took[q.asks] ||= []).push(x.t - q.t); }
  const events = new Set(Object.keys(took)), system = (b) => flat(b.system), state = (f) => { try { return JSON.parse(p.read(`.harness/state/${f}`)); } catch { return null; } };
  check('the tool h is there from the first step', begin('main').tools.some((t) => t.name === 'mcp__h__h'));
  check('the orders of tier 1 are in force', /You are tier 1/.test(said(begin('main'))));
  check('the first message is noted before anything else happens', /M-\w{4} is recorded/.test(said(begin('main'))));
  check('nothing is done before the review', /is not reviewed yet/.test(end.main));
  check('a wrong path is put right on the way', /export const small = 1/.test(end.main));
  check('a long output keeps its error and little else', /missing semicolon/.test(end.main) && !/compiling module 450\b/.test(end.main));
  check('a mind at work is not ended', /is not ended by anyone here/.test(end.main));
  check('an answer that names what isn\'t there goes back', /nowhere\.js does not exist/.test(end.main));
  check('two minds ask at once, and each is known', /part2/.test(end.worker) && /part3/.test(end.second) && /Only tier 1/.test(end.worker) && !/Only tier 1/.test(end.main));
  check('a report that names what isn\'t there goes back', all.worker.length > 3 && /parse\.js/.test(end.worker));
  check('a message is heard wherever tier 1 stands', /M-\w{4} is recorded/.test(end.main.split('SAY two,')[1] || ''));
  check('a process that was ended is back with the next event', (took.initialize || []).length === 2 && /^back$/m.test(end.main));
  check('the mod is loaded and measures', state('force.json')?.on && state('heat/main.json')?.spent > 0 && state('carried.json')?.tools);
  check('every event arrives', ['PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop'].every((e) => events.has(e)), [...events].join(' '));
  check('only the harness\'s own roles are offered', !/^- (?:general-purpose|Explore|Plan)\b/m.test(said(begin('main'))));
  check('every role started', others.every((r) => all[r].length), others.filter((r) => !all[r].length).join(' '));
  check('the harness wrote no error', !p.errors(), p.errors().slice(0, 300));
  const words = unsaid(), about = new Map();
  for (const [r, b] of Object.entries(all)) if (b.length) for (const l of `${system(b[0])}\n${said(b[0])}`.split('\n')) { words.lastIndex = 0; if (words.test(l)) about.set(l.trim(), [...(about.get(l.trim()) || []), r]); }
  for (const f of last) await f();
  return { version, checks, took, sizes: summarise(requests).filter((x, i, a) => TASK[x.role] && a.findIndex((y) => y.role === x.role) === i), about };
}

if (process.argv[2] === 'between') between(process.argv[3], process.argv.slice(4));
else if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const { version, checks, took, sizes, about } = await prove(), bad = checks.filter((c) => !c.ok), mid = (t) => t.sort((a, b) => a - b)[Math.floor(t.length / 2)].toFixed(1);
  writeJson(path.join(STATE, 'app.json'), { at: now(), version, broken: bad.map((c) => c.name) });
  console.log([`${checks.length - bad.length} of ${checks.length} hold in version ${version} of the app.`, ...bad.map((c) => `BROKEN: ${c.name}${c.more ? ` (${c.more})` : ''}`),
    `Milliseconds, the middle one and the slowest: ${Object.entries(took).filter(([k]) => /^(?:[A-Z]|h$)/.test(k)).map(([k, t]) => `${k} ${mid(t)}/${t.at(-1).toFixed(1)}`).join(', ')}`,
    `Carried before any work, characters / 4: ${sizes.map((x) => `${x.role} ${x.total} (orders ${x.system}, ${x.toolCount} tools ${x.tools}, talk ${x.messages})`).join('; ')}`,
    `Lines about the reader that are left: ${about.size}${process.argv.includes('--show') ? `\n${[...about].map(([l, r]) => `[${r.join(' ')}] ${l.slice(0, 220)}`).join('\n')}` : ' (--show)'}`].join('\n'));
  process.exitCode = bad.length ? 1 : 0;
}
