// Nothing in a project is wiped by accident: wide deletes are refused, and what has to go is moved away and can come back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { project, refusal } from './helper.mjs';

const TEMP = os.tmpdir().replaceAll('\\', '/'), id = (r) => /h back ([\w-]+)$/.exec(`${r}`)?.[1];
const asked = (p) => (command) => refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command } }));
// A folder outside the project with the only copy of something, and two doors into it: one deep inside, one at the top.
function linked(t) {
  const p = project(t, { 'old/deep/a.txt': 'a\n', 'old/b.txt': 'b\n', 'c.txt': 'c\n' }), live = path.join(p.app, 'live'), door = (at) => fs.symlinkSync(live, p.at(at), process.platform === 'win32' ? 'junction' : 'dir');
  fs.mkdirSync(live); fs.writeFileSync(path.join(live, 'precious.txt'), 'x'); door('old/mirror'); door('door');
  return { p, precious: () => fs.readFileSync(path.join(live, 'precious.txt'), 'utf8') };
}

test('the slips that wipe a folder are refused', (t) => {
  const p = project(t), why = asked(p);
  const SLIPS = ['rm -rf .', 'Remove-Item -Recurse -Force .', 'rd /s /q .', 'Remove-Item . -Rec -Fo', `rm -rf "${path.dirname(p.dir)}"`, 'Remove-Item -Recurse:$true -Force .', 'Remove-Item -Force -Recurse -LiteralPath .',
    'Get-ChildItem . | Remove-Item -Recurse -Force', 'gci -Force | ri -r -fo', 'ls | xargs rm -rf', 'Get-ChildItem . -Recurse | ForEach-Object { Remove-Item $_.FullName -Recurse -Force }', 'find . -delete', 'find . -type f -exec rm -f {} +',
    'robocopy C:\\empty . /MIR', 'rsync -a --delete /tmp/empty/ ./', 'rm -rf "$OUT/"*', 'Remove-Item "$out\\*" -Recurse -Force', 'python -c "import shutil; shutil.rmtree(\'.\')"', 'node -e "fs.rmSync(\'.\',{recursive:true})"', "[IO.Directory]::Delete('.', $true)",
    'git push --force', 'git clean -fdx', 'git checkout -- .', 'cmd /c "git reset --hard"', "git filter-branch --tree-filter 'rm -f x' HEAD", 'git reflog expire --expire=now --all; git gc --prune=now'];
  assert.equal(SLIPS.length, 26); for (const c of SLIPS) assert.notEqual(why(c), '', c);
  // The same slips in other words, and folders that are named but may hold the only copy of something.
  for (const c of ['rm -rf ./build', 'Remove-Item -Recurse -Force .\\obj', 'rm -rf "$TMPDIR/x"', 'Get-ChildItem .\\bin -Filter *.tmp | Remove-Item', 'find ./build -name "*.o" -delete', 'rm $OUT/*', 'cmd /c "rmdir /s /q \\"qa,comma\\""', 'rmdir /s/q build', 'Remove-Item -Recurse:$true x', 'gci | %{Remove-Item $_}',
    'for f in *; do rm "$f"; done', 'find . | (while read f; do rm "$f"; done)', 'set -- *; for f; do rm "$f"; done', 'cmd /c "for /d %i in (*) do del %i"', 'ls | while read -r f; do rm "$f"; done', 'foreach ($f in $all) { Remove-Item $f }', 'Remove-Item (gci *.log)', 'rm $(ls)', 'ls | xargs -n 1 rm', "find . -exec sh -c 'rm \"$1\"' _ {} \\;", 'npx rimraf dist', "python - <<'EOF'\nimport shutil\nshutil.rmtree('x')\nEOF", "@'\nshutil.rmtree('x')\n'@ | python -"]) assert.match(why(c), /h away <exact names>/, c);
});
test('what names its files or only speaks about deleting goes on', (t) => {
  const why = asked(project(t));
  for (const c of ['rm notes.txt', 'Remove-Item .\\a.txt', 'del a.txt', 'git commit -m "never use rm -rf ."', 'echo "rm -rf /"', 'robocopy .\\a .\\b /E', 'rg "shutil.rmtree(" src', 'find . -name "*.cs"', 'git gc', 'Get-ChildItem . | Select-Object Name', "cat > note.md <<'EOF'\nshutil.rmtree('x')\nEOF",
    'rg "Remove-Item -Recurse ." docs', 'git push', 'git clean -n', 'Remove-Item -Force a.txt -ErrorAction SilentlyContinue', 'rm a.txt b.txt 2>/dev/null', 'cd x && rm "$f"', 'npm i -D rimraf', 'gci | Remove-Item -WhatIf', 'ls | xargs grep rm', 'rmdir empty']) assert.equal(why(c), '', c);
});
test('a folder in the system\'s temp folder goes by its full path, and by nothing less', (t) => {
  const p = project(t), why = asked(p), link = path.join(p.app, 'way'), lie = `${link.replaceAll('\\', '/')}/x`;
  for (const c of [`rm -rf "${TEMP}/h-x"`, `rm -rf "${TEMP}/h x" "${TEMP}/h-y/z" 2>/dev/null && ls`, `Remove-Item -Recurse -Force "${TEMP}/h-x" -ErrorAction SilentlyContinue`, `find "${TEMP}/h-x" -name "*.o" -delete`]) assert.equal(why(c), '', c);
  for (const c of [`rm -rf "${TEMP}"`, `rm -rf "${TEMP}/"*`, `rm -rf "${TEMP}/$X"`, `rm -rf "${TEMP}/../x"`, `rm -rf "${TEMP}/h-x" build`, `Remove-Item -Recurse "${TEMP}/h-x",C:\\Work`, `cd "${TEMP}/h-x"; rm -rf y`, `rm -rf "${p.dir.replaceAll('\\', '/')}/src"`]) assert.notEqual(why(c), '', c);
  assert.equal(why(`rm -rf "${lie}"`), ''); fs.symlinkSync(p.dir, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.match(why(`rm -rf "${lie}"`), /h away/, 'a link in there leads back into the project');
});
test('the older refusals and the project\'s own rules come first', (t) => {
  const p = project(t, {}, { own: { guard: { commands: [{ match: '^rm -rf cache$', note: 'It fills up again.' }, { match: 'rm -rf saves', deny: 'Those are theirs.' }] } } }), why = asked(p);
  assert.match(why('rm -rf build; rm -rf .git'), /history of the project/); assert.match(why('ls | xargs rm; rm -rf ~'), /whole drive, home/); assert.match(why('rm -rf .harness'), /remembers/);
  assert.equal(why('rm -rf saves'), 'Those are theirs.'); assert.equal(why('rm -rf cache'), '');
});
test('a file, a link and a folder with a link into live files go away and come back', (t) => {
  const { p, precious } = linked(t), gone = p.ask('away old/deep c.txt door old'), key = id(gone);
  assert.equal(gone.code, 0, `${gone}`); assert.match(`${gone}`, /^Moved away: c\.txt, door, old\. /, 'what lies in a folder that goes is not named twice');
  for (const f of ['old', 'c.txt', 'door']) assert.equal(p.exists(f), false, f);
  assert.equal(precious(), 'x');
  const what = `${p.ask('away list')}`;
  assert.match(what, /^The bin is \.harness\/state\/away\..*by hand/); assert.match(what, new RegExp(`^${key}  old  3 entries$`, 'm')); assert.match(what, /  c\.txt  2 bytes$/m); assert.match(what, /  door  a link$/m);
  p.put('d.txt', 'd\n'); const next = id(p.ask('away d.txt')); assert.equal(`${p.ask('away list')}`.split('\n')[1], `${next}  d.txt  2 bytes`, 'the newest first');
  assert.equal(`${p.ask(`back ${key}`)}`, 'Back in place: c.txt, door, old.');
  assert.equal(p.read('old/deep/a.txt'), 'a\n'); for (const f of ['door', 'old/mirror']) assert.ok(fs.lstatSync(p.at(f)).isSymbolicLink(), f); assert.equal(precious(), 'x');
  assert.equal(p.ask(`back ${key}`).code, 1); p.ask(`back ${next}`); assert.match(`${p.ask('away list')}`, /^Nothing is away/);
});
test('one wrong name among several and nothing moves', (t) => {
  const { p, precious } = linked(t);
  for (const [name, says] of [['nope', 'not there'], ['*.txt', 'exact name'], ['$OUT/x', 'exact name'], ['""', 'empty'], ['.', 'project itself'], ['..', 'outside'], [`"${path.join(p.app, 'live')}"`, 'outside'], ['.git', 'stay where they are'], ['.git/config', 'stay where they are'], ['.harness', 'stay where they are'], ['.harness/h.mjs', 'stay where they are'], ['door/precious.txt', 'door is a link']]) {
    p.put('.git/config', ''); const r = p.ask(`away c.txt ${name} old`);
    assert.equal(r.code, 1, name); assert.ok(`${r}`.startsWith('Nothing was moved.') && `${r}`.includes(says), `${name} -> ${r}`); assert.ok(p.exists('c.txt') && p.exists('old/deep/a.txt'), name);
  }
  assert.match(`${p.ask('away c.txt --force')}`, /is no name/); assert.match(`${p.ask('away')}`, /^away <exact name>/); assert.ok(p.exists('c.txt')); assert.equal(precious(), 'x');
  assert.match(`${p.ask('away list')}`, /^Nothing is away/);
});
test('nothing new is overwritten when something comes back', (t) => {
  const { p, precious } = linked(t), key = id(p.ask('away c.txt old/deep')), refused = (what) => { const r = p.ask(`back ${key}`); assert.equal(r.code, 1); assert.match(`${r}`, new RegExp(`^Nothing was put back.*: ${what}\\.`)); };
  p.put('c.txt', 'new\n'); refused('c\\.txt'); assert.equal(p.read('c.txt'), 'new\n'); assert.equal(p.exists('old/deep'), false, 'the rest waits too'); fs.rmSync(p.at('c.txt'));
  const rest = id(p.ask('away old')); fs.symlinkSync(path.join(p.app, 'live'), p.at('old'), process.platform === 'win32' ? 'junction' : 'dir'); refused('old'); fs.unlinkSync(p.at('old'));
  assert.equal(p.ask(`back ${key}`).code, 0); assert.equal(p.read('old/deep/a.txt'), 'a\n', 'a folder above it that is gone is made again'); assert.equal(precious(), 'x');
  assert.match(`${p.ask(`back ${rest}`)}`, /new stands there: old\./); assert.match(`${p.ask('back ../state')}`, /^Nothing is away under/);
});
test('when a program holds one of the things, the others come back at once', async (t) => {
  const p = project(t, { 'a.txt': 'a\n', 'b.txt': 'b\n' }), { away, list } = await import(pathToFileURL(p.at('.harness/prove/away.mjs')).href), rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => { if (path.basename(from) === 'b.txt') throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(from, to); });
  assert.throws(() => away(['a.txt', 'b.txt']), /^Error: Nothing was moved\.\n- b\.txt: it is open in a program$/);
  assert.equal(p.read('a.txt'), 'a\n'); assert.match(list(), /^Nothing is away/); assert.deepEqual(fs.readdirSync(p.at('.harness/state/away')), []);
});
