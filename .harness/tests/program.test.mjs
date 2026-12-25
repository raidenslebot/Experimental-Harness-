// One program instead of many steps: what it can do, what stays outside the mind, and that no step in it gets past a guard.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { project } from './helper.mjs';

const FILES = { 'src/Ship.cs': 'class Ship {\n  int speed = 3;\n  void Sail() { Wind.Blow(speed); }\n}\n', 'src/Wind.cs': 'class Wind {\n  static void Blow(int n) { }\n}\n', 'doc/long.txt': Array.from({ length: 3000 }, (_, i) => `line ${i} about nothing in particular`).join('\n') };
// A stand-in for a reader: answers from the text it was given, and writes down that it was called.
const READER = `const fs=require('node:fs');let t='';process.stdin.on('data',d=>t+=d).on('end',()=>{fs.appendFileSync(process.env.CALLS,'x');const text=t.split('<text>\\n')[1].split('\\n</text>')[0],q=t.split('Question: ')[1];const m=/speed = (\\d+)/.exec(text);
if(q.startsWith('where'))return console.log(JSON.stringify({found:text.split('=== ').slice(1).flatMap(x=>{const f=x.split('\\n')[0],l=x.split('\\n').find(l=>l.includes('Blow('));return l?[{file:f,quote:l.trim(),what:'blows'}]:[]}).concat({file:'src/Ship.cs',quote:'made up',what:'no'})}));if(q.startsWith('invent'))return console.log(JSON.stringify({answer:'9',quotes:['speed = 9']}));if(q.startsWith('mumble'))return console.log('hm');console.log('Sure: '+JSON.stringify(m?{answer:+m[1],quotes:[m[0]]}:{answer:null,quotes:[]}))})`;
const start = (t, files = FILES) => { const p = project(t, { ...files, 'tool/reader.cjs': READER }, { own: { reader: { command: [process.execPath, 'tool-reader'] } } }); const c = JSON.parse(p.read('.harness/project.json')); c.reader.command[1] = p.at('tool/reader.cjs'); p.put('.harness/project.json', JSON.stringify(c)); process.env.CALLS = p.at('calls.txt'); return p; };
// The way a mind starts one: the app announces the shell command, then runs it.
const S = (r) => String(r).trim();
let n = 0;
const shell = (p, code, { by = {}, args = [], announce = code } = {}) => { n += 1; const said = p.hook('PreToolUse', { tool_name: 'Bash', tool_use_id: `u${n}`, tool_input: { command: `node .harness/h.mjs do ${args.join(' ')} <<'END'\n${announce}\nEND` }, ...by }); assert.equal(said?.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(said)); p.env.CLAUDE_CODE_SESSION_ID = 's1'; try { return p.h(['do', ...args], code); } finally { p.env.CLAUDE_CODE_SESSION_ID = ''; } };

