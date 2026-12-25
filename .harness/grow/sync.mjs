// Keeps this project's harness and the Agnostic Harness improving each other. Anything shared that got better here goes
// there at once, through the same gate as every other change. What was accepted there comes here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { copyHarness, gate } from './gate.mjs';
import { generate } from './host.mjs';
import { publish, renewed } from './live.mjs';
import { accept, accepted, commitFiles, exportHarness } from '../core/git.mjs';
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
      const r = gate({ candidate: next, base: there, worth: worth === true ? '' : worth, changed: why });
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
