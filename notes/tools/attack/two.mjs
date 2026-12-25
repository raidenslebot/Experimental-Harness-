// Two chats at once, many processes at the same moment: messages, refusals, tries, notes for tier 1, lines of voice.
import { spawn } from 'node:child_process'; import path from 'node:path'; import { make, clean, hook, rows, say, MSG, util } from './kit.mjs';
const p = make({ 'a.txt': 'a\n' }, { git: true }), many = 24;
const all = await Promise.all(Array.from({ length: many }, (_, i) => hook(p, 'UserPromptSubmit', { prompt: `words ${i}` }, { session: i % 2 ? 's1' : 's2' })));
let got = rows(p, MSG); say('many messages at the same moment', got.length === many && new Set(got.map((m) => m.id)).size === many, `${got.length} of ${many} recorded, ${new Set(got.map((m) => m.id)).size} different numbers, ${all.filter((r) => r.err || r.code).length} failed`);
const pend = JSON.parse(p.read('.harness/state/human-pending.json')).length; say('the list for whoever watches', pend === many, `${pend} of ${many}`);
// stop orders at once
await Promise.all(Array.from({ length: 12 }, (_, i) => hook(p, 'Interrupt', { source: 'user', reason: `stop ${i}` })));
const around = JSON.parse(p.read('.harness/state/human-around.json')).interrupts?.length || 0; say('twelve stops at the same moment are all noted', around === 12, `${around} of 12`);
// tries at once
const h = (args) => new Promise((done) => { const c = spawn(process.execPath, ['.harness/h.mjs', ...args], { cwd: p.dir, env: { ...process.env, ...p.env } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('exit', (code) => done({ code, out })); });
const id = /P-\w+/.exec((await h(['try', 'start', 'the door sticks', '--target', 'opens', '--measure', 'push'])).out)[0];
const tries = await Promise.all(Array.from({ length: 6 }, (_, i) => h(['try', 'log', id, `change ${i}`, '--score', String(10 + i), '--by', 'push', '--gaps', 'x'])));
const t = rows(p, '.harness/ledger/work.jsonl').filter((r) => r.t === 'try'), numbers = new Set(t.map((r) => r.n)), refs = p.run('git', ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/harness']).trim().split('\n').filter((l) => /\/[1-9]/.test(l));
const kept = t.filter((r) => refs.some((l) => l.endsWith(r.snap))).length; say('six attempts logged at the same moment', numbers.size === 6 && kept === 6, `${t.length} logged, ${numbers.size} different numbers, ${kept} of their states still have a name (${tries.filter((r) => r.code).length} failed)`);
// decisions at once
await Promise.all(Array.from({ length: 10 }, (_, i) => h(['values', 'set', `answer.size = ${1000 + i} | because ${i}`]))); say('ten decisions at once', rows(p, '.harness/ledger/values.jsonl').filter((r) => /because/.test(r.why)).length === 10);
console.log(p.errors().split('\n').slice(0, 4).join('\n')); await clean();
