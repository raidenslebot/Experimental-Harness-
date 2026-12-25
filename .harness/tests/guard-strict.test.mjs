// The guard's strict behaviour, pinned: a shown text is still read when a program is given to an interpreter,
// exec and eval are read, and a write to the live state stays refused through pipes and after a newline.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCommand } from '../prove/guard.mjs';

const LIVE = '.harness/state/live/renewed.json';
const why = (cmd) => checkCommand(cmd, 'worker')?.deny || '';

test('a program printed and piped into an interpreter is read, not blanked as shown text', () => {
  assert.notEqual(why(`python3 -c "print('import shutil; shutil.rmtree(build)')" | python3`), '');
  assert.notEqual(why(`python3 -c "print('shutil.rmtree(build)')"`), '');
});

test('a program given to exec or eval is read', () => {
  assert.notEqual(why(`python3 -c "exec(\\"import shutil; shutil.rmtree('build')\\")"`), '');
  assert.notEqual(why(`python3 -c "eval(\\"__import__('shutil').rmtree('build')\\")"`), '');
  assert.notEqual(why(`python3 -c 'exec("import shutil; shutil.rmtree(build)".strip())'`), '');
  assert.notEqual(why(`node -e "eval(\\"require('fs').rmSync('build',{recursive:true})\\")"`), '');
});

test('a write to the live state stays refused through a pipe to tee or xargs, and after a newline', () => {
  for (const cmd of [`echo hi | tee ${LIVE}`, `cat a | tee ${LIVE}`, `echo x | xargs -I{} cp {} ${LIVE}`, `ls\necho x > ${LIVE}`, `echo x > ${LIVE}`]) {
    assert.notEqual(why(cmd), '', cmd);
  }
});

test('a read of the live state with stderr sent to nowhere is refused as before', () => {
  assert.notEqual(why(`cat ${LIVE} 2>/dev/null`), '');
});
