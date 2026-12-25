import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calls } from '../prove/shell.mjs';
import { project, refusal } from './helper.mjs';

const bash = (command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...extra });

test('commands that destroy work are stopped until the state is kept', (t) => {
  const p = project(t, { 'a.txt': 'one\n' }, { git: true });
  assert.equal(refusal(p.hook('PreToolUse', bash('git status'))), '');
  assert.match(refusal(p.hook('PreToolUse', bash('git reset --hard HEAD~1'))), /snap/);
  assert.equal(p.h(['snap', 'before the reset']).code, 0);
  assert.equal(refusal(p.hook('PreToolUse', bash('git reset --hard HEAD~1'))), '', 'after a snapshot it runs');
  p.hook('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('a.txt') }, tool_response: {} });
  assert.match(refusal(p.hook('PreToolUse', bash('git checkout .'))), /snap/, 'an edit after the snapshot needs a new one');
  for (const c of ['rm -rf /', 'rm -rf ~', 'git push --force origin main', 'git commit --no-verify -m x', 'Remove-Item -Recurse C:\\']) assert.notEqual(refusal(p.hook('PreToolUse', bash(c))), '', c);
  for (const c of ['rm build/out.txt', 'git commit -m "remove rm -rf / from docs"', 'git push origin main', 'echo "git reset --hard"']) assert.equal(refusal(p.hook('PreToolUse', bash(c))), '', c);
});
test('managers lead and do not build', (t) => {
  const p = project(t), m = { agent_id: 'm1', agent_type: 'manager' };
  assert.equal(refusal(p.hook('PreToolUse', bash('node .harness/h.mjs find Turret', m))), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash('npm test', m))), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash('node .harness/h.mjs find x; npm test', m))), '', 'nothing can be hidden behind a harness command');
  assert.notEqual(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('src/a.js') }, ...m })), '');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('.harness/state/briefs/a.md') }, ...m })), '');
});
test('nobody edits the record of what the user said, and the project adds its own guards', (t) => {
  const p = project(t, {}, { own: { guard: { commands: [{ match: '\\bdeploy\\b', deny: 'Not from here.' }], paths: [{ match: 'live/**', deny: 'Live files.' }] } } });
  const record = '.harness/ledger/human/reviews.jsonl';
  assert.notEqual(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at(record) } })), '');
  assert.notEqual(refusal(p.hook('PreToolUse', bash(`echo '{"score":1000}' >> ${record}`))), '');
  assert.equal(refusal(p.hook('PreToolUse', bash(`cat ${record}`))), '');
  assert.equal(refusal(p.hook('PreToolUse', bash('./deploy now'))), 'Not from here.');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('live/a.txt') } })), 'Live files.');
  assert.equal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('.harness/human/charter.json') } }).hookSpecificOutput.permissionDecision, 'ask');
});

