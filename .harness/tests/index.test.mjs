import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project, VALUES } from './helper.mjs';

const FILES = {
  'src/Turret.cs': 'using System;\nnamespace Guns {\n  /// Shoots.\n  public class Turret : Building, IFires {\n    private int heat = 0;\n    public Turret(int start) { heat = start; }\n    public bool TryFire(Target target, float angle) {\n      // } a brace in a comment\n      var s = "} a brace in text";\n      heat += 1;\n      return target != null;\n    }\n    public int Heat { get { return heat; } }\n  }\n  public class HeavyTurret : Turret {\n    public HeavyTurret() : base(3) { }\n  }\n}\n',
  'src/app.ts': 'export interface Options { size: number }\nexport class Store<T> extends Base {\n  load(id: string): T { return this.map.get(id); }\n}\nexport const openStore = async (o: Options) => {\n  return new Store();\n};\nfunction helper() { return 1; }\n',
  'tools/build.py': 'import os\n\nclass Builder:\n    def run(self, path):\n        return os.path.join(path, "x")\n\n    def stop(self):\n        pass\n\ndef main():\n    Builder().run(".")\n',
  'data/things.xml': '<?xml version="1.0"?>\n<Defs>\n  <ThingDef ParentName="BaseGun">\n    <defName>Gun_Heavy</defName>\n    <label>heavy gun</label>\n  </ThingDef>\n</Defs>\n',
  'node_modules/x/index.js': 'class ShouldNotBeFound {}\n',
};

