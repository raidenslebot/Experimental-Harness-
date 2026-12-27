// How the harness gets better: it looks for its own weaknesses in what really happened, shows each one with a test,
// changes one thing at a time, and lets the gate decide. Every change stays on record with what it promised, and
// whether that came true.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { caller } from '../core/call.mjs';
import { config } from '../core/config.mjs';
import { clean, describe, gateOf } from './gate.mjs';
import { publish } from './live.mjs';
import { accept, ACCEPTED, accepted, exportHarness, git, tryGit } from '../core/git.mjs';
import { upstream } from './sync.mjs';
import { open as openWork } from '../prove/ledger.mjs';
import { all as allLessons, format, privateIn, stale } from '../prove/lessons.mjs';
import { commands, lint } from './lint.mjs';
import { report } from '../lead/account.mjs';
import { count, happened, measure, repeats } from '../lead/meter.mjs';
import { asks, reviews } from '../human/score.mjs';
import { appendLine, HOME, LEDGER, lock, newId, now, plural, Problem, read, readJson, readLines, ROOT, STATE, withLock } from '../core/util.mjs';
import { laws } from '../prove/gold.mjs';
import { undecided, value } from '../core/values.mjs';

const FILE = path.join(LEDGER, 'changes.jsonl');
const answers = () => readLines(FILE).filter((e) => e.t === 'answer');
const put = (e) => { withLock('changes', () => appendLine(FILE, { at: now(), ...e })); return e; };
export function changes() {
  const all = new Map();
  for (const e of readLines(FILE)) { if (e.t === 'start') all.set(e.id, { ...e, state: 'open', checks: 0 }); const c = all.get(e.id); if (!c) continue; if (e.t === 'check') { c.checks += 1; c.last = e; } if (e.t === 'accept') Object.assign(c, { state: 'accepted', commit: e.commit, acceptedAt: e.at, numbers: e.numbers }); if (e.t === 'drop') Object.assign(c, { state: 'dropped', why: e.why }); }
  return [...all.values()];
}
const rates = (since) => { const m = measure({ since }), h = happened(since); return { 'failed calls %': m.failedShare, 'wrong paths % of failures': m.wrongPathShare, 'text read twice %': m.rereadShare, 'cached input %': m.cached, 'reports sent back': h['report-returned']?.n || 0, 'reports checked': h['report-checked']?.n || 0, calls: m.calls }; };
const find = (id) => { const c = changes().find((x) => x.id === id || (id && x.id.endsWith(id))); if (!c) throw new Problem(`No change "${id}". Open: ${changes().filter((x) => x.state === 'open').map((x) => `${x.id} ${x.weak}`).join('; ') || 'none'}`); return c; };

