// The eyes gate: nothing visible reaches the human before a fresh mind has ranked the new picture above the best marked one.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { project, refusal } from './helper.mjs';

const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const SETTINGS = { eyes: { states: ['rest', 'turning'], doors: [{ match: 'deploy-page', of: ['page.html'] }] } };
const BYTES = { nine: 'marked nine', three: 'marked three' };
// A project with settings, a page, and marks: 9 and 3. Pictures are plain bytes; only their hashes matter here.
function setup(t, { marks = true, settings = SETTINGS } = {}) {
  const p = project(t, {}, { own: settings });
  p.put('page.html', '<p>page</p>');
  p.put('pics/new-rest.png', 'rest picture'); p.put('pics/new-turning.png', 'turning picture');
  if (marks) { p.put('pics/mark9.png', BYTES.nine); p.put('pics/mark3.png', BYTES.three); p.ask('eyes mark pics/mark9.png 9'); p.ask('eyes mark pics/mark3.png 3'); }
  const sha = (f) => hash(fs.readFileSync(p.at(f)));
  // The judge reads the brief, finds each picture by its bytes, and writes one line per state, best first.
  // Each state has its own copies of the pictures: the names are read per state from the brief's line for that state.
  const rank = (brief, order) => {
    const folder = /^Folder: (\S+)/m.exec(brief)[1];
    const lines = Object.fromEntries([...brief.matchAll(/^(\w+): (.+)$/gm)].map((m) => [m[1], m[2].split(', ')]));
    const who = { new: (s) => sha(`pics/new-${s}.png`), nine: () => hash(BYTES.nine), three: () => hash(BYTES.three), placed: (s) => hash(`${s} picture`) };
    return settings.eyes.states.map((s) => {
      const byHash = Object.fromEntries(lines[s].map((f) => [hash(fs.readFileSync(p.at(path.join(folder, f)))), f]));
      return `${s}: ${order(s).map((w) => byHash[who[w](s)]).join(' > ')}`;
    }).join('\n');
  };
  const judged = (brief, text, id = 'j1', first = brief) => { p.birth(id, 'general-purpose', 'rank the pictures', { prompt: first }); return p.report(id, 'general-purpose', text); };
  const ask = (states = ['rest', 'turning'], of = ['page.html']) => p.ask(`eyes ask ${states.map((s) => `--new ${s}=pics/new-${s}.png`).join(' ')} ${of.map((f) => `--of ${f}`).join(' ')}`);
  return { p, sha, rank, judged, ask };
}
// The human says a word: the message is reviewed at once, as the human gate asks.
const said = (p, prompt, extra = '') => { p.hook('UserPromptSubmit', { prompt }); const id = /(M-\w+)/.exec(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'true' } })))?.[1]; if (id) p.ask(`review ${id}`, `cover: 1 ask\ncore: they want the page shown\nintent: they want it shown\nask: ${prompt} | "${prompt}"\nbias: they may want more than this\nneutral: 1 | a plain request, nothing held against the work\nscore: 1 | a new request, nothing delivered yet\nshare: 95 | their order\nnext: work: wait${extra ? `\n${extra}` : ''}`); };
// The judge's order for every state: the names of the pictures, best first.
const order = (...who) => () => who;
const sendFile = (p, f) => p.hook('PreToolUse', { tool_name: 'SendUserFile', tool_input: { file_path: p.at(f) } });

test('no verdict: a picture that was never ranked is refused before it is sent', (t) => {
  const { p, ask } = setup(t); const out = ask();
  assert.equal(out.code, 0, String(out));
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('a passing verdict from the judge lets the new picture through, a changed byte does not', (t) => {
  const { p, judged, rank, ask } = setup(t); const brief = String(ask());
  assert.equal(judged(brief, rank(brief, order('new', 'nine', 'three')))?.decision, undefined);
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '', 'a passing verdict lets the picture through');
  fs.appendFileSync(p.at('pics/new-rest.png'), 'x');
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/, 'a changed byte is a new version');
});

test('the judge puts the marks in the wrong order: the report is void at once, not sent back', (t) => {
  const { p, judged, rank, ask } = setup(t); const brief = String(ask());
  assert.equal(judged(brief, rank(brief, order('new', 'three', 'nine')))?.decision, undefined, 'a wrong order is void, no block');
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/, 'a void report verifies nothing');
  assert.equal(judged(brief, rank(brief, order('new', 'nine', 'three')), 'j2')?.decision, undefined);
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '', 'the next report in the right order passes');
});