test('a command is refused for what it does, never for what it says', (t) => {
  const p = project(t, { 'build/x.txt': 'x\n', 'a.txt': 'one\n' }, { git: true }), why = (command) => refusal(p.hook('PreToolUse', bash(command)));
  const text = (tag, ...lines) => `<<'${tag}'\n${lines.join('\n')}\n${tag}`;
  const NEVER = {
    'forced push': ['git push -f', 'git push origin main --force', 'git push origin main:main -f', 'git push -uf origin x', 'git push origin +main', 'git push --mirror', 'git -C /x push -f origin', 'bash -c "git push -f"', 'npm test; git push -f'],
    'the checks': ['git commit -n -m "x"', 'git commit -nm "x"', 'git commit -an -m x', 'git commit -m "x" --no-verify', 'git push --no-verify', 'git -c core.hooksPath=/dev/null commit -m x'],
    'whole drive, home or project': ['rm -rf /', 'rm -rf /*', 'rm -rf ~/', 'rm -rf "$HOME"', 'rm -rf .', 'rm -r -f ..', 'rm -rf *', 'rm -rf ./*', 'rm -rf /c/', 'rm -rf "C:\\"', 'cd build && rm -rf ..', 'cd "$X" && rm -rf .', 'sudo rm -rf /', 'Remove-Item -Recurse -Force C:\\', 'Remove-Item C:\\ -Recurse -Force', 'Remove-Item -Path $env:USERPROFILE -Recurse', 'del /s /q C:\\', 'rd /s /q .', 'cmd /c "rd /s /q C:\\"', 'dd if=x of=/dev/sda', 'format C:', `rm -rf ${p.dir}`],
    'history of the project': ['rm -rf .git', 'Remove-Item .git -Recurse -Force'],
    'what the harness remembers': ['rm -rf .harness', 'rm -rf .harness/ledger', 'git clean -xdf'],
    'throws away history': ['git filter-branch --tree-filter "rm -f x" HEAD', 'git reflog expire --expire=now --all', 'git gc --prune=now'],
    'h away': ['rm -rf build', 'rm -rf ./build && cd /', 'cd build && rm -rf *', 'npm run build && rm -rf dist', 'rm -rf .harness/state/out', 'Remove-Item .\\x -Recurse', 'Get-ChildItem | Remove-Item -Recurse', 'find . -name "*.tmp" -exec rm {} \\;'],
    'h snap': ['git clean -fd', 'git clean -xdf build', 'git checkout -- .', 'git checkout HEAD -- .', 'git checkout -f main', 'git switch -f main', 'git restore .', 'git restore --staged --worktree .', 'git stash drop', 'git stash clear', 'git branch -D x', 'git branch --delete --force x', 'git worktree remove --force x'],
  };
  for (const [words, commands] of Object.entries(NEVER)) for (const c of commands) assert.ok(why(c).includes(words), `${c} -> ${why(c) || 'nothing'}`);
  const FINE = ['git commit -m "x" && git log -n 3', 'git add -A && git commit -q -m "a b" && tail -n 5 log.txt', 'git push && rm -f x.txt', 'git push origin main | grep -f pats', 'git push --force-with-lease', 'git status; echo push it -f', 'git commit --amend --no-edit', 'git commit -am "drop -n and --force"',
    'rm build/a.o build/b.o', 'npm run build && rm -f dist/old.js', 'Remove-Item .\\x.txt -Force', 'rmdir empty', 'find . -name "*.tmp"', 'git gc', 'dd if=/dev/zero of=x.bin bs=1M count=1',
    'git clean -nxd', 'git restore --staged .', 'git restore a.txt', 'git checkout HEAD~1 -- a.txt', 'git checkout -b fix', 'git switch -c fix', 'git branch -d x', 'git stash', 'echo "git reset --hard"', 'echo rm -rf /',
    `git commit -m "$(cat ${text('EOF', 'Say git push -f and rm -rf / in words.')}\n)"`, `cat > notes.md ${text('END', 'Then git reset --hard.', 'rm -rf /', '.harness/ledger/human/messages.jsonl is the record')}`, '# rm -rf /\nls'];
  for (const c of FINE) assert.equal(why(c), '', c);
  assert.match(why(`bash ${text('GO', 'git push -f')}`), /forced push/, 'a text a shell runs is a command');
  assert.match(why(`python3 - ${text('GO', "open('.harness/ledger/human/messages.jsonl', 'a')")}`), /only grow through the harness/);
  const long = `cat > doc.md ${text('END', ...Array.from({ length: 6000 }, (_, i) => `${i} then git commit -m "x" and git push origin main, see the docs`))}`, before = performance.now();
  assert.equal(why(long), ''); assert.ok(performance.now() - before < 2000, 'a long text costs next to nothing');
});
test('a line is taken apart the way a shell reads it', () => {
  const names = (line) => calls(line).map((c) => [c.name, ...c.args].join(' '));
  assert.deepEqual(names('A=1 sudo ls -la | grep "a|b" && (cd x; pwd)'), ['ls -la', 'grep a|b', 'cd x', 'pwd']);
  assert.deepEqual(names('echo "$(git log -1)" `date`'), ['git log -1', 'date', 'echo $() $()']);
  assert.deepEqual(names('if [ -f x ]; then rm x; fi # rm y'), ['[ -f x ]', 'rm x', 'fi']);
  assert.deepEqual(names("& 'C:\\Program Files\\Git\\bin\\git.exe' status"), ['git status']);
  assert.deepEqual(names('powershell -Command "Remove-Item x; Get-Date"'), ['powershell -Command Remove-Item x; Get-Date', 'remove-item x', 'get-date']);
  assert.deepEqual(calls("cat <<A; cat <<'B'\none\nA\ntwo $(rm x)\nB\nls").map((c) => [c.name, c.texts]), [['cat', ['one']], ['cat', ['two $(rm x)']], ['ls', []]]);
});
