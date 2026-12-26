// Keeps this project's harness and the Agnostic Harness improving each other. Anything shared that got better here goes
// there at once, through the same gate as every other change. What was accepted there comes here.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { clean, copyHarness, gateOf } from './gate.mjs';
import { generate } from './host.mjs';
import { publish, renewed } from './live.mjs';
import { ACCEPTED, accept, accepted, commitFiles, exportHarness, tryGit } from '../core/git.mjs';
import { carry, privateIn } from '../prove/lessons.mjs';
import { globRe, HOME, isInside, LEDGER, LESSONS, lock, now, plural, read, readJson, readLines, samePath, sha, signature, STATE, write, writeJson } from '../core/util.mjs';
import { inherit } from '../core/values.mjs';

const BASE = path.join(HOME, 'base.json');
const SHARED = path.join(HOME, 'shared.json');
const LOG = path.join(STATE, 'sync.json');

// The files that are the same in every project, by the patterns in shared.json.
export function sharedFiles(dir = HOME, rules = readJson(path.join(dir, 'shared.json'), null) || readJson(SHARED, { files: [], not: [] })) {
  const yes = rules.files.map((g) => globRe(g)), no = (rules.not || []).map((g) => globRe(g)), out = [];
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = prefix ? `${prefix}/${e.name}` : e.name;
      if (no.some((re) => re.test(r))) continue;
      if (e.isDirectory()) { if (!['state', 'node_modules', '.git'].includes(e.name)) walk(path.join(d, e.name), r); } else if (yes.some((re) => re.test(r))) out.push(r);
    }
  };
  if (fs.existsSync(dir)) walk(dir, '');
  return out.sort();
}
// Line endings differ between computers and don't make a file different.
const digest = (f, content) => sha(content.toString('latin1').replaceAll('\r\n', '\n'));
const hash = (dir, f) => { try { return digest(f, fs.readFileSync(path.join(dir, f))); } catch { return null; } };
export const hashAll = (dir, files) => Object.fromEntries(files.map((f) => [f, hash(dir, f)]));

// Takes a file out of a harness, and the folders that are empty without it.
export function takeOut(home, f) {
  fs.rmSync(path.join(home, f), { force: true });
  for (let d = path.dirname(path.join(home, f)); isInside(d, home) && !samePath(d, home); d = path.dirname(d)) try { fs.rmdirSync(d); } catch { return; }
}

// Where this project's Agnostic Harness is, or why there is none to talk to.
export function upstream() {
  const p = config().agnostic;
  if (!p || samePath(path.resolve(p), path.dirname(HOME))) return { none: 'this is the Agnostic Harness itself' };
  const root = path.resolve(p);
  if (!fs.existsSync(path.join(root, '.harness', 'h.mjs'))) return { none: `the Agnostic Harness is not on this computer (${p}); improvements wait here until a session runs where it is` };
  const commit = accepted(root);
  return commit ? { root, commit } : { none: `the Agnostic Harness in ${p} has no git history, so nothing can be accepted there` };
}

// What differs, file by file, compared with the last common state.
export function plan(there) {
  const base = readJson(BASE, { files: {} }).files, mine = hashAll(HOME, sharedFiles()), theirs = hashAll(there, sharedFiles(there));
  const out = { promote: [], pull: [], merge: [], goneHere: [], goneThere: [] };
  for (const f of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const [b, m, t] = [base[f], mine[f], theirs[f]];
    if (m === t) continue;
    if (!m) (b ? out.goneHere : out.pull).push(f);
    else if (!t) (b === m ? out.goneThere : out.promote).push(f);
    else if (b === t) out.promote.push(f);
    else if (b === m) out.pull.push(f);
    else out.merge.push(f);
  }
  return out;
}
// Laws about how minds work hold everywhere. What this project proved about them goes into the shared book.
function lawsToSend(there) {
  const file = path.join(there, 'prove', 'gold.json'), book = readJson(file, []), ours = readLines(path.join(LEDGER, 'gold.jsonl')), news = new Map();
  for (const l of ours) { const { at, gone, ...law } = { ...news.get(l.id), ...l }; if (!gone && ['silver', 'gold'].includes(law.grade) && !privateIn(JSON.stringify(law)).length) news.set(law.id, law); else news.delete(l.id); }
  const next = [...book.filter((l) => !news.has(l.id)), ...news.values()], same = [...news.values()].every((l) => JSON.stringify(book.find((x) => x.id === l.id)) === JSON.stringify(l));
  return same ? null : Buffer.from(`${JSON.stringify(next, null, 1)}\n`);
}