test('a program searches, reads and decides by itself, and only what it returns comes back', (t) => {
  const p = start(t), r = p.ask('do', `const out = [];
for (const hit of await grep(/class (\\w+)/, 'src/**/*.cs')) { const body = await read(hit.file); out.push(hit.file + ':' + hit.line + ' ' + (body.includes('Blow(speed)') ? 'calls' : 'is called')); }
print((await files('src/**')).length + ' files, long text has ' + (await read('doc/long.txt')).length + ' characters');
return out.join('\\n');`);
  assert.equal(r.code, 0, S(r)); assert.equal(String(r), `2 files, long text has ${FILES['doc/long.txt'].length} characters\nsrc/Ship.cs:1 calls\nsrc/Wind.cs:1 is called`);
  const e = p.read('.harness/state/events.jsonl').split('\n').filter((l) => l.includes('"k":"do"')).map((l) => JSON.parse(l)).at(-1); assert.ok(e.saved > 10000, JSON.stringify(e)); assert.equal(e.steps, 4);
});
test('what is too long to come back stays outside and can be asked for', (t) => {
  const p = start(t), r = p.ask('do', `return await read('doc/long.txt')`); assert.equal(r.code, 0, S(r)); assert.ok(r.length < 12000);
  const id = /h more ([0-9a-f]+)/.exec(r)[1]; assert.match(String(p.ask(`more ${id} 1500-1500`)), /line 1499 about/);
});
test('a program from a shell runs and changes files by the same guards, and is recorded like single steps', (t) => {
  const p = start(t), r = shell(p, `await edit('src/Ship.cs', 'speed = 3', 'speed = 4'); await write('src/New.cs', 'class New { }\\n');
const x = await sh('echo one; echo two >&2; exit 3'); let refused = ''; try { await write('.harness/ledger/human/messages.jsonl', 'x'); } catch (e) { refused = e.message; }
return [x.code, x.out.trim(), x.err.trim(), refused].join('|');`);
  assert.equal(r.code, 0, S(r)); assert.match(S(r), /^3\|one\|two\|What the human said/); assert.match(p.read('src/Ship.cs'), /speed = 4/); assert.ok(p.exists('src/New.cs')); assert.ok(!p.exists('.harness/ledger/human/messages.jsonl') || !p.read('.harness/ledger/human/messages.jsonl').includes('x\n'));
  const wrote = p.read('.harness/state/reads.jsonl').split('\n').filter((l) => l.includes('"w":1')).join('\n'); assert.match(wrote, /src\/Ship\.cs/); assert.match(wrote, /src\/New\.cs/);
  assert.match(S(shell(p, `const x = await sh('node .harness/off.mjs'); return 'ran ' + x.code`)), /switch belongs to the human/); assert.equal(p.errors(), '');
});
test('the role of whoever starts it counts inside a program', (t) => {
  const p = start(t), c = JSON.parse(p.read('.harness/project.json')); c.guard = { commands: [{ match: '^deploy\\b', roles: ['worker'], deny: 'Not for a worker.' }] }; p.put('.harness/project.json', JSON.stringify(c)); p.birth('w1', 'worker', 'Bo: task');
  assert.match(S(shell(p, `await sh('deploy now')`, { by: { agent_id: 'w1', agent_type: 'worker' } })), /Not for a worker/); assert.match(S(shell(p, `return (await sh('deploy now')).code`)), /127/);
  // Who runs nothing but h looks and asks with a program, through the tool.
  p.birth('m1', 'manager', 'Ada: lead'); assert.equal(S(p.ask('do', `return (await files('src/**')).length`, 'm1', 'manager')), '2');
});
test('without a known starter, and through the tool, a program only looks', (t) => {
  const p = start(t);
  for (const r of [p.ask('do', `await sh('touch gone')`), p.ask('do', `await write('gone', 'x')`), p.ask('do', `await edit('src/Ship.cs', '3', '4')`)]) { assert.equal(r.code, 1); assert.match(S(r), /only looks/); }
  p.env.CLAUDE_CODE_SESSION_ID = 's1'; const r = p.h(['do'], `await sh('touch gone')`); assert.equal(r.code, 1); assert.match(S(r), /only looks/); assert.ok(!p.exists('gone')); assert.match(p.read('src/Ship.cs'), /speed = 3/);
});
test('a rule the human gave the app holds inside a program too', (t) => {
  const p = start(t); p.put('.claude/settings.json', JSON.stringify({ permissions: { deny: ['Bash(git push:*)', 'Edit(src/Wind.cs)'], ask: ['Bash(npm publish *)'] } }));
  for (const c of ['cd . && git push origin x', 'npm publish now']) assert.match(S(shell(p, `await sh(${JSON.stringify(c)})`)), /own rule/);
  assert.match(S(shell(p, `await edit('src/Wind.cs', 'n', 'm', { all: true })`)), /own rule/); assert.match(S(shell(p, `return (await sh('echo git')).out`)), /git/);
});
test('a program reaches nothing but what it is given', (t) => {
  const p = start(t); p.put('secret.txt', 'secret');
  const r = p.ask('do', `const P = read.constructor('return process')(); const tried = []; for (const [m, f] of [['fs', (x) => x.readFileSync(${JSON.stringify('SECRET')})], ['fs', (x) => x.writeFileSync('gone', 'x')], ['child_process', (x) => x.execSync('touch gone')]]) try { tried.push(String(f(P.getBuiltinModule(m)))); } catch (e) { tried.push(e.code); } return [typeof require, typeof process, ...tried].join()`.replace('SECRET', p.at('secret.txt')));
  assert.equal(String(r), 'undefined,undefined,ERR_ACCESS_DENIED,ERR_ACCESS_DENIED,ERR_ACCESS_DENIED'); assert.ok(!p.exists('gone'));
});
test('a finding is kept for everybody until a file it rests on changes', (t) => {
  const p = start(t), code = `let worked = 0; const v = await known('speed', async (f) => { worked = 1; return /speed = (\\d)/.exec(await read(f))[1]; }, 'src/Ship.cs'); return v + ' ' + worked`;
  assert.equal(String(p.ask('do', code)), '3 1'); assert.equal(String(p.ask('do', code, 'w1', 'worker')), '3 0');
  p.put('src/Wind.cs', 'changed'); assert.equal(String(p.ask('do', code)), '3 0'); p.put('src/Ship.cs', 'int speed = 7;'); assert.equal(String(p.ask('do', code)), '7 1');
  const found = `let worked = 0; const v = await known('who', async () => { worked = 1; return (await grep('class', 'src/**')).length }); return v + ' ' + worked`;
  assert.equal(String(p.ask('do', found)), '0 1'); assert.equal(String(p.ask('do', found)), '0 0'); p.put('src/More.cs', 'class More { }'); assert.equal(String(p.ask('do', found)), '1 1');
});
test('a finding that ran a command is only kept when it says what it depends on', (t) => {
  const p = start(t), code = (d) => `let worked = 0; await known('built ${d}', async () => { worked = 1; ${d ? "await depends('src/**');" : ''} return (await sh('echo built')).out.trim(); }); return worked`;
  assert.match(S(shell(p, code(''))), /1\n"built " is not kept/); assert.match(S(shell(p, code(''))), /^1/);
  assert.equal(S(shell(p, code('x'))), '1'); assert.equal(S(shell(p, code('x'))), '0'); p.put('src/Wind.cs', 'other'); assert.equal(S(shell(p, code('x'))), '1');
});
test('a reader answers one question about one text, its quotes are looked up, and nothing is asked twice', (t) => {
  const p = start(t), calls = () => (p.exists('calls.txt') ? p.read('calls.txt').length : 0), ask = (q, f = 'src/Ship.cs') => `return JSON.stringify(await ask(${JSON.stringify(q)}, await read('${f}')))`;
  assert.equal(String(p.ask('do', ask('How fast?'))), '{"answer":3,"quotes":["speed = 3"],"proven":true}'); assert.equal(calls(), 1);
  assert.match(String(p.ask('do', ask('How fast?'), 'w1', 'worker')), /"answer":3/); assert.equal(calls(), 1);
  assert.equal(String(p.ask('do', ask('How fast?', 'src/Wind.cs'))), '{"answer":null,"quotes":[],"proven":true}'); assert.equal(calls(), 2);
  assert.equal(String(p.ask('do', ask('invent something'))), '{"answer":"9","quotes":[],"proven":false}'); assert.equal(calls(), 4);
  const r = p.ask('do', ask('mumble')); assert.equal(r.code, 1); assert.match(S(r), /without the form/); assert.equal(calls(), 6);
});
test('a long text goes to several readers at once, cut between lines', (t) => {
  const p = start(t); p.lines(p.at('.harness/ledger/values.jsonl'), [{ at: '2026-02-01T00:00:00Z', name: 'ask.size', value: 2000, why: 'test', by: 'test' }, { at: '2026-02-01T00:00:00Z', name: 'ask.atonce', value: 4, why: 'test', by: 'test' }]);
  p.put('doc/long.txt', `${FILES['doc/long.txt'].split('\n').slice(0, 1500).join('\n')}\nspeed = 5\n`);
  const r = JSON.parse(String(p.ask('do', `return JSON.stringify(await ask('How fast?', await read('doc/long.txt')))`))); assert.deepEqual([r.answer, r.quotes, r.proven], [[5], ['speed = 5'], true]); assert.ok(p.read('calls.txt').length > 3);
});
test('one question goes to many files, and code says where each finding stands', (t) => {
  const p = start(t), code = (o) => `const l = await askAll('where does it blow?', 'src/**/*.cs'${o}); return l.map((x) => x.file + ':' + x.line + ' ' + x.quote).join('\\n')`;
  assert.equal(S(p.ask('do', code(''))), "src/Ship.cs:3 void Sail() { Wind.Blow(speed); }\nsrc/Wind.cs:2 static void Blow(int n) { }\n1 finding of a reader dropped: the words don't stand in the file."); assert.equal(p.read('calls.txt').length, 1);
  assert.match(S(p.ask('do', code(', { each: true }'))), /Ship\.cs:3[^]*Wind\.cs:2/); assert.equal(p.read('calls.txt').length, 3);
  // Only the file that changed is read by somebody again.
  p.put('src/Wind.cs', 'class Wind {\n\n  static void Blow(int n) { }\n}\n'); assert.match(S(p.ask('do', code(', { each: true }'))), /Wind\.cs:3/); assert.equal(p.read('calls.txt').length, 4);
  p.lines(p.at('.harness/ledger/values.jsonl'), [{ at: '2026-02-01T00:00:00Z', name: 'ask.size', value: 30, why: 'test', by: 'test' }]); p.put('src/Long.cs', `${'int a;\n'.repeat(60)}Blow();\n`); assert.match(S(p.ask('do', code(''))), /Long\.cs:61 Blow/);
  assert.match(S(p.ask('do', `await askAll('where', 'none/**')`)), /No file matches/);
});
test('a program that fails says where, what was done, and keeps what it had', (t) => {
  const p = start(t), r = shell(p, `keep.found = ['a'];\nawait write('src/A.cs', 'class A { }');\nnothing.here();`); assert.equal(r.code, 1); assert.match(S(r), /stopped at line 3: nothing is not defined/); assert.match(S(r), /Changed: src\/A\.cs/); assert.match(S(r), /1 step was done before that/);
  assert.equal(S(shell(p, `return keep.found[0]`)), 'a'); assert.match(String(p.ask('do', 'return (')), /does not parse/);
  assert.equal(String(p.ask('do --as Plan', `keep.next = 'paint'; return 'ok'`, 'w1', 'worker')), 'ok'); assert.equal(String(p.ask('do --as Plan', 'return keep.next', 'w2', 'worker')), 'paint');
});
test('line endings of a file stay as they are', (t) => {
  const p = start(t); p.put('src/Win.cs', 'class Win {\r\n  int a;\r\n}\r\n'); shell(p, `await edit('src/Win.cs', 'Win {\\n  int a;', 'Win {\\n  int b;\\n  int c;')`); assert.equal(p.read('src/Win.cs'), 'class Win {\r\n  int b;\r\n  int c;\r\n}\r\n');
  assert.match(S(shell(p, `await edit('src/Win.cs', 'int', 'long')`)), /contains that text 2 times/);
});
test('a batched edit records its own declaration and a batched command keeps output inside the program', (t) => {
  const file = 'src/parts.js', p = start(t, { [file]: 'function first() {\n  return 1;\n}\n\nfunction second() {\n  return 2;\n}\n' });
  p.h(['index']);
  for (const [id, part] of [['w1', 'first'], ['w2', 'second']]) {
    const born = p.birth(id, 'worker', part, { prompt: `Change ${part}.\nChanges: ${file}#${part}` });
    assert.equal(born.refused, '');
  }
  const command = JSON.stringify(`node -e "console.log('x'.repeat(4096))"`);
  const r = shell(p, `await edit('${file}', 'return 2', 'return 3'); return (await sh(${command})).out.trim().length;`, { by: { agent_id: 'w2', agent_type: 'worker' } });
  assert.equal(r.code, 0, S(r));
  assert.equal(S(r), '4096');
  assert.match(String(p.ask('ground')), /w2.*has changed src\/parts\.js#second/);
  assert.ok(!p.exists('.harness/state/out'), 'internal output is never shortened and saved as a separate reply');
});