// Where the harness is weak, from evidence only. Tier 1 decides which one matters most.
export function targets() {
  const out = [], done = changes();
  const add = (title, rows) => { if (rows.length) out.push(`${title}\n${rows.map((r) => `- ${r}`).join('\n')}`); };
  // A cause is answered by an accepted change of the Agnostic Harness, or by one accepted here for it; a change answer counts
  // only while its test is still here and still passes. A cause that no check can answer is shown apart and never counts.
  const last = (id) => answers().filter((x) => x.cause === id).at(-1);
  // Here a cause stays answered only while its test still runs and passes here, and while it fails at the parent commit of its change.
  const holds = (id) => { const x = last(id), up = upstream(); return !!x?.change && !!x.test && !!x.commit && !!up.root && fs.existsSync(path.join(HOME, x.test)) && tieHere(x) && runIn(ROOT, `.harness/${x.test}`) && failed(ver(up.root, `${x.commit}^`, x.test, 'before')); };
  const tieHere = (x) => !!x.names && (fs.existsSync(path.join(HOME, x.test)) && fs.readFileSync(path.join(HOME, x.test), 'utf8').includes(x.names));
  // In a child only the change tied to the cause by answer counts. In the Agnostic Harness itself an accepted change of its own counts while its test passes.
  const adoptedHere = (id) => done.some((c) => c.for === id && c.state === 'accepted' && !!c.kase && fs.existsSync(path.join(HOME, c.kase)) && runIn(ROOT, `.harness/${c.kase}`));
  const causes = reviews().filter((r) => r.cause && !['outside', 'unclear'].includes(r.part));
  const answered = new Map(causes.map((r) => [r.id, config().agnostic ? holds(r.id) : adoptedHere(r.id)]));
  const open = causes.filter((r) => !answered.get(r.id) && !last(r.id)?.impossible);
  add('Causes behind the human\'s complaints that no check answers yet:', open.map((r) => `${r.id} [${r.part}] ${r.cause}`));
  add('No check can exist for these (shown apart; they do not count as answered):', causes.filter((r) => !answered.get(r.id) && last(r.id)?.impossible).map((r) => `${r.id} [${r.part}] ${r.cause} | no check can exist: ${last(r.id).impossible}`));
  add('Answered, with the line of the test that names the case each one prevents:', causes.filter((r) => answered.get(r.id) && last(r.id)?.names).map((r) => `${r.id} [${r.part}] ${r.cause} | ${last(r.id).names}`));
  add('Order, for each open cause:', open.length ? ['1. in the Agnostic Harness: h improve start "<weakness>" --case tests/<name>.test.mjs --expect "<result>", then h improve check <H-id> once the test fails before and passes after', '2. here: h sync (brings the accepted change and its test file)', '3. here: h improve answer <M-id> --change <H-id> --test tests/<name>.test.mjs --names "<a line of that test that names the case it prevents>"', '   or: h improve answer <M-id> --impossible "<one line why no check can exist>"'] : []);
  add('The human\'s open requests:', asks().filter((a) => a.t === 'ask' && a.state === 'open').map((a) => `${a.id} ${a.text}`));
  const errors = (read(path.join(STATE, 'errors.log')) || '').trim().split('\n').filter(Boolean);
  add('Errors inside the harness:', errors.length ? [`${plural(errors.length, 'entry', 'entries')} in ${path.relative(ROOT, path.join(STATE, 'errors.log')).replaceAll('\\', '/')}, the last: ${errors.at(-1)}`] : []);
  add('Laws that are still ore. A trial would show whether they hold:', laws().filter((l) => l.grade === 'ore').slice(0, 5).map((l) => `${l.id}: ${l.end}`));
  const u = undecided();
  add('Undecided:', u.length ? [`values ${u.join(', ')}`] : []);
  const r = rates(0), h = happened();
  add('Measured on this project\'s transcripts:', r.calls ? Object.entries(r).map(([k, v]) => `${k}: ${v}`) : []);
  const spent = (() => { try { return report().split('\n').slice(1); } catch { return []; } })();
  add('Where the effort of tier 1 went, the largest share first:', spent);
  const least = value('repeat.times');
  add('Command sequences typed out again and again. A script does each in one step:', least === null ? [] : repeats().filter((x) => x.n >= least).slice(0, 5).map((x) => `${x.n} times by ${plural(x.by, 'mind')}: ${x.key}`));
  add('Accepted changes that promised a signal which has not appeared since:', done.filter((c) => c.state === 'accepted' && c.signal && !happened(Date.parse(c.acceptedAt))[c.signal]).map((c) => `${c.id} ${c.weak}: no "${c.signal}" yet. If it had its chance, it does nothing: take it out`));
  const used = Object.keys(h).filter((k) => k.startsWith('h ')).map((k) => k.slice(2));
  if (used.length) add('Commands nobody has used. Each one that stays must earn its place:', [[...commands()].filter((c) => !used.includes(c)).join(', ')].filter(Boolean));
  add('Lessons to renew or retire, because what they rest on changed:', allLessons().filter((l) => ['trusted', 'candidate'].includes(l.status) && stale(l)).map((l) => `${l.id}: ${stale(l)}`));
  add('Contradictions, repeats and dead references in the orders:', lint());
  add('Ideas waiting for their cheapest disproof:', openWork().guesses.filter((g) => g.for === 'harness').map((g) => `${g.id} ${g.text} | test: ${g.test}`));
  add('Changes under way:', done.filter((c) => c.state === 'open').map((c) => `${c.id} ${c.weak} (case ${c.kase}, ${plural(c.checks, 'check')})`));
  add('Dropped before. Don\'t repeat these without something new:', done.filter((c) => c.state === 'dropped').map((c) => `${c.weak}: ${c.why}`));
  return out.length ? out.join('\n') : 'Nothing measurable is wrong. Look for what is missing: break it on purpose, read a long transcript, compare it with the newest published ideas.';
}

