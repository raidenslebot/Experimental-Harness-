// Three refusals that were wrong (reads of the live state, delete words inside a text, a citation that took another file),
// and the true acts that must stay refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCommand } from '../prove/guard.mjs';
import { project } from './helper.mjs';
import { checkText } from '../prove/check.mjs';

const LIVE = '.harness/state/live/renewed.json', HUMAN = '.harness/ledger/human/messages.jsonl';
const why = (cmd) => checkCommand(cmd, 'worker')?.deny || '';

test('a read of a file under state/live is not refused, a write or a chained act is', () => {
  for (const cmd of [`cat ${LIVE} 2>/dev/null`, `cat ${LIVE} 2>&1`, `jq . ${LIVE}`, `head -c 300 ${LIVE}`, `cat ${LIVE} | head`, `stat ${LIVE}`]) assert.equal(why(cmd), '', cmd);
  for (const cmd of [`cat ${LIVE} > x.txt`, `cat ${LIVE} 2>/dev/null > x.txt`, `echo hi >> ${LIVE}`, `cp a.json ${LIVE}`, `cat ${LIVE} | sh`, `cat ${LIVE}; echo hi`, `node -e "require('fs').writeFileSync('${LIVE}','x')"`]) assert.notEqual(why(cmd), '', cmd);
});

test('the human record is judged as before', () => {
  assert.notEqual(why(`cat ${HUMAN} 2>/dev/null`), '');
  assert.notEqual(why(`echo x >> ${HUMAN}`), '');
  assert.equal(why(`cat ${HUMAN}`), '');
});

test('a delete word inside a text that is only written or shown is not a delete, a delete that runs is', () => {
  const script = "python3 - <<'EOF'\ns=open('f.py').read(); s=s.replace(\"shutil.rmtree('build')\",'')\nopen('f.py','w').write(s)\nEOF";
  assert.equal(why(script), '');
  assert.equal(why(`python3 -c "print('shutil.rmtree(build)')"`), '');
  assert.notEqual(why(`python3 -c "import shutil; shutil.rmtree('build')"`), '');
  assert.notEqual(why("python3 - <<'EOF'\nimport shutil\nshutil.rmtree('build')\nEOF"), '');
  assert.notEqual(why("python3 - <<'EOF'\nexec(\"import shutil; shutil.rmtree('build')\")\nEOF"), '');
  assert.notEqual(why(`node -e "fs.rmSync('build',{recursive:true})"`), '');
  assert.notEqual(why('rm -rf build'), '');
});

test('a citation is judged by exactly the file it names, and a name that fits several files is not called wrong', async (t) => {
  const p = project(t, { 'src/sub/a.js': 'export const alpha = 1;\nexport function beta() { return alpha; }\n', 'other/src/sub/a.js': '1\n2\n3\n4\n5\n6\n' });
  p.h(['index']);
  const cwd = p.dir ?? process.cwd();
  const bad = async (text) => { const r = await checkText(text, { cwd }); return r.problems ? r.problems.join(' | ') : String(r); };
  assert.doesNotMatch(await bad('See sub/a.js:5.'), /has \d+ lines/);
  assert.doesNotMatch(await bad('See /nowhere/src/sub/a.js:5.'), /has \d+ lines/);
});