// Both sides changed the same file: put the changes together line by line, or say that somebody must. What both had in common
// can be older for one file than for the rest, when an exchange could not settle it.
function mergeThree(f, u, there) {
  const base = readJson(BASE, {}), from = base.from?.[f] || base.commit;
  if (!from) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-merge-'));
  try {
    const [a, o, b] = ['mine', 'base', 'theirs'].map((n) => path.join(tmp, n)), lf = (x) => x.toString('utf8').replaceAll('\r\n', '\n');
    const common = execFileSync('git', ['show', `${from}:.harness/${f}`], { cwd: u.root, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: Infinity });
    // Measured against anything else, one side's work would look like something the other one took out.
    if (digest(f, common) !== base.files?.[f]) return null;
    fs.writeFileSync(a, lf(fs.readFileSync(path.join(HOME, f)))); fs.writeFileSync(b, lf(fs.readFileSync(path.join(there, f)))); fs.writeFileSync(o, lf(common));
    return execFileSync('git', ['merge-file', '-p', a, o, b], { cwd: tmp, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: Infinity });
  } catch { return null; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// The state both have in common from now on. Files that still differ keep their old one, with the version it came from.
export function common(before, commit, agreed, open) {
  const files = { ...agreed }, from = {};
  for (const f of open) if (before.files?.[f]) { files[f] = before.files[f]; from[f] = before.from?.[f] || before.commit; }
  return { commit, files, ...(Object.keys(from).length ? { from } : {}) };
}

// Automatic inheritance is narrower than h sync. It only takes an untouched child baseline straight to the accepted parent's
// version. Promotion, three-way merges, lessons, laws and values stay where a person can judge them: in manual h sync.
const PULL = path.join(STATE, 'pull-journal');
const atomicFile = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try { fs.writeFileSync(temp, content); fs.renameSync(temp, file); } finally { fs.rmSync(temp, { force: true }); }
};
// Puts back every file and the base of a commit that was cut off. Safe to call again if the process dies while restoring.
function recoverPull() {
  if (!fs.existsSync(PULL)) return null;
  const manifest = readJson(path.join(PULL, 'journal.json'), null);
  if (!manifest) return null;
  for (const x of [...manifest.files].reverse()) {
    const dest = path.join(HOME, x.f);
    if (x.existed) atomicFile(dest, fs.readFileSync(path.join(PULL, x.backup)));
    else { fs.rmSync(dest, { force: true }); takeOut(HOME, x.f); }
  }
  if (manifest.baseExisted) atomicFile(BASE, fs.readFileSync(path.join(PULL, 'base.backup')));
  else fs.rmSync(BASE, { force: true });
  fs.rmSync(PULL, { recursive: true, force: true });
  return manifest;
}
// Copies old files, old base and a manifest aside before the first live file is touched. The rename publishes the journal whole.
function pullJournal(files) {
  const tag = `${process.pid}-${Math.random().toString(36).slice(2)}`, stage = path.join(STATE, `pull-journal.new-${tag}`);
  fs.mkdirSync(path.join(stage, 'backup'), { recursive: true });
  const entries = files.map((f, i) => {
    const source = path.join(HOME, f);
    if (!fs.existsSync(source)) return { f, existed: false, backup: null };
    const backup = `backup/${i}`;
    fs.copyFileSync(source, path.join(stage, backup));
    return { f, existed: true, backup };
  });
  const baseExisted = fs.existsSync(BASE);
  if (baseExisted) fs.copyFileSync(BASE, path.join(stage, 'base.backup'));
  fs.writeFileSync(path.join(stage, 'journal.json'), JSON.stringify({ files: entries, baseExisted }));
  fs.renameSync(stage, PULL);
}
// Checks staged candidates before they go near the live harness: syntax, JSON, and the child's own tests that mention a
// changed file, plus its quick smoke test when it has one. No applicable test is fine; syntax was still checked.
function validatePull(candidate, files, timeout) {
  for (const f of files) {
    const file = path.join(candidate, '.harness', f);
    if (/\.json$/.test(f)) try { JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return `${f} is not valid JSON: ${e.message}`; }
    if (!/\.(?:mjs|cjs|js)$/.test(f)) continue;
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', timeout: Math.max(1000, Math.min(timeout, 15000)), windowsHide: true, env: { ...clean(), HARNESS_QUIET: '1' } });
    if (r.error?.code === 'ETIMEDOUT') return `the syntax check of ${f} timed out`;
    if (r.status !== 0) return `${f} does not parse: ${(String(r.stderr || r.stdout).split('\n').find((l) => /Error/.test(l)) || 'node --check failed').trim()}`;
  }
  const dir = path.join(candidate, '.harness', 'tests'), picked = [];
  const walk = (folder, prefix = '') => {
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(folder, e.name), rel);
      else if (e.name.endsWith('.test.mjs')) {
        const text = fs.readFileSync(path.join(folder, e.name), 'utf8').replaceAll('\\\\', '/');
        if (rel === 'quick.test.mjs' || files.some((f) => text.includes(f))) picked.push(rel);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  if (!picked.length) return null;
  // One process, so a timeout really ends the hanging test instead of leaving its worker behind.
  const r = spawnSync(process.execPath, ['--test', '--test-isolation=none', '--test-reporter=tap', ...picked.map((f) => path.join('.harness', 'tests', f))], { cwd: candidate, encoding: 'utf8', timeout, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...clean(), HARNESS_QUIET: '1' } });
  if (r.error?.code === 'ETIMEDOUT') return `child tests did not finish within ${timeout} ms`;
  if (r.error) return `child tests could not start: ${r.error.message}`;
  if (r.status !== 0) {
    const failed = [...String(r.stdout).matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]);
    return `child tests failed: ${failed.join('; ') || String(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`;
  }
  return null;
}
// Automatic parent-to-child pull. Returns a text result like sync; never throws for an ordinary refusal, timeout or failed
// validation. A result is cached against the whole picture, so a failure is not retried on the next turn. onBeforeWrite is a
// test seam for cutting the process off in the middle of a commit.
export function pullAccepted({ timeout = 60000, onBeforeWrite } = {}) {
  const u = upstream();
  if (!u.root) return `Nothing to pull automatically: ${u.none}.`;
  let release;
  try { release = lock('sync', { wait: false, dir: path.join(u.root, '.harness', 'state') }); }
  catch (e) { return `Automatic pull skipped: ${e?.message || e}`; }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-pull-'));
  const say = (ok, text) => { writeJson(LOG, { at: now(), ok, text, state: picture(u.root), auto: true }); return text; };
  try {
    u.commit = accepted(u.root);
    if (!u.commit) return 'Automatic pull skipped: the parent has no accepted version.';
    // A process cut off during apply left a journal. Put the last healthy state back and refuse to retry it by itself.
    const recovered = recoverPull();
    if (recovered) return say(false, `Automatic pull had been interrupted while applying ${recovered.files.map((x) => x.f).join(', ')}. Restored the previous files and base; nothing was retried.`);
    const last = lastSync();
    if (last?.state === picture(u.root)) return last.text || '';
    const there = exportHarness(u.root, u.commit, path.join(work, 'accepted'));
    let p = plan(there);
    if (!p.pull.length) {
      const left = [...p.promote, ...p.merge, ...p.goneHere, ...p.goneThere];
      return say(true, `Automatic pull: nothing of the parent's accepted files applies to this child${left.length ? ` (left for manual h sync: ${left.join(', ')})` : ''}.`);
    }
    const wanted = [...p.pull], candidate = path.join(work, 'candidate'), stage = path.join(candidate, '.harness');
    copyHarness(HOME, stage);
    for (const f of wanted) { const dest = path.join(stage, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(there, f), dest); }
    const problem = validatePull(candidate, wanted, timeout);
    if (problem) return say(false, `Automatic pull refused ${wanted.join(', ')}: ${problem}. Kept the previous files and base.`);
    // The child may have been edited while its tests ran. Only commit when the same files are still plain parent pulls.
    p = plan(there);
    if ([...p.pull].sort().join('\n') !== [...wanted].sort().join('\n')) return say(false, `Automatic pull deferred ${wanted.join(', ')}: the child changed while validation was running. Kept the previous files and base; manual h sync can settle it.`);
    let done = null;
    try {
      pullJournal(wanted);
      for (const [i, f] of wanted.entries()) {
        onBeforeWrite?.(f, i);
        atomicFile(path.join(HOME, f), fs.readFileSync(path.join(stage, f)));
      }
      const before = readJson(BASE, { files: {} }), next = { ...before, files: { ...(before.files || {}) }, from: { ...(before.from || {}) } };
      // Each newly common file remembers the accepted commit it came from, so a later manual three-way merge has its base.
      for (const f of wanted) { next.files[f] = hash(there, f); next.from[f] = u.commit; }
      atomicFile(BASE, `${JSON.stringify(next, null, 1)}\n`);
      // Renaming the journal aside marks the commit complete; a later rollback must never undo a completed one.
      done = path.join(STATE, `pull-journal.done-${process.pid}-${Math.random().toString(36).slice(2)}`);
      fs.renameSync(PULL, done);
    } catch (e) {
      let restored = false;
      try { restored = !!recoverPull(); } catch { restored = false; }
      return say(false, `Automatic pull failed while applying ${wanted.join(', ')}: ${e?.message || e}. ${restored ? 'Restored the previous files and base.' : `The previous state may need manual recovery from ${PULL}.`}`);
    }
    if (done) try { fs.rmSync(done, { recursive: true, force: true }); } catch { /* the committed state is already whole */ }
    const said = [`Fetched automatically from the Agnostic Harness: ${wanted.join(', ')}`];
    try { renewed(HOME); } catch (e) { said.push(`The pull was saved, but telling the running process failed: ${e?.message || e}`); }
    try { said.push(generate()); } catch (e) { said.push(`The pull was saved, but rebuilding generated files failed: ${e?.message || e}`); }
    try { register(u.root); } catch { /* the parent's registry is not part of the child's commit */ }
    return say(true, said.filter(Boolean).join('\n'));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    release();
  }
}

