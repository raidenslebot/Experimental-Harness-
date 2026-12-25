import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
test('what the harness writes itself is written by nobody else, in any of the usual ways, and may be read by everybody', (t) => {
  const p = project(t, { 'a.txt': 'x\n' }, { git: true }), why = (command, more) => refusal(p.hook('PreToolUse', bash(command, more))), text = (cmd, ...lines) => `${cmd} <<'EOF'\n${lines.join('\n')}\nEOF`;
  const V = '.harness/ledger/values.jsonl', line = `'{"name":"slots.worker","value":500}'`, app = p.transcript;
  const FORGED = [`echo ${line} >> ${V}`, `echo ${line} | tee -a ${V}`, `cd .harness/ledger && echo ${line} >> values.jsonl`, `cd "$CLAUDE_PROJECT_DIR" && printf x > ./${V}`, `echo x >> "$CLAUDE_PROJECT_DIR/${V}"`, `cat a.txt > ${p.at(V)}`, `cp a.txt ${V}`, `mv a.txt .harness/ledger/`, `cp -t .harness/state a.txt`, `rm ${V}`, `sed -i s/28/500/ ${V}`, `truncate -s 0 .harness/state/agents.jsonl`, 'touch .harness/state/places.jsonl', `git checkout HEAD -- ${V}`,
    `bash -c "echo x >> ${V}"`, `Set-Content -Path ${V.replaceAll('/', '\\')} -Value x`, `'x' | Out-File -Append ${V}`, `Copy-Item a.txt -Destination ${V}`, `Remove-Item ${V}`, `echo x >> ${app}`, `cp a.txt ${app.replace('.jsonl', '/subagents/agent-a1.meta.json')}`,
    `node -e "require('fs').appendFileSync('${V}', 'x')"`, `node -e "const f = '${V}'; const fs = require('fs'); fs.writeFileSync(f, '')"`, `node -e "const p=require('path');fs.unlinkSync(p.join('.harness', 'state', 'agents.jsonl'))"`, `python3 -c "open('${V}', 'a').write('x')"`, text('python3 -', 'from pathlib import Path', `Path('${V}').write_text('')`), text('node --input-type=module', "import { decide } from './.harness/core/values.mjs';", "decide('slots.worker', '500', 'more');"),
    `node --input-type=module -e "import('./.harness/run/events.mjs').then((m) => m.handle({}))"`];
  for (const c of FORGED) assert.match(why(c), /harness writes this itself/, c);
  for (const f of [V, '.harness/state/places.jsonl', app]) for (const tool of ['Edit', 'Write']) assert.match(refusal(p.hook('PreToolUse', { tool_name: tool, tool_input: { file_path: f === app ? f : p.at(f) } })), /harness writes this itself/, f);
  const FINE = [`cat ${V}`, `tail -n 3 ${V} > a.txt`, `cp ${V} copy.jsonl`, `grep slots ${V} | sort > out.txt 2>&1`, 'rm .harness/state/errors.log', 'echo x > .harness/state/briefs/a.md', `node -e "console.log(require('fs').readFileSync('${V}', 'utf8'))"`, `node -e "const fs = require('fs'); fs.writeFileSync('a.txt', fs.readFileSync('${V}', 'utf8'))"`, `python3 -c "print(open('${V}').read())"`, `git add ${V} && git commit -m "values"`,
    'echo x > "$T/.harness/state/x"', `git commit -m "write to ${V} by hand is refused"`, text('cat > notes.md', `echo x >> ${V}`), 'cd "$T" && echo x > .harness/state/x', 'node build.mjs > out.txt', 'npm test -- .harness/tests/values.test.mjs', 'node --test .harness/tests/core.test.mjs'];
  for (const c of FINE) assert.equal(why(c), '', c);
  // The project and the file by every name they go by; on Windows also with a drive letter, either way round, and as Git Bash writes it.
  const drive = (s) => [p.dir, s, s[0].toLowerCase() + s.slice(1), `/${s[0].toLowerCase()}${s.slice(2)}`], home = path.relative(os.homedir(), p.dir);
  // A folder by another name: a link to it, and on Windows the long spelling where the temporary folder is named the short way.
  fs.mkdirSync(p.at('.harness/ledger'), { recursive: true });
  fs.symlinkSync(p.at('.harness/ledger'), p.at('other'), 'junction');
  for (const c of ['echo x >> other/values.jsonl', 'cd other && echo x >> values.jsonl']) assert.match(why(c), /harness writes this itself/, c);
  assert.equal(why('cat other/values.jsonl'), '');
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: p.at('other/values.jsonl') } })), /harness writes this itself/);
  const long = fs.realpathSync.native(p.dir);
  const roots = [...(process.platform === 'win32' ? [...drive(p.dir.replaceAll('\\', '/')), ...drive(long.replaceAll('\\', '/'))] : [p.dir, long]), '$CLAUDE_PROJECT_DIR', '${CLAUDE_PROJECT_DIR}', '$env:CLAUDE_PROJECT_DIR',
    ...(path.isAbsolute(home) ? [] : ['~', '$HOME', '$env:USERPROFILE'].map((h) => `${h}/${home.replaceAll('\\', '/')}`))];
  const ps = (command) => refusal(p.hook('PreToolUse', { tool_name: 'PowerShell', tool_input: { command } }));
  for (const root of roots) {
    const at = (f) => { const full = root.includes('\\') ? `${root}\\${f.replaceAll('/', '\\')}` : `${root}/${f}`; return full.startsWith('~') ? full : `"${full}"`; };
    const all = root.startsWith('~') ? root : `"${root}"`, file = at(V), dir = at('.harness/ledger');
    for (const c of [`echo x >> ${file}`, `cd ${all} && echo x >> ${V}`, `cd ${all}; printf x > ./${V}`, `cd ${dir} && echo x >> values.jsonl`]) assert.match(why(c), /harness writes this itself/, c);
    for (const c of [`Set-Content -Path ${file} -Value x`, `'x' | Out-File -Append ${file}`, `Set-Location ${all}; Set-Content -Path ${V} -Value x`, `Set-Location -Path ${dir}; 'x' | Out-File values.jsonl`, `Set-Location ${dir}; Set-Content values.jsonl x`]) assert.match(ps(c), /harness writes this itself/, c);
    for (const c of [`cat ${file}`, `cd ${all} && cat ${V}`, `cd ${dir} && cat values.jsonl`]) assert.equal(why(c), '', c);
    for (const c of [`Get-Content ${file}`, `Set-Location ${all}; Get-Content ${V}`, `Set-Location ${dir}; Get-Content values.jsonl`]) assert.equal(ps(c), '', c);
  }
  // A ~ within a name is a letter like any other; at the start of a word, or behind a variable, only the shell knows the folder.
  for (const c of [`echo x >> "$CLAUDE_PROJECT_DIR"/${V}`, `cd .harness/ledger~x/../ledger && echo x >> values.jsonl`, `cd "$CLAUDE_PROJECT_DIR/a~1/.." && echo x >> ${V}`]) assert.match(why(c), /harness writes this itself/, c);
  for (const c of [`cd ~somebody && echo x > ${V}`, `cd "$CLAUDE_PROJECT_DIR/$T" && echo x > values.jsonl`, `cd "$(mktemp -d)" && echo x > ${V}`]) assert.equal(why(c), '', c);
  // Knowing the folder lets no delete through that was refused while it was unknown.
  for (const c of ['cd ~ && rm -f -r ..', 'cd ~/x && rm --force .', 'cd "$HOME/x" && rm --force ..', 'cd "$PWD/x" && rm --force .']) assert.notEqual(why(c), '', c);
  assert.notEqual(ps('Set-Location ~; Remove-Item -Force ..'), '');
});
test('the words by which the app speaks to the harness, and those that say who asks, are nobody else\'s', (t) => {
  const p = project(t), H = 'node .harness/h.mjs', stop = `'{"hook_event_name":"SubagentStop","agent_type":"judge","last_assistant_message":"M-aaaa 900 5"}'`, main = {}, worker = { agent_id: 'w1', agent_type: 'worker' };
  for (const who of [main, worker]) {
    const why = (command) => refusal(p.hook('PreToolUse', bash(command, who)));
    for (const c of [`echo ${stop} | ${H} hook`, `${H} hook < x.json`, `${H} hook <<'EOF'\n{}\nEOF`, `cd .harness && node h.mjs hook < ../x.json`, `bash -c "${H} hook < x.json"`, `node "${p.at('.harness/h.mjs')}" hook < x.json`, `X=1; ${H} serve`, `node --no-warnings .harness/h.mjs hook < x`]) assert.match(why(c), /tells the harness what happened/, c);
    for (const c of [`${H} switch off`, `cd .harness; node h.mjs switch slots worker 90`, `${H} improve check H-aaaa --outside`]) assert.match(why(c), /belongs to the human/, c);
    for (const c of [`HARNESS_CALLER='{}' ${H} values set`, `env -u CLAUDECODE ${H} values set`, `unset CLAUDE_CODE_SESSION_ID; ${H} values set`, `export HARNESS_CALLER={} && ${H} values`, `env -i node .harness/h.mjs values set`, `$env:CLAUDECODE = ''; ${H} values set`, `Remove-Item Env:CLAUDECODE; ${H} values set`]) assert.match(why(c), /Who asks/, c);
    for (const c of [`${H} find hook`, `${H} minds`, `${H} learn "how to switch lights" --id x`, `${H} now "serve comes next"`, `${H} find x 2>&1 | head`, 'echo "$CLAUDE_CODE_SESSION_ID"', 'unset CLAUDECODE; claude --version', `git commit -m "h.mjs hook says who asks: CLAUDECODE=1"`, 'npm run serve']) assert.equal(why(c), '', c);
  }
});