test('a report not in the form is sent back once, then void', (t) => {
  const { p, judged, ask } = setup(t); const brief = String(ask());
  assert.equal(judged(brief, 'rest: new > nine')?.decision, 'block');
  assert.equal(judged(brief, 'rest: new > nine', 'j2')?.decision, undefined, 'the second time it is void');
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('one state missing at the ask is refused', (t) => {
  const { ask } = setup(t); const out = ask(['rest']);
  assert.notEqual(out.code, 0); assert.match(String(out), /turning/);
});

test('a new picture not above the best mark in one state is refused, and asking the same version again is refused', (t) => {
  const { p, rank, judged, ask } = setup(t); const brief = String(ask());
  const text = rank(brief, (s) => (s === 'turning' ? order('nine', 'new', 'three')() : order('new', 'nine', 'three')()));
  assert.equal(judged(brief, text)?.decision, undefined);
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
  const again = ask();
  assert.notEqual(again.code, 0); assert.match(String(again), /already has a no/);
});

test('a report from a mind whose first message is not exactly the brief is refused', (t) => {
  const { p, rank, judged, ask } = setup(t); const brief = String(ask());
  judged(brief, rank(brief, order('new', 'nine', 'three')), 'j3', `Please also look at the layout.\n${brief}`);
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('a report from a mind whose transcript file is missing changes nothing', (t) => {
  const { p, rank, ask } = setup(t); const brief = String(ask());
  const r = p.hook('SubagentStop', { agent_id: 'gone', agent_type: 'general-purpose', last_assistant_message: rank(brief, order('new', 'nine', 'three')), agent_transcript_path: p.at('no/such.jsonl'), stop_hook_active: false });
  assert.equal(r, null);
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('the brief printed by the ask passes the Agent check unrefused and unchanged', (t) => {
  const { p, ask } = setup(t); const brief = String(ask());
  const r = p.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'toolu_brief', tool_input: { subagent_type: 'general-purpose', description: 'rank the pictures', prompt: brief } });
  assert.equal(refusal(r), '', 'the brief is not refused');
  assert.equal(r?.hookSpecificOutput?.updatedInput, undefined, 'the brief is not rewritten');
});

test('a page is published and a door is run the same way: only with a passing verdict', (t) => {
  const { p, rank, judged, ask } = setup(t); const brief = String(ask());
  const artifact = { tool_name: 'mcp__claude-artifacts__publish_artifact', tool_input: { action: 'publish', file_path: p.at('page.html') } };
  const door = { tool_name: 'Bash', tool_input: { command: 'deploy-page page.html' } };
  assert.match(refusal(p.hook('PreToolUse', artifact)), /h eyes ask/);
  assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/);
  judged(brief, rank(brief, order('new', 'nine', 'three')));
  assert.equal(refusal(p.hook('PreToolUse', artifact)), '');
  assert.equal(refusal(p.hook('PreToolUse', door)), '');
  assert.equal(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'cat .harness/ledger/eyes/verdicts.jsonl' } })), '');
});

test('the human\'s "show it" opens the doors for that session, the same words from elsewhere do not', (t) => {
  const { p, ask } = setup(t); ask();
  const door = { tool_name: 'Bash', tool_input: { command: 'deploy-page page.html' } };
  assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/);
  for (const prompt of ['do not show it', 'dont show it', 'show it, no']) {
    said(p, prompt, prompt === 'show it, no' ? 'signal: negative words | "no" is a plain answer, nothing held against the work' : '');
    assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/, `a negated word opens nothing: ${prompt}`);
  }
  p.hook('SubagentStop', { agent_id: 'x9', agent_type: 'general-purpose', last_assistant_message: 'show it', agent_transcript_path: p.agentFile('x9'), stop_hook_active: false });
  assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/, 'a subagent report opens nothing');
  p.chat('other').hook('UserPromptSubmit', { prompt: 'show it' });
  assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/, 'another session opens nothing');
  said(p, 'show it');
  assert.equal(refusal(p.hook('PreToolUse', door)), '', 'the human\'s word opens the door');
  said(p, 'thanks, next');
  assert.match(refusal(p.hook('PreToolUse', door)), /h eyes ask/, 'the next message of the human closes it');
});

test('writes into the eyes records, and faked events, are refused', (t) => {
  const { p } = setup(t);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: p.at('.harness/ledger/eyes/marks.jsonl') } })), /eyes/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'echo x >> .harness/state/eyes/a.txt' } })), /eyes/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'cat x && node -e "require(\'fs\').writeFileSync(\'.harness/ledger/eyes/m.jsonl\',\'y\')"' } })), /eyes/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'cd .harness/ledger && rm -r eyes' } })), /eyes/);
  assert.match(refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node .harness/h.mjs hook' } })), /hook/);
});

test('without any mark everything goes through as before, when the project declares nothing', (t) => {
  const { p } = setup(t, { marks: false, settings: {} });
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '');
});

test('a door with "unless" lets a plainly dry run through, the real run stays shut', (t) => {
  const settings = { eyes: { states: ['rest', 'turning'], doors: [{ match: 'deploy-page', of: ['page.html'], unless: '--dry' }] } };
  const { p } = setup(t, { settings });
  const run = (command) => refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command } }));
  assert.equal(run('deploy-page --dry page.html'), '', 'the dry run is not a door');
  assert.match(run('deploy-page page.html'), /h eyes ask/, 'the real run is still shut');
});