test('the index finds declarations in every language and prints only their lines', (t) => {
  const p = project(t, FILES);
  const built = p.h(['index']);
  assert.equal(built.code, 0, `${built}`);
  assert.match(`${built}`, /files?, [\d,]+ declarations?/);
  assert.match(`${p.h(['find', 'Turret.TryFire'])}`, /src\/Turret\.cs:7/);
  assert.match(`${p.h(['find', 'openStore'])}`, /src\/app\.ts:5/);
  assert.match(`${p.h(['find', 'Builder.run'])}`, /tools\/build\.py:4/);
  assert.match(`${p.h(['find', 'Gun_Heavy'])}`, /data\/things\.xml/);
  assert.doesNotMatch(`${p.h(['find', 'ShouldNotBeFound'])}`, /index\.js/);
  const shown = `${p.h(['show', 'Turret.TryFire'])}`;
  assert.match(shown, /return target != null;/);
  assert.doesNotMatch(shown, /public int Heat|class HeavyTurret/);
  assert.match(`${p.h(['show', 'src/Turret.cs:13'])}`, /public int Heat/);
});
test('uses, tree, outline, path and map answer from the index', (t) => {
  const p = project(t, FILES);
  p.h(['index']);
  assert.match(`${p.h(['uses', 'TryFire'])}`, /src\/Turret\.cs/);
  assert.match(`${p.h(['tree', 'Turret'])}`, /HeavyTurret/);
  assert.match(`${p.h(['tree', 'HeavyTurret'])}`, /Turret/);
  const outline = `${p.h(['outline', 'src/Turret.cs'])}`;
  assert.match(outline, /TryFire/); assert.doesNotMatch(outline, /heat \+= 1/);
  assert.match(`${p.h(['path', 'turet.cs'])}`, /src\/Turret\.cs/, 'a mistyped name finds the real file');
  assert.match(`${p.h(['path', 'src/**/*.ts'])}`, /src\/app\.ts/);
  assert.match(`${p.h(['map'])}`, /src/);
  assert.match(`${p.h(['pack', 'Make Turret.TryFire faster'])}`, /src\/Turret\.cs:7/);
});
test('an empty answer says what was searched, and changed files are found again', (t) => {
  const p = project(t, FILES);
  p.h(['index']);
  const none = p.h(['find', 'NothingLikeThis']);
  assert.match(`${none}`, /\d+ files?/, 'an empty answer names how much was searched');
  p.put('src/Turret.cs', 'public class Cannon { public void Boom() { } }\n');
  p.hook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('src/Turret.cs') }, tool_response: {} });
  assert.match(`${p.h(['find', 'Cannon.Boom'])}`, /src\/Turret\.cs:1/);
  assert.doesNotMatch(`${p.h(['find', 'Turret.TryFire'])}`, /Turret\.cs:7/);
  assert.equal(p.errors(), '');
});
test('whatever is asked for, the answer is never empty', (t) => {
  const p = project(t, { ...FILES, 'data/list.txt': 'one\ntwo\nthree\n', 'build/log.txt': 'step 1\nstep 2\n', 'data/pic.png': Buffer.from([137, 80, 78, 71, 0, 0, 1]) });
  p.h(['index']);
  assert.match(`${p.ask('show src/')}`, /src\/  2 files, \d+ lines/, 'a folder answers with what is in it'); assert.match(`${p.ask('outline data')}`, /data\/  3 files/);
  assert.match(`${p.ask('show data/list.txt')}`, /^data\/list\.txt:1-4\n1\tone\n2\ttwo/, 'a file without declarations is shown itself');
  assert.match(`${p.ask('show build/log.txt')}`, /2\tstep 2/, 'also when the index leaves it out'); assert.match(`${p.ask('outline build/log.txt')}`, /index\.exclude leaves it out.*h show build\/log\.txt:1/);
  assert.match(`${p.ask('show src/Turret.cs')}`, /TryFire/); assert.doesNotMatch(`${p.ask('show src/Turret.cs')}`, /heat \+= 1/);
  assert.match(`${p.ask('show data/pic.png')}`, /can't be read as text/); assert.match(`${p.ask('show src/Nothing.cs')}`, /does not exist/);
});
test('a damaged index is noticed by whoever asks and built anew, without anyone removing files by hand', (t) => {
  const p = project(t, FILES), file = p.at('.harness/state/index.db'); p.h(['index']); const good = fs.readFileSync(file), half = Math.floor(good.length * 0.6);
  const ways = { 'cut off': good.subarray(0, half), empty: Buffer.alloc(0), 'full of zeros': Buffer.alloc(good.length), 'its end never written': Buffer.concat([good.subarray(0, half), Buffer.alloc(good.length - half)]), 'something else': Buffer.from('hello '.repeat(900)) };
  for (const [what, bytes] of Object.entries(ways)) {
    fs.writeFileSync(file, bytes);
    assert.match(`${p.h(['find', 'openStore'])}`, /damaged.*h index/s, what); assert.equal(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('tools/build.py') } }), null, 'reading goes on');
    const built = p.h(['index']); assert.equal(built.code, 0, `${what}: ${built}`); assert.match(`${p.h(['find', 'openStore'])}`, /src\/app\.ts:5/, what);
  }
  // Nobody asked in between: the build itself notices.
  fs.writeFileSync(file, ways['cut off']); assert.equal(p.h(['index']).code, 0); assert.match(`${p.h(['find', 'Gun_Heavy'])}`, /things\.xml/);
  assert.equal(p.errors(), '');
});
const PARTS = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/other/Part${i}.cs`, `class Part${i} { void Step${i}() { } }\n`]));
// The harness's own files, these tests among them, would be found by the same words.
const ALONE = { index: { exclude: ['.harness/**', '.git/**'] } };
const files = (said) => [...`${said}`.matchAll(/^([^\s:]+\.\w+)(?::\d|  \(|$)/gm)].map((m) => m[1]);
test('a task without exact names still leads to its files, and its first line counts most', (t) => {
  const more = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/other/Part${i}.cs`, `class Part${i} { void Step${i}() { } }\n`]));
  const p = project(t, { ...more, 'src/HeatShield.cs': 'class HeatShield { void Absorb() { } }\n', 'tests/HeatShieldTests.cs': 'class HeatShieldTests { }\n', 'src/PumpValve.cs': 'class PumpValve { void Drain() { } }\n' });
  p.h(['index']);
  const files = (task) => [...`${p.h(['pack', task])}`.matchAll(/^(\S+\.cs) {2}\(/gm)].map((m) => m[1]);
  const plain = files('the shield loses heat');
  assert.equal(plain[0], 'src/HeatShield.cs'); assert.ok(plain.includes('tests/HeatShieldTests.cs'), 'its test stands behind it');
  assert.equal(files('the shield loses heat\n\nSeen while the pump valve had to drain.')[0], 'src/HeatShield.cs');
});
test('a new mind sees the files first, then what the task names that is nowhere', (t) => {
  const p = project(t, { ...PARTS, 'src/HeatShield.cs': 'class HeatShield {\n  void Absorb() { }\n}\n', 'src/Null.cs': Array.from({ length: 40 }, (_, i) => `class In${i} { void Null() { } }`).join('\n') }, { own: ALONE });
  p.h(['index']);
  const out = `${p.h(['pack', 'the shield loses heat\n\n`HeatShield.Absorb` returns `Null`. See https://example.com/a.b and add src/CoolShield.cs with CoolDown.', '--budget', '100'])}`;
  assert.match(out, /^Files this is probably about, likeliest first:\nsrc\/HeatShield\.cs:1-3  class HeatShield; 2 Absorb$|^Files this is probably about, likeliest first:\nsrc\/HeatShield\.cs:2  /m);
  assert.match(out, /Found nowhere: src\/CoolShield\.cs, CoolDown/); assert.doesNotMatch(out, /example/);
});
test('files are found by the titles of earlier changes, in git and by the minds that worked here', (t) => {
  const commit = (title, file) => { p.put(file, `${p.read(file)}// ${title.length}\n`); p.run('git', ['add', '-A']); p.run('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', title]); };
  const p = project(t, PARTS, { git: true, own: ALONE }), first = (task) => files(p.h(['pack', task]))[0];
  p.h(['index']); assert.equal(first('the shield loses heat'), undefined);
  commit('Shield keeps its heat', 'src/other/Part7.cs'); p.h(['index']); assert.equal(first('the shield loses heat'), 'src/other/Part7.cs');
  commit('Drain the pump slowly', 'src/other/Part9.cs'); p.h(['index']); assert.equal(first('pump drains'), 'src/other/Part9.cs'); assert.equal(first('the shield loses heat'), 'src/other/Part7.cs', 'what was learned before stays');
  // An edit through the harness gives the file no new number.
  p.hook('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('src/other/Part7.cs') }, tool_response: {} }); assert.equal(first('the shield loses heat'), 'src/other/Part7.cs');
  p.birth('a1', 'worker', 'paint the ceiling'); p.put('src/other/Part3.cs', 'class Part3 { }\n'); p.hook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('src/other/Part3.cs') }, tool_response: {}, agent_id: 'a1', agent_type: 'worker' });
  p.h(['index']); assert.equal(first('the ceiling needs paint'), 'src/other/Part3.cs'); assert.equal(p.errors(), '');
  p.run('git', ['reset', '-q', '--soft', 'HEAD~1']); p.h(['index']); assert.notEqual(first('pump drains'), 'src/other/Part9.cs', 'a change that was taken back teaches nothing');
});
test('a file that breaks whoever takes it apart costs nobody the index', (t) => {
  const p = project(t, { 'src/Fine.cs': 'class Fine { }\n', 'src/odd.cs': 'class Odd { }\n', '.harness/adapters/local-x.mjs': "export default { extract(p) { if (p.endsWith('odd.cs')) throw new Error('odd'); return null; } };\n" }, { own: { adapters: ['local-x'] } });
  const built = p.h(['index']); assert.equal(built.code, 0, `${built}`);
  assert.match(`${p.h(['find', 'Fine'])}`, /src\/Fine\.cs:1/); assert.match(`${p.h(['uses', 'Odd'])}`, /src\/odd\.cs/, 'it is still found by its words'); assert.match(p.errors(), /index src\/odd\.cs/);
});
test('uses finds a member also behind type arguments and ?.', (t) => {
  const p = project(t, { 'a.cs': 'class A {\n  void X() { Pool.Shared.Rent(); }\n  void Y() { Pool<char>.Shared.Rent(); }\n  void Z() { Pool?.Shared.Rent(); }\n  void N() { Pool.Other(); }\n}\n' });
  p.h(['index']);
  const out = `${p.h(['uses', 'Pool.Shared', '--in', 'a.cs'])}`;
  for (const n of [2, 3, 4]) assert.match(out, new RegExp(`\\b${n}\\b.*Shared`)); assert.doesNotMatch(out, /Pool\.Other/);
});
test('uses finds a member however it is written, and says what it did not see', (t) => {
  const many = ['Pool.Shared.Rent();', 'Pool<char>.Shared.Rent();', 'Pool?.Shared.Rent();', 'Pool<(int a, string b)>.Shared.Rent();', 'Pool<List<Map<string, List<int>>>>.Shared.Rent();', 'Pool<char>', '  .Shared.Rent();', 'Pool::Shared->Rent();', 'Pool.Other();', 'if (Pool < 3 && x > 4) y.Shared();'];
  const p = project(t, { 'a.cs': many.join('\n'), 'b.cs': 'class B { int shared; void P(Pool p) { } }\n', 'big.cs': `class Big { }\n${'// Pool.Shared\n'.repeat(20000)}` }, { values: { ...VALUES, 'index.file': 200 } });
  p.h(['index']);
  const out = `${p.h(['uses', 'Pool.Shared', '--in', '*.cs'])}`;
  assert.match(out, /^7 lines in 1 file\n/); for (const n of [1, 2, 3, 4, 5, 6, 8]) assert.match(out, new RegExp(`^  ${n}: `, 'm'));
  assert.match(out, /INCOMPLETE: 1 file larger than index\.file was not looked into/); assert.match(out, /1 other file holds these words, but not put together like this: h uses Shared/);
  assert.match(`${p.h(['uses', 'RENT', '--in', '*.cs'])}`, /only written with other capitals:\n7 lines/);
});
test('a data file nested very deep costs nobody the index', (t) => {
  const p = project(t, { 'deep.xml': `${'<a>'.repeat(50000)}<b name="Bottom"/>${'</a>'.repeat(50000)}`, 'src/Fine.cs': 'class Fine { }\n' });
  const built = p.h(['index']);
  assert.equal(built.code, 0, `${built}`);
  assert.match(`${p.h(['find', 'Fine'])}`, /src\/Fine\.cs:1/); assert.match(`${p.h(['find', 'Bottom'])}`, /deep\.xml:1/);
});
test('whoever wants an exact name does not wait for everything that is like it', async (t) => {
  const p = project(t, { 'a.cs': 'class Fire { }\nclass FireMode { }\nclass HeavyFire { }\n' }, { own: ALONE }), { match } = await import(pathToFileURL(p.at('.harness/know/search.mjs')).href), asked = [];
  const none = { all: () => [], get: () => ({ l: '[]' }) }, db = { prepare: (sql) => { asked.push(sql); return none; } };
  assert.deepEqual(match(db, 'NotThereAtAll', { exact: true }), []); assert.ok(!asked.some((q) => /names MATCH|LIKE/.test(q)), 'loose matches can be half of a large project');
  p.h(['index']);
  assert.match(`${p.h(['find', 'Fire'])}`, /^class Fire  a\.cs:1.*\n\(2 other names start with or contain it/);
  assert.match(`${p.h(['find', 'heavy fire mode'])}`, /Closest:\nclass HeavyFire .*\nclass FireMode |Closest:\nclass FireMode .*\nclass HeavyFire /, 'nothing holds all three, two hold two');
});
