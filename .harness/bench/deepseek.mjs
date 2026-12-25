// Proves inside the real app that a mind which DeepSeek answers is a mind like any other. Two scripted servers stand in, one
// for the plan and one for DeepSeek: no account, no key, no cost, about half a minute. node .harness/bench/deepseek.mjs [--show]
import fs from 'node:fs';
import path from 'node:path';
import { project } from '../tests/helper.mjs';
import { startMock } from './mock.mjs';
import { flat, openSession } from './run.mjs';

const KEY = `sk-${Date.now().toString(36)}-only-for-this-proof`, wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const bash = (command) => ({ tool: 'Bash', input: { command, description: 'x' } }), h = (q, text) => ({ tool: 'mcp__h__h', input: { q, ...(text ? { text } : {}) } }), say = (text) => ({ say: text });
const said = (b) => b.messages.map((m) => flat(m.content)).join('\n'), system = (b) => flat(b.system);
const REVIEW = 'cover: 1 ask\ncore: run the scenario\nintent: they want it done\nask: run the scenario | "run the scenario"\nbias: they may want more than that\nneutral: 1 | a plain request; they stopped the work before to try the stop itself, nothing is held against the work\nscore: 1 | a new request, nothing delivered yet\nshare: 95 | below 200\nnext: harness: go on';
// Which message still waits for its review, and how many steps of its own script a turn has taken apart from reviews.
const calls = (m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_use' && /(?:^|\n)review /.test(c.input?.q || '')).map((c) => /review (M-\w{4})/.exec(c.input.q)[1]);
const open = (b) => { const done = new Set(b.messages.flatMap(calls)); return [...said(b).matchAll(/(?:h review (M-\w{4}), with|Next to review: (M-\w{4})|message (M-\w{4}) is not reviewed)/g)].map((m) => m[1] || m[2] || m[3]).findLast((id) => !done.has(id)); };
const start = (role, description, task) => ({ tool: 'Agent', input: { subagent_type: role, description, prompt: `${task} Look at \`src/a.js\`.\nChanges: nothing`, run_in_background: true } });
const ids = (b) => [...said(b).matchAll(/(ds[0-9a-f]{12})/g)].map((m) => m[1]), write = (to, message) => ({ tool: 'SendMessage', input: { to, message, summary: 'x' } });

export async function prove({ show = false } = {}) {
  const last = [], p = project({ after: (f) => last.push(f) }, { 'src/a.js': 'export function part1(a) {\n  return a;\n}\n', 'CLAUDE.md': '# Rules of this place\nKeep the borders.\n', '.claude/settings.json': '{"permissions":{"allow":["Bash"]}}' }, { git: true, name: 'h deep seek ' }), checks = [], check = (name, ok, more = '') => checks.push({ name, ok: !!ok, more: String(more).slice(0, 1200) });
  p.h(['setup']); p.lines(p.at('.harness/ledger/values.jsonl'), [{ at: '2026-01-02T00:00:00Z', name: 'deepseek.patience', value: 0.05, why: 'test', by: 'test' }, { at: '2026-01-02T00:00:00Z', name: 'budget.worker', value: 0, why: 'test', by: 'test' }]);
  const turns = {
    zero: [start('manager', 'lead from the plan', 'PLEAD-TASK'), say('They lead.'), say('Heard the plan.')],
    one: [{ tools: [start('worker', 'look at one', 'ONE-TASK'), start('manager', 'lead two', 'LEAD-TASK')] }, say('They are at work.'), say('Heard.'), say('Heard again.')],
    two: [(b) => write(/The report of (ds\w{12}), worker/.exec(said(b))?.[1] || 'none', 'One more look, please.'), say('Asked.'), say('Heard the second.')],
    three: [start('worker', 'sleep long', 'LONG-TASK'), bash('sleep 30'), say('It runs.')],
    four: [(b) => write(ids(b).at(-1), 'Go on.'), say('Good.')],
    five: [start('worker', 'busy there', 'BUSY-TASK'), say('It runs.'), say('Heard five.')],
    six: [start('worker', 'no money', 'POOR-TASK'), say('It runs.'), say('Heard six.')],
  };
  const main = [(b) => { const id = open(b); if (id) return h(`focus harness "the proof"\nreview ${id}`, REVIEW); const i = b.messages.findLastIndex((m) => m.role === 'user' && /MAIN-TASK \w+,/.test(flat(m.content))), steps = turns[[...flat(b.messages[i]?.content).matchAll(/MAIN-TASK (\w+),/g)].at(-1)?.[1]] || [say('Good.')], s = steps[Math.min(b.messages.slice(i + 1).filter((m) => m.role === 'assistant' && !calls(m).length).length, steps.length - 1)]; return typeof s === 'function' ? s(b) : s; }];
  // Somebody who leads on the plan since before it ran low, and needs one more after that.
  const plead = [bash(`until [ -f go ]; do sleep 0.1; done`), start('worker', 'under the plan', 'UNDER-TASK'), h('wait'), (b) => say(`DONE. Mine says: ${/the word is (crane)/.exec(said(b))?.[1] || 'nothing'}, \`src/a.js:1\`.`)];
  let busy = 0;
  const there = { roles: { one: 'ONE-TASK', lead: 'LEAD-TASK', below: 'BELOW-TASK', long: 'LONG-TASK', busy: 'BUSY-TASK', poor: 'POOR-TASK', under: 'UNDER-TASK' },
    under: [bash('sleep 1; echo under'), say('DONE. Looked at `src/a.js:1`: the word is crane.')],
    one: [h('find part1\nvalues set', 'answer.size = 99999 | mine now'), bash('node .harness/h.mjs values set "answer.size = 88888 | mine now"'), bash('env; echo "seat:$HARNESS_SEAT"'), bash('echo $DEEPSEEK_API_KEY'), write('main', 'Which of the two borders?'), say('DONE. Looked at `src/a.js:1`. The secret word is heron.'), say('DONE. Second look at `src/a.js:2`: the word is still heron.')],
    lead: [start('worker', 'below', 'BELOW-TASK'), say('They are at work.'), say('DONE. My people looked at `src/a.js:1`.')], below: [bash('sleep 1; echo below'), say('DONE. Looked at `src/a.js:1`.')],
    long: [bash('sleep 60')], busy: [() => { busy += 1; return busy < 7 ? { fail: { status: 503, type: 'overloaded_error', message: 'Service is too busy' } } : say('DONE. Looked at `src/a.js:1` after the rush.'); }],
    poor: [{ fail: { status: 402, type: 'billing_error', message: `Insufficient Balance for ${KEY}` } }] };
  const log = p.at('deepseek.jsonl'), deep = await startMock({ scenario: there, logFile: log, project: p.dir });
  const s = await openSession({ project: p.dir, scenario: { roles: { main: 'MAIN-TASK', plead: 'PLEAD-TASK' }, main, plead }, home: p.app, args: ['--allowedTools', 'Bash'], env: { HARNESS_QUIET: '1', DEEPSEEK_API_KEY: KEY, HARNESS_DEEPSEEK_URL: `http://127.0.0.1:${deep.port}` } });
  const asked = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []), heard = () => { const b = s.requests().filter((r) => r.role === 'main').at(-1)?.body; return b ? said(b) : ''; };
  const until = async (re, ms = 25000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (re.test(heard())) return true; return false; };
  await s.say('MAIN-TASK zero, run the scenario', 60000);
  const on = await s.say('deepseek on'), first = asked().length;
  check('the human switches it on in the chat, and nobody is asked', /From now on every new tier 2 and tier 3 mind starts on DeepSeek/.test(JSON.stringify(on)) && s.requests().every((r) => !said(r.body).includes('deepseek on')), JSON.stringify(on.at(-1)));
  fs.writeFileSync(p.at('go'), '');
  check('who leads on the plan stays there, and hears whom they start on DeepSeek', await until(/Mine says: crane/) && asked().some((r) => r.role === 'under'), JSON.stringify(s.requests().filter((r) => r.role === 'plead').at(-1)?.body.messages.slice(-3)).slice(0, 1500));
  await s.say('MAIN-TASK one, run the scenario', 60000);
  check('a start says that it goes on elsewhere, and no such mind asks the plan', await until(/This is no error: ds\w{12} is at work on it now, on DeepSeek, because the human switched it on/), heard().slice(-600));
  check('the report wakes tier 1 by itself', await until(/The report of ds\w{12}, worker on DeepSeek[^]*heron/));
  check('a lead there reports once its own people have', await until(/The report of ds\w{12}, manager on DeepSeek[^]*My people looked/), heard().slice(-800));
  check('a question reaches tier 1', /ds\w{12} \(worker on DeepSeek\) says: Which of the two borders/.test(heard()));
  const one = asked().filter((r) => r.role === 'one'), end = said(one.at(-1).body), begin = one[0].body;
  check('it has the role, the tools and the task of its tier', /You do one task, completely/.test(system(begin)) && begin.tools.some((t) => t.name === 'mcp__h__h') && /You are reached as ds\w{12}/.test(said(begin)) && !/You are tier 1/.test(`${system(begin)}${said(begin)}`) && !/Keep the borders/.test(said(begin)), said(begin).slice(0, 1500));
  check('DeepSeek is asked by its own names, and hears nothing about this computer', asked().every((r) => r.model === 'deepseek-flash' && !r.body.metadata && !r.body.context_management), [...new Set(asked().map((r) => r.model))]);
  check('its thinking is as deep as the harness decided', begin.output_config?.effort === 'xhigh', JSON.stringify(begin.output_config));
  check('it finds things like everybody, and decides nothing for tier 1, by tool or by shell', /src\/a\.js/.test(end) && (end.match(/Only tier 1 does that/g) || []).length >= 2 && !/99999|88888/.test(p.read('.harness/ledger/values.jsonl')), end.slice(0, 1500));
  check('it never holds the key', /seat:ds\w{12}/.test(end) && !asked().some((r) => JSON.stringify(r.body).includes(KEY)) && /That key belongs to the human alone/.test(end));
  await s.say('MAIN-TASK two, run the scenario', 60000);
  check('a message goes on where it was, with everything it knew', await until(/still heron/) && asked().filter((r) => r.role === 'one').at(-1).body.messages.length > begin.messages.length + 8, heard().slice(-500));
  s.say('MAIN-TASK three, run the scenario', 60000).catch(() => {});
  for (let n = 0; n < 150 && !asked().some((r) => r.role === 'long'); n += 1) await wait(100);
  await wait(1200); s.interrupt(); await wait(2500); const then = [asked().length, s.requests().length]; await wait(2000);
  check('the human\'s stop holds them too, and nothing is spent after it', then[0] === asked().length && then[1] === s.requests().length && /held/.test(p.h(['deepseek'])), p.h(['deepseek']));
  await s.say('MAIN-TASK four, run the scenario', 60000);
  const more = asked().length; for (let n = 0; n < 100 && asked().length <= more; n += 1) await wait(100);
  await s.say('deepseek stop'); await wait(1500);
  check('one word in the chat holds them too, and they had gone on after the message', /works for|worker ds\w{12} "sleep long": held \(held by the human\)/.test(p.h(['deepseek'])) && asked().filter((r) => r.role === 'long').length > 1, p.h(['deepseek']));
  check('with the next message tier 1 hears who was held', /On DeepSeek, not at work any more and with everything they know: ds\w{12} "sleep long", held by the human's stop/.test(heard()), heard().slice(-900));
  await s.say('MAIN-TASK five, run the scenario', 60000);
  check('while DeepSeek is too busy it goes on trying', await until(/after the rush/, 40000), `${busy} ${heard().slice(-500)}`);
  await s.say('MAIN-TASK six, run the scenario', 60000);
  check('without a balance nothing is lost, and the plan is not used instead', await until(/could not go on: the balance at DeepSeek is used up\. Nothing is lost/), heard().slice(-500));
  const plan = s.requests(), state = p.h(['deepseek']);
  check('the plan answered only tier 1 and whoever was there before', plan.every((r) => ['main', 'other', 'plead'].includes(r.role)) && !plan.some((r) => /ONE-TASK Look/.test(JSON.stringify(r.body.messages[0]))), [...new Set(plan.map((r) => r.role))]);
  check('what it cost is counted apart', /Cost, apart from the plan: \$0\.\d+ for \d+ steps/.test(state), state);
  await s.close(); deep.close();
  const all = fs.readdirSync(p.at('.harness/state'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)), app = fs.readdirSync(p.app, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'requests.jsonl').map((f) => path.join(f.parentPath, f.name));
  check('the key is in no file', ![...all, ...app].some((f) => fs.readFileSync(f).includes(KEY)), [...all, ...app].filter((f) => fs.readFileSync(f).includes(KEY)));
  check('the harness wrote no error', !p.errors(), p.errors().slice(0, 600));
  if (show) console.log(end.split('\n').filter((l) => /tier 1|PreToolUse|ANTHROPIC|DEEPSEEK|seat:|CLAUDE|HARNESS/.test(l)).map((l) => l.slice(0, 300)).join('\n'), state, `\n${asked().slice(first).map((r) => `${r.n} ${r.role}`).join(', ')}\n`, s.said.err.slice(0, 500));
  for (const f of last) await f();
  return checks;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const checks = await prove({ show: process.argv.includes('--show') }), bad = checks.filter((c) => !c.ok);
  console.log([`${checks.length - bad.length} of ${checks.length} hold.`, ...bad.map((c) => `BROKEN: ${c.name}${c.more ? ` (${c.more})` : ''}`)].join('\n'));
  process.exitCode = bad.length ? 1 : 0;
}