// Automatic promotion is opt-in by exact path or glob in project.json's "reusable" list. Today's "**" shared.json says
// which files may travel in manual sync, not which changes are reusable in every project; there is no semantic classifier
// here, and nothing is sent from a child that has not named it.
const PROMOTE = path.join(STATE, 'promote.json');
function reusableRules() {
  const raw = readJson(path.join(HOME, 'project.json'), {}).reusable;
  if (!Array.isArray(raw)) return [];
  return raw.map((g) => String(g).trim().replaceAll('\\', '/').replace(/^\.harness\//, '')).filter((g) => g && !g.startsWith('/') && !g.split('/').includes('..'));
}
const promotePicture = (root) => sha(JSON.stringify([accepted(root), hashAll(HOME, sharedFiles()), signature(BASE), signature(path.join(HOME, 'project.json'))]));
const GATE_WRAPPER = [
  "import { pathToFileURL } from 'node:url';",
  "const { gateOf } = await import(pathToFileURL(process.argv[1]).href);",
  "let text = ''; for await (const d of process.stdin) text += d;",
  "process.stdout.write(JSON.stringify(gateOf(process.argv[2], JSON.parse(text))));",
].join('\n');
// The parent's own gate is authoritative. It runs in a child process tree so that a timeout can end the whole gate,
// including its tests, and leave the parent untouched.
function gateBounded(base, options, timeout) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', GATE_WRAPPER, path.join(base, 'grow', 'gate.mjs'), base], { cwd: path.dirname(base), env: { ...clean(), HARNESS_QUIET: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    let out = '', err = '', ended = false, timer;
    const finish = (r) => { if (ended) return; ended = true; clearTimeout(timer); done(r); };
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ ok: false, problems: [`the parent gate could not start: ${e?.message || e}`] }));
    child.on('close', (code) => {
      if (ended) return;
      try { finish(JSON.parse(out)); } catch { finish({ ok: false, problems: [`the parent gate gave no answer: ${(err || out || 'it ended').split('\n').find((l) => /error/i.test(l)) || `it exited with ${code}`}`] }); }
    });
    child.stdin.on('error', () => {});
    timer = setTimeout(() => {
      if (ended) return;
      try {
        if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
      } catch { /* the answer below is still the refusal */ }
      finish({ ok: false, problems: [`the parent gate did not finish within ${timeout} ms; no change was sent`] });
    }, timeout);
    child.stdin.end(JSON.stringify(options));
  });
}
// Nothing from a child may land on a parent whose accepted version is not its clean HEAD. Unrelated untracked files are
// left alone; a new file whose path is already occupied there is not ours to overwrite.
function parentBlocked(u, there, files) {
  const head = tryGit(u.root, ['rev-parse', 'HEAD']);
  if (head !== u.commit) return 'the parent working tree is not at its accepted version (it has unfinished work)';
  const dirty = tryGit(u.root, ['status', '--porcelain', '--untracked-files=no']);
  if (dirty === null) return 'the parent working tree could not be read';
  if (dirty.trim()) return 'the parent has uncommitted local changes';
  for (const f of files.keys()) if (!fs.existsSync(path.join(there, f)) && fs.existsSync(path.join(u.root, '.harness', f))) return `the parent has a local untracked file at ${f}`;
  return '';
}

