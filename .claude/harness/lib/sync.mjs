// Keeps this project's harness and the Agnostic Harness improving each other. Anything shared that got better here goes
// there at once, through the same gate as every other change. What was accepted there comes here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAgents, neutral } from './apply.mjs';
import { config } from './config.mjs';
import { copyHarness, gate } from './gate.mjs';
import { accept, accepted, commitFiles, exportHarness } from './git.mjs';
import { closest, parse, privateIn } from './lessons.mjs';
import { CLAUDE_DIR, globRe, HARNESS, LESSONS, lock, now, plural, read, readJson, samePath, sha, STATE, write, writeJson } from './util.mjs';

const BASE = path.join(HARNESS, 'base.json');
const SHARED = path.join(HARNESS, 'shared.json');
const LOG = path.join(STATE, 'sync.json');

// The files that are the same in every project, by the patterns in shared.json.
export function sharedFiles(dir = CLAUDE_DIR, rules = readJson(path.join(dir, 'harness', 'shared.json'), null) || readJson(SHARED, { files: [], not: [] })) {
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
const digest = (f, content) => sha(neutral(f, content.toString('latin1').replaceAll('\r\n', '\n')));
const hash = (dir, f) => { try { return digest(f, fs.readFileSync(path.join(dir, f))); } catch { return null; } };
export const hashAll = (dir, files) => Object.fromEntries(files.map((f) => [f, hash(dir, f)]));

// Where this project's Agnostic Harness is, or why there is none to talk to.
export function upstream() {
  const p = config().agnostic;
  if (!p || samePath(path.resolve(p), path.dirname(CLAUDE_DIR))) return { none: 'this is the Agnostic Harness itself' };
  const root = path.resolve(p);
  if (!fs.existsSync(path.join(root, '.claude', 'h.mjs'))) return { none: `the Agnostic Harness is not on this computer (${p}); improvements wait here until a session runs where it is` };
  const commit = accepted(root);
  return commit ? { root, commit } : { none: `the Agnostic Harness in ${p} has no git history, so nothing can be accepted there` };
}

// What differs, file by file, compared with the last common state.
export function plan(there) {
  const base = readJson(BASE, { files: {} }).files, mine = hashAll(CLAUDE_DIR, sharedFiles()), theirs = hashAll(there, sharedFiles(there));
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
function lessonsToSend(there) {
  const dir = path.join(there, 'harness', 'lessons');
  let names;
  try { names = fs.readdirSync(LESSONS).filter((f) => f.endsWith('.md')); } catch { return []; }
  return names.filter((f) => {
    const l = parse(read(path.join(LESSONS, f)), f);
    if (l?.scope !== 'agnostic' || l.status === 'retired') return false;
    const o = parse(read(path.join(dir, f)), f);
    return o ? l.helped + l.wrong > o.helped + o.wrong || (l.date || '') > (o.date || '') : !closest(`${l.title} ${l.when} ${l.body}`, dir);
  });
}
function fetchLessons(there) {
  const dir = path.join(there, 'harness', 'lessons'), out = [];
  let names;
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return out; }
  for (const f of names) {
    if (fs.existsSync(path.join(LESSONS, f))) continue;
    const text = read(path.join(dir, f)), l = parse(text, f);
    if (!l || l.status === 'retired' || closest(`${l.title} ${l.when} ${l.body}`, LESSONS)) continue;
    write(path.join(LESSONS, f), text); out.push(l.id);
  }
  return out;
}

// Both sides changed the same file: put the changes together line by line, or say that a person or agent must.
function mergeThree(f, u, there) {
  const from = readJson(BASE, {}).commit;
  if (!from) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-merge-'));
  try {
    const [a, o, b] = ['mine', 'base', 'theirs'].map((n) => path.join(tmp, n));
    const lf = (x) => neutral(f, x.toString('utf8').replaceAll('\r\n', '\n'));
    fs.writeFileSync(a, lf(fs.readFileSync(path.join(CLAUDE_DIR, f)))); fs.writeFileSync(b, lf(fs.readFileSync(path.join(there, f))));
    fs.writeFileSync(o, lf(execFileSync('git', ['show', `${from}:.claude/${f}`], { cwd: u.root, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: Infinity })));
    return execFileSync('git', ['merge-file', '-p', a, o, b], { cwd: tmp, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: Infinity });
  } catch { return null; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

export function sync({ dry = false, worth, changed } = {}) {
  const u = upstream();
  if (!u.root) return `Nothing to sync: ${u.none}.`;
  const release = lock('sync', { dir: path.join(u.root, '.claude', 'harness', 'state') });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-sync-')), said = [], failed = [];
  try {
    const there = exportHarness(u.root, u.commit, path.join(work, 'accepted'));
    const p = plan(there), lessons = lessonsToSend(there), files = new Map();
    for (const f of [...p.promote, ...p.merge]) {
      let content = Buffer.from(neutral(f, fs.readFileSync(path.join(CLAUDE_DIR, f), 'latin1')), 'latin1');
      if (p.merge.includes(f)) { content = mergeThree(f, u, there); if (content === null) { failed.push(`${f} changed in both places in the same lines. Merge it by hand: git -C "${u.root}" show ${u.commit.slice(0, 10)}:.claude/${f}`); continue; } }
      const secrets = privateIn(content.toString('utf8'));
      if (secrets.length) { failed.push(`${f} names ${secrets.join(', ')}, so it can't go to the Agnostic Harness. Move that part to project.json, a project skill or a project rule`); continue; }
      files.set(f, content);
    }
    if (dry) return [`Would send: ${[...files.keys(), ...lessons.map((l) => `lesson ${l}`)].join(', ') || 'nothing'}`, `Would fetch: ${p.pull.join(', ') || 'nothing'}`, ...failed].join('\n');

    if (files.size) {
      const next = path.join(work, 'next', '.claude');
      copyHarness(there, next);
      for (const [f, content] of files) write(path.join(next, f), content);
      const why = Object.fromEntries([].concat(changed || []).filter((x) => x !== true).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
      const r = gate({ candidate: next, base: there, worth: worth === true ? '' : worth, changed: why });
      if (!r.ok) { failed.push(`The Agnostic Harness refuses ${[...files.keys()].join(', ')}:\n- ${r.problems.join('\n- ')}`); files.clear(); }
    }
    let commit = u.commit;
    if (files.size || lessons.length) {
      const what = [...files.keys(), ...lessons.map((l) => `lesson ${l.replace(/\.md$/, '')}`)];
      const all = new Map([...files].map(([f, c]) => [`.claude/${f}`, c]));
      for (const l of lessons) all.set(`.claude/harness/lessons/${l}`, fs.readFileSync(path.join(LESSONS, l)));
      commit = commitFiles(u.root, u.commit, all, `Adopt from ${config().harness}: ${what.join(', ')}`);
      const landed = accept(u.root, commit);
      for (const f of p.merge) if (files.has(f)) write(path.join(CLAUDE_DIR, f), files.get(f));
      said.push(`Adopted by the Agnostic Harness: ${what.join(', ')}${landed ? '' : '. Its folder has unfinished work, so its session merges this next (git merge refs/harness/accepted)'}`);
    }
    for (const f of p.pull) write(path.join(CLAUDE_DIR, f), fs.readFileSync(path.join(there, f)));
    applyAgents();
    if (p.pull.length) said.push(`Fetched from the Agnostic Harness: ${p.pull.join(', ')}`);
    const fetched = fetchLessons(there);
    if (fetched.length) said.push(`Fetched ${plural(fetched.length, 'lesson')}: ${fetched.join(', ')}`);
    if (p.goneHere.length) said.push(`Deleted here but still in the Agnostic Harness: ${p.goneHere.join(', ')}`);
    if (p.goneThere.length) said.push(`Deleted in the Agnostic Harness but still here: ${p.goneThere.join(', ')}`);

    // Only files that now agree get a new base, so whatever was refused is tried again next time.
    const mine = hashAll(CLAUDE_DIR, sharedFiles()), old = readJson(BASE, { files: {} }).files, next = {};
    for (const [f, h] of Object.entries(mine)) { const t = files.has(f) ? digest(f, files.get(f)) : hash(there, f); if (t === h) next[f] = h; else if (old[f]) next[f] = old[f]; }
    for (const f of p.goneHere) next[f] = old[f];
    writeJson(BASE, { commit, files: next });
    register(u.root);
  } finally { fs.rmSync(work, { recursive: true, force: true }); release(); }
  const text = [...said, ...failed].join('\n') || 'Both harnesses are level.';
  writeJson(LOG, { at: now(), ok: !failed.length, text });
  return text;
}
// Whether there is anything to exchange, without doing it.
export function outOfStep() {
  const u = upstream();
  if (!u.root) return false;
  const base = readJson(BASE, { files: {}, commit: '' });
  if (base.commit !== u.commit) return true;
  const mine = hashAll(CLAUDE_DIR, sharedFiles());
  return Object.entries(mine).some(([f, h]) => base.files[f] !== h);
}
// The Agnostic Harness knows its projects, so that whoever works there can see where it is in use.
function register(root) {
  const file = path.join(root, '.claude', 'harness', 'state', 'projects.json'), all = readJson(file, []);
  const me = { harness: config().harness, name: config().name, path: path.dirname(CLAUDE_DIR), synced: now() };
  const i = all.findIndex((x) => samePath(x.path, me.path));
  if (i >= 0) all[i] = me; else all.push(me);
  writeJson(file, all);
}
export const lastSync = () => readJson(LOG, null);
export function share(file) {
  const f = path.relative(CLAUDE_DIR, path.resolve(CLAUDE_DIR, '..', file)).replaceAll('\\', '/');
  const text = read(path.join(CLAUDE_DIR, f));
  if (f.startsWith('..') || text === null) return `${file} is not a file under .claude.`;
  const p = privateIn(text);
  if (p.length) return `${f} names ${p.join(', ')}. Make it general first.`;
  const s = readJson(SHARED, { files: [], not: [] });
  if (!s.files.some((g) => globRe(g).test(f))) { s.files.push(f); s.files.sort(); writeJson(SHARED, s); }
  return `${f} is shared from now on. ${sync()}`;
}