const withVersions = (fn) => {
  const base = accepted(ROOT);
  if (!base) throw new Problem('This folder has no git history yet. Commit the harness first: git add .harness, then git commit');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-base-'));
  try { return fn(exportHarness(ROOT, base, dir), base); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

export function begin(weak, { case: kase, expect, signal, for: f } = {}) {
  if (!weak || !kase || kase === true || !expect || expect === true) throw new Problem('Write: h improve start "<weakness>" --case tests/<name>.test.mjs --expect "<what will be measurably better>" [--signal <event the change will log>] [--for <message id>]. The case is a small test that fails today because of the weakness.');
  if (!fs.existsSync(path.join(HOME, kase))) throw new Problem(`.harness/${kase} does not exist. Write the case first: it shows the weakness and fails today.`);
  const id = newId('H', readLines(FILE).map((e) => e.id));
  put({ t: 'start', id, weak, kase, expect, signal: signal === true ? '' : signal || '', for: f === true ? '' : f || '', before: rates(0) });
  return `${id} is open. Change one thing. Then: h improve check ${id}`;
}
// Runs the gate. On a pass the change is committed and becomes the accepted version, which every project gets. No project can
// send an improvement of its own while this runs.
export function check(id, options) {
  const release = lock('sync', { wait: false });
  try { return judge(id, options); } finally { release(); }
}
function judge(id, { worth, changed, outside } = {}) {
  const c = find(id);
  if (c.state !== 'open') throw new Problem(`${c.id} is ${c.state}.`);
  if (outside && caller().session) throw new Problem('--outside belongs to the human and the designer: it lets a change through that opens a guard. Show them your evidence instead.');
  if (config().agnostic) throw new Problem('Changes to the shared harness are accepted by the Agnostic Harness. Run: h sync');
  const ahead = tryGit(ROOT, ['rev-parse', '--verify', '-q', ACCEPTED]);
  if (ahead && tryGit(ROOT, ['merge-base', '--is-ancestor', ACCEPTED, 'HEAD']) === null) throw new Problem(`The accepted version has moved on, because a project sent an improvement. Bring it in first: git merge ${ACCEPTED}`);
  const why = Object.fromEntries([].concat(changed || []).filter((x) => x !== true).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
  const r = withVersions((base) => gateOf(base, { candidate: HOME, kase: c.kase, worth: worth === true ? '' : worth, changed: why, outside: !!outside }));
  put({ t: 'check', id: c.id, ok: r.ok, problems: r.problems, notes: r.notes, numbers: r.numbers });
  count(r.ok ? 'change-accepted' : 'change-refused');
  if (!r.ok) return `Refused:\n- ${r.problems.join('\n- ')}\nThis is not a failure of the idea yet. Fix what is measured, or drop it: h improve drop ${c.id} "<what was learned>"`;
  // Only the shared part goes into the history, which may be public, and with it the lessons that hold anywhere.
  git(ROOT, ['add', '-A', '--', '.harness']);
  for (const x of ['ledger', 'lessons', 'library', 'project.json', 'base.json']) tryGit(ROOT, ['reset', '-q', '--', `.harness/${x}`]);
  const general = allLessons().filter((l) => l.scope === 'agnostic' && l.status === 'trusted' && !privateIn(format(l)).length).map((l) => path.relative(ROOT, l.file).replaceAll('\\', '/'));
  if (general.length) git(ROOT, ['add', '-f', '--', ...general]);
  // Work that was committed before it was examined is already in the history: there is nothing left to commit, only to accept.
  if (git(ROOT, ['diff', '--cached', '--name-only'])) git(ROOT, ['-c', 'user.name=harness', '-c', 'user.email=harness@localhost', 'commit', '-q', '-m', `${c.id} ${c.weak}\n\nExpected: ${c.expect}\n${[...r.notes, describe(r)].join('\n')}`]);
  const commit = git(ROOT, ['rev-parse', 'HEAD']);
  accept(ROOT, commit); publish(ROOT, commit);
  put({ t: 'accept', id: c.id, commit, numbers: r.numbers.new });
  return `Accepted as ${commit.slice(0, 10)}: ${plural(r.moved.length, 'file')} changed. ${describe(r)}.${r.notes.length ? ` ${r.notes.join('. ')}.` : ''}\nIt still has to prove itself in real work: ${c.expect}`;
}
export function drop(id, why) {
  const c = find(id);
  if (!why) throw new Problem('Say what was learned, so that nobody tries the same again.');
  put({ t: 'drop', id: c.id, why });
  return `${c.id} is dropped. Take back only its own changes: git diff ${ACCEPTED} -- .harness`;
}
// What each accepted change promised, and how the measurements have moved since.
export function history() {
  const all = changes();
  if (!all.length) return 'No changes yet.';
  return all.map((c) => {
    if (c.state !== 'accepted') return `${c.id} [${c.state}] ${c.weak}${c.why ? `: ${c.why}` : ''}`;
    const later = rates(Date.parse(c.acceptedAt));
    const moved = later.calls ? Object.keys(later).filter((k) => k.includes('%') && later[k] !== c.before?.[k]).map((k) => `${k} ${c.before?.[k]} -> ${later[k]}`).join(', ') : '';
    return `${c.id} [accepted ${c.acceptedAt.slice(0, 10)}] ${c.weak}. Promised: ${c.expect}.${moved ? ` Since then: ${moved}` : ''}`;
  }).join('\n');
}

// A cause is answered only by a change the Agnostic Harness accepted that has arrived here, with a test here that passes
// now and fails before the change. Only the change's id comes down; nothing about the cause or the human goes up.
// Node runs an empty test file as one passing test of its own, so that row is not counted: a test runs only when it has tests of its own.
// The same isolation as a gate's test run (gate.mjs node): the caller's harness variables and test context do not reach the test.
export const runOut = (dir, file) => { const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { cwd: dir, encoding: 'utf8', timeout: 240000, env: clean() }); const rows = [...(r.stdout || '').matchAll(/^\s*(not ok|ok) \d+ - (.*)$/gm)].filter((m) => !m[2].trim().endsWith(path.basename(file)) && !/ # (SKIP|TODO)/i.test(m[2])); return { status: r.status, ran: rows.length, passed: rows.filter((m) => m[1] === 'ok').length }; };
const passes = (o) => o.status === 0 && o.ran >= 1 && o.passed === o.ran;
const failed = (o) => o.status !== 0;
const runIn = (dir, file) => passes(runOut(dir, file));
// Fixed folders under the ledger, overwritten each time (exportHarness overwrites), so nothing is left to delete.
const ver = (root, commit, test, tag) => { const dir = path.join(LEDGER, 'verify', tag); const folder = exportHarness(root, commit, dir); fs.mkdirSync(path.dirname(path.join(folder, test)), { recursive: true }); fs.copyFileSync(path.join(HOME, test), path.join(folder, test)); return runOut(dir, `.harness/${test}`); };
export function answer(cause, { change, test, impossible, names } = {}) {
  if (!cause || cause === true || !reviews().some((r) => r.id === cause && r.cause)) throw new Problem(`No cause "${cause}" with a complaint here. Run: h improve`);
  if (impossible && impossible !== true) { put({ t: 'answer', cause, impossible }); return `${cause}: no check can exist, because ${impossible}. Shown as such; it does not count as answered.`; }
  if (!change || change === true || !test || test === true) throw new Problem('Write: h improve answer <M-id> --change <H-id of the Agnostic Harness> --test tests/<name>.test.mjs --names "<a line of that test that names the case it prevents>", or --impossible "<one line>".');
  const up = upstream();
  if (!up.root) throw new Problem(up.none || 'This project has no Agnostic Harness to take the change from.');
  if (!fs.existsSync(path.join(HOME, test))) throw new Problem(`.harness/${test} does not exist. Write the test first: it must fail without the change.`);
  const hit = git(up.root, ['log', '--format=%H%x09%s', ACCEPTED]).split('\n').map((l) => l.split('\t')).find(([, s]) => s && s.startsWith(`${change} `));
  if (!hit) throw new Problem(`${change} is not in the accepted history of the Agnostic Harness.`);
  const base = readJson(path.join(HOME, 'base.json'), {}).commit;
  if (!base || tryGit(up.root, ['merge-base', '--is-ancestor', hit[0], base]) === null) throw new Problem(`${change} has not arrived here yet. Run: h sync`);
  if (!names || names === true) throw new Problem('Name the case the test prevents: --names "<a line of the test that says which case it prevents>". A change is tied to a cause only through that line.');
  if (!runIn(ROOT, `.harness/${test}`)) throw new Problem(`.harness/${test} does not pass here with ${change}. Nothing is answered.`);
  if (!failed(ver(up.root, `${hit[0]}^`, test, 'before'))) throw new Problem(`.harness/${test} does not fail without ${change} (it passes, or runs no test of its own), so it does not show the cause. Nothing is answered.`);
  if (!fs.readFileSync(path.join(HOME, test), 'utf8').includes(names)) throw new Problem(`${names} is not in .harness/${test}. Nothing is answered.`);
  put({ t: 'answer', cause, change, commit: hit[0], test, names });
  return `${cause} is answered by ${change}: .harness/${test} fails before the change and passes with it.`;
}
// A change made before improve start existed counts only with a test that fails before its commit and passes at it.
export function adopt(commit, { case: kase, expect } = {}) {
  if (!commit || commit === true || !kase || kase === true || !expect || expect === true) throw new Problem('Write: h improve adopt <commit> --case tests/<name>.test.mjs --expect "<what gets measurably better>".');
  const sha = tryGit(ROOT, ['rev-parse', '--verify', '-q', `${commit}^{commit}`]);
  if (!sha) throw new Problem(`No commit "${commit}" here.`);
  if (!fs.existsSync(path.join(HOME, kase))) throw new Problem(`.harness/${kase} does not exist. Write the test first.`);
  if (!failed(ver(ROOT, `${sha}^`, kase, 'before')) || !passes(ver(ROOT, sha, kase, 'after'))) throw new Problem(`.harness/${kase} must fail before ${sha.slice(0, 10)} and pass at it. Nothing is adopted.`);
  const weak = git(ROOT, ['log', '-1', '--format=%s', sha]);
  const id = newId('H', readLines(FILE).map((e) => e.id));
  put({ t: 'start', id, weak, kase, expect, signal: '', for: '', before: rates(0), adopted: true });
  put({ t: 'accept', id, commit: sha, numbers: {}, adopted: true });
  return `${id} adopted from ${sha.slice(0, 10)}: ${weak}. Promised: ${expect}.`;
}