// Automatic child->parent promotion. Only explicitly reusable, privacy-clean p.promote files are sent; the parent's own
// gate decides. The shared sync lock is held for one promotion, never across pullAccepted. onBeforeAccept/onBeforeCommit are
// not exposed: the gate is the only test seam in production paths.
export async function promoteAccepted({ timeout = 180000 } = {}) {
  const u = upstream();
  if (!u.root) return `Nothing to promote automatically: ${u.none}.`;
  let release;
  try { release = lock('sync', { wait: false, dir: path.join(u.root, '.harness', 'state') }); }
  catch (e) { return `Automatic promotion skipped: ${e?.message || e}`; }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-promote-'));
  const say = (ok, text, extra = {}) => { writeJson(PROMOTE, { at: now(), ok, text, state: promotePicture(u.root), auto: true, ...extra }); return text; };
  try {
    u.commit = accepted(u.root);
    if (!u.commit) return 'Automatic promotion skipped: the parent has no accepted version.';
    const before = promotePicture(u.root), last = readJson(PROMOTE, null);
    if (last?.state === before) return last.text || '';
    const rules = reusableRules();
    const there = exportHarness(u.root, u.commit, path.join(work, 'accepted'));
    const p = plan(there), files = new Map(), leaks = [];
    const eligible = p.promote.filter((f) => rules.some((g) => globRe(g).test(f)));
    if (!eligible.length) return say(true, rules.length ? `Automatic promotion: no explicitly reusable child change is ready${p.promote.length ? ` (${p.promote.length} not listed)` : ''}.` : 'Automatic promotion: no reusable files are declared in project.json; local changes stay here.');
    // Same privacy boundary as manual h sync, and the public commit message's file names are checked too.
    const known = sharedFiles(there).map((f) => read(path.join(there, f)) || '').join('\n');
    for (const f of eligible) {
      const secrets = [...new Set([...privateIn(fs.readFileSync(path.join(HOME, f), 'utf8'), known), ...privateIn(f, known)])];
      if (secrets.length) { leaks.push(`${f} names ${secrets.join(', ')}, so it cannot go to the parent`); continue; }
      files.set(f, fs.readFileSync(path.join(HOME, f)));
    }
    if (leaks.length) return say(false, `Automatic promotion refused: ${leaks.join('; ')}. Nothing was sent.`);
    const blocked = parentBlocked(u, there, files);
    if (blocked) return say(false, `Automatic promotion deferred: ${blocked}. Nothing was sent; manual h sync can settle it.`);
    const next = path.join(work, 'next', '.harness');
    copyHarness(there, next);
    for (const [f, c] of files) write(path.join(next, f), c);
    const g = await gateBounded(there, { candidate: next, worth: '', changed: {} }, timeout);
    if (!g.ok) return say(false, `Automatic promotion refused by the parent gate: ${(g.problems || ['no reason given']).join('; ')}. Parent and baseline are unchanged.`);
    const again = parentBlocked(u, there, files);
    if (again) return say(false, `Automatic promotion deferred: ${again}. Nothing was sent; manual h sync can settle it.`);
    if (accepted(u.root) !== u.commit) return say(false, 'Automatic promotion deferred: the accepted parent version moved on while the gate ran. Nothing was sent.');
    const names = [...files.keys()], message = `Adopt a reusable improvement from a project: ${names.join(', ')}`;
    const commit = commitFiles(u.root, u.commit, new Map([...files].map(([f, c]) => [`.harness/${f}`, c])), message);
    let landed;
    try { landed = accept(u.root, commit); }
    catch (e) { return say(false, `Automatic promotion refused: ${e?.message || e}. Parent and baseline are unchanged.`); }
    if (!landed) {
      const back = tryGit(u.root, ['update-ref', ACCEPTED, u.commit, commit]);
      return say(false, `Automatic promotion deferred: the parent folder could not take ${names.join(', ')} without disturbing its local work. ${back !== null ? 'The accepted version was left where it was.' : `Its accepted version is at ${commit.slice(0, 10)}; merge it by hand.`}`);
    }
    const said = [`Promoted automatically to the Agnostic Harness as ${commit.slice(0, 10)}: ${names.join(', ')}`];
    try { publish(u.root, commit); } catch (e) { said.push(`The parent accepted it, but publishing its live copy failed: ${e?.message || e}`); }
    try {
      const old = readJson(BASE, { files: {} }), nb = { ...old, files: { ...(old.files || {}) }, from: { ...(old.from || {}) } };
      for (const f of names) { nb.files[f] = hash(HOME, f); nb.from[f] = commit; }
      atomicFile(BASE, `${JSON.stringify(nb, null, 1)}\n`);
    } catch (e) { said.push(`The parent accepted it, but this child's base.json could not be updated: ${e?.message || e}. h sync settles the baseline.`); }
    try {
      fs.mkdirSync(path.join(u.root, '.harness', 'state'), { recursive: true });
      fs.appendFileSync(path.join(u.root, '.harness', 'state', 'inherited.jsonl'), `${JSON.stringify({ at: now(), from: config().name, harness: config().harness, fromRoot: path.dirname(HOME), previous: u.commit, commit, files: names })}\n`);
    } catch (e) { said.push(`The parent accepted it, but its local provenance record failed: ${e?.message || e}`); }
    return say(true, said.join('\n'), { commit, files: names, previous: u.commit });
  } catch (e) {
    return say(false, `Automatic promotion failed before anything was accepted: ${e?.message || e}. Parent and baseline are unchanged.`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    release();
  }
}

export function sync({ dry = false, worth, changed } = {}) {
  const u = upstream();
  if (!u.root) return `Nothing to sync: ${u.none}.`;
  const release = lock('sync', { wait: false, dir: path.join(u.root, '.harness', 'state') });
  u.commit = accepted(u.root);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-sync-')), said = [], failed = [];
  try {
    const there = exportHarness(u.root, u.commit, path.join(work, 'accepted'));
    const p = plan(there), files = new Map(), known = sharedFiles(there).map((f) => read(path.join(there, f)) || '').join('\n');
    for (const f of [...p.promote, ...p.merge]) {
      let content = fs.readFileSync(path.join(HOME, f));
      if (p.merge.includes(f)) { content = mergeThree(f, u, there); if (content === null) { failed.push(`${f} changed in both places in the same lines. Merge it by hand: git -C "${u.root}" show ${u.commit.slice(0, 10)}`+`:.harness/${f}`); continue; } }
      const secrets = privateIn(content.toString('utf8'), known);
      if (secrets.length) { failed.push(`${f} names ${secrets.join(', ')}, so it can't go to the Agnostic Harness. Move that part to project.json, a project skill or a project rule`); continue; }
      files.set(f, content);
    }
    const laws = lawsToSend(there); if (laws && !files.has('prove/gold.json')) files.set('prove/gold.json', laws);
    if (dry) return [`Would send: ${[...files.keys()].join(', ') || 'nothing'}`, `Would fetch: ${p.pull.join(', ') || 'nothing'}`, p.goneThere.length ? `Would take out: ${p.goneThere.join(', ')}` : '', ...failed].filter(Boolean).join('\n');

    if (files.size) {
      const next = path.join(work, 'next', '.harness');
      copyHarness(there, next);
      for (const [f, content] of files) write(path.join(next, f), content);
      const why = Object.fromEntries([].concat(changed || []).filter((x) => x !== true).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
      const r = gateOf(there, { candidate: next, worth: worth === true ? '' : worth, changed: why });
      if (!r.ok) { failed.push(`The Agnostic Harness refuses ${[...files.keys()].join(', ')}:\n- ${r.problems.join('\n- ')}`); files.clear(); }
    }
    let commit = u.commit;
    if (files.size) {
      const what = [...files.keys()];
      // The Agnostic Harness's history may be public, so it doesn't say which project this came from.
      commit = commitFiles(u.root, u.commit, new Map([...files].map(([f, c]) => [`.harness/${f}`, c])), `Adopt an improvement from a project: ${what.join(', ')}`);
      const landed = accept(u.root, commit); publish(u.root, commit);
      for (const f of p.merge) if (files.has(f)) write(path.join(HOME, f), files.get(f));
      said.push(`Adopted by the Agnostic Harness: ${what.join(', ')}${landed ? '' : '. Its folder has unfinished work, so its session merges this next (git merge refs/harness/accepted)'}`);
    }
    for (const f of p.pull) write(path.join(HOME, f), fs.readFileSync(path.join(there, f)));
    // What was taken out there and never changed here goes here too. It stays in the history there.
    for (const f of p.goneThere) takeOut(HOME, f);
    // The process that stays takes the new version with its next call.
    const news = p.pull.length || p.merge.length || p.goneThere.length;
    if (news) renewed(HOME);
    // Values that nobody judged here follow the Agnostic Harness.
    const values = inherit(readLines(path.join(u.root, '.harness', 'ledger', 'values.jsonl')));
    if (values.length) said.push(`Followed the Agnostic Harness in ${values.join(', ')}`);
    if (news || values.length) said.push(generate());
    if (p.pull.length) said.push(`Fetched from the Agnostic Harness: ${p.pull.join(', ')}`);
    const far = path.join(u.root, '.harness', 'lessons'), sent = carry(LESSONS, far), fetched = carry(far, LESSONS);
    if (sent.length) said.push(`Sent ${plural(sent.length, 'lesson')}: ${sent.join(', ')}`);
    if (fetched.length) said.push(`Fetched ${plural(fetched.length, 'lesson')}: ${fetched.join(', ')}`);
    if (p.goneHere.length) said.push(`Deleted here but still in the Agnostic Harness: ${p.goneHere.join(', ')}`);
    if (p.goneThere.length) said.push(`Taken out, as in the Agnostic Harness: ${p.goneThere.join(', ')}`);

    // Only files that now agree get a new base, so whatever was refused is tried again next time.
    const mine = hashAll(HOME, sharedFiles()), agreed = {}, open = [...p.goneHere];
    for (const [f, h] of Object.entries(mine)) if ((files.has(f) ? digest(f, files.get(f)) : hash(there, f)) === h) agreed[f] = h; else open.push(f);
    writeJson(BASE, common(readJson(BASE, { files: {} }), commit, agreed, open));
    register(u.root);
  } finally { fs.rmSync(work, { recursive: true, force: true }); release(); }
  const text = [...said, ...failed].join('\n') || 'Both harnesses are level.';
  writeJson(LOG, { at: now(), ok: !failed.length, text, state: picture(u.root) });
  return text;
}
// Both sides in one word: files, lessons, laws and values. As long as it stays the same, another exchange would end the same way.
function picture(root) {
  const far = path.join(root, '.harness'), folder = (d) => { try { return fs.readdirSync(d).sort().map((f) => [f, signature(path.join(d, f))]); } catch { return []; } };
  return sha(JSON.stringify([accepted(root), hashAll(HOME, sharedFiles()), folder(LESSONS), folder(path.join(far, 'lessons')), signature(path.join(LEDGER, 'gold.jsonl')), signature(path.join(far, 'ledger', 'values.jsonl')), signature(path.join(HOME, 'project.json'))]));
}
// Whether there is anything new to exchange, without doing it.
export function outOfStep() { const u = upstream(); return !!u.root && lastSync()?.state !== picture(u.root); }
// The Agnostic Harness knows its projects, so that whoever works there can see where it is in use.
function register(root) {
  const file = path.join(root, '.harness', 'state', 'projects.json'), all = readJson(file, []);
  const me = { harness: config().harness, name: config().name, path: path.dirname(HOME), synced: now() };
  const i = all.findIndex((x) => samePath(x.path, me.path));
  if (i >= 0) all[i] = me; else all.push(me);
  writeJson(file, all);
}
export const lastSync = () => readJson(LOG, null);
export function share(file) {
  const f = path.relative(HOME, path.resolve(HOME, '..', file)).replaceAll('\\', '/');
  const text = read(path.join(HOME, f));
  if (f.startsWith('..') || text === null) return `${file} is not a file under .harness.`;
  const p = privateIn(text);
  if (p.length) return `${f} names ${p.join(', ')}. Make it general first.`;
  const s = readJson(SHARED, { files: [], not: [] });
  if (!s.files.some((g) => globRe(g).test(f))) { s.files.push(f); s.files.sort(); writeJson(SHARED, s); }
  renewed(HOME);
  return `${f} is shared from now on. ${sync()}`;
}