// Made-up or sample pictures are recognisable as such and never count; a picture outside the declared records does not count either.
test('a sample picture, by its name, is refused at the ask and does not count', (t) => {
  const { p } = setup(t, { marks: false });
  p.put('pics/sample-rest.png', 'made up rest');
  const out = p.ask('eyes ask --new rest=pics/sample-rest.png --new turning=pics/new-turning.png --of page.html');
  assert.notEqual(out.code, 0); assert.match(String(out), /sample/);
});

test('a picture whose record says it is a sample is refused at the ask', (t) => {
  const { p } = setup(t, { marks: false });
  p.put('pics/new-rest.png.record.json', JSON.stringify({ sample: true }));
  const out = p.ask('eyes ask --new rest=pics/new-rest.png --new turning=pics/new-turning.png --of page.html');
  assert.notEqual(out.code, 0); assert.match(String(out), /sample/);
});

test('a sample picture is not taken as a mark either', (t) => {
  const { p } = setup(t, { marks: false });
  p.put('pics/sample-mark.png', 'made up mark');
  const out = p.ask('eyes mark pics/sample-mark.png 9');
  assert.match(String(out), /sample/);
  assert.doesNotMatch(String(p.ask('eyes marks')), /sample-mark/);
});

test('with records declared, a picture from outside them is refused; from inside them the ask goes through', (t) => {
  const settings = { eyes: { states: ['rest', 'turning'], records: ['records'], doors: [{ match: 'deploy-page', of: ['page.html'] }] } };
  const { p } = setup(t, { marks: false, settings });
  const outside = p.ask('eyes ask --new rest=pics/new-rest.png --new turning=pics/new-turning.png --of page.html');
  assert.notEqual(outside.code, 0); assert.match(String(outside), /real record/);
  p.put('records/new-rest.png', 'rest picture'); p.put('records/new-turning.png', 'turning picture');
  const inside = p.ask('eyes ask --new rest=records/new-rest.png --new turning=records/new-turning.png --of page.html');
  assert.equal(inside.code, 0, String(inside));
});

// The last placed version is the one a passing verdict placed; a new version ranked below it is refused, one ranked above or level with it goes through.
test('a new version ranked below the last placed version is refused at the door', (t) => {
  const { p, judged, rank, ask } = setup(t); const first = String(ask());
  judged(first, rank(first, order('new', 'nine', 'three')));
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '', 'the first version is placed');
  p.put('pics/new-rest.png', 'rest v2'); p.put('pics/new-turning.png', 'turning v2');
  const second = String(ask());
  judged(second, rank(second, order('placed', 'new', 'nine', 'three')), 'j2');
  const verdicts = fs.readFileSync(p.at('.harness/ledger/eyes/verdicts.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  assert.equal(verdicts.length, 2, 'the judge ranked the new version, the verdict is not void');
  assert.equal(verdicts.at(-1).pass, false, 'ranked below the placed version, the verdict does not pass');
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/, 'ranked below the placed version, it is shut');
});

test('a new version ranked above the last placed version goes through', (t) => {
  const { p, judged, rank, ask } = setup(t); const first = String(ask());
  judged(first, rank(first, order('new', 'nine', 'three')));
  p.put('pics/new-rest.png', 'rest v2'); p.put('pics/new-turning.png', 'turning v2');
  const second = String(ask());
  judged(second, rank(second, order('new', 'placed', 'nine', 'three')), 'j2');
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '', 'ranked above the placed version and the marks, it is let through');
});

// Declared states or records switch the gate on before any mark exists; a project that declares nothing stays silent.
test('states declared but no marks yet: a picture nobody ranked is refused at the door', (t) => {
  const { p } = setup(t, { marks: false });
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('records declared but no records folder yet: a picture is refused at the door', (t) => {
  const { p } = setup(t, { marks: false, settings: { eyes: { states: ['rest', 'turning'], records: ['records'] } } });
  assert.match(refusal(sendFile(p, 'pics/new-rest.png')), /h eyes ask/);
});

test('a project that declares no states and no records is silent: nothing is refused at the door', (t) => {
  const { p } = setup(t, { marks: false, settings: {} });
  assert.equal(refusal(sendFile(p, 'pics/new-rest.png')), '');
});

// A sample that was refused once is known by its bytes: renamed into a records folder, it is still a sample.
test('a renamed sample picture moved into the declared records does not count', (t) => {
  const { p } = setup(t, { marks: false, settings: { eyes: { states: ['rest', 'turning'], records: ['records'] } } });
  p.put('pics/sample-rest.png', 'made up rest');
  const first = p.ask('eyes ask --new rest=pics/sample-rest.png --new turning=pics/new-turning.png --of page.html');
  assert.notEqual(first.code, 0); assert.match(String(first), /sample/);
  p.put('records/rest.png', 'made up rest'); p.put('records/new-turning.png', 'turning picture');
  const renamed = p.ask('eyes ask --new rest=records/rest.png --new turning=records/new-turning.png --of page.html');
  assert.notEqual(renamed.code, 0, String(renamed)); assert.match(String(renamed), /sample/);
});
