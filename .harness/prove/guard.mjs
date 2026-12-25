// Rules for commands and files that nobody should have to remember.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { globRe, HOME, isInside, LEDGER, LESSONS, now, rel, ROOT, samePath, slash, STATE, write } from '../core/util.mjs';
import { calls } from './shell.mjs';

// Splits a command into quoted and unquoted parts, so that text inside quotes is never taken for an operator.
function bare(cmd) {
  let out = '', live = '', q = '';
  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];
    if (q) { if (c === '\\' && q === '"') { i += 1; continue; } if (c === q) { q = ''; out += '"'; } else if (q === '"') live += c; continue; }
    if (c === '"' || c === "'") { q = c; out += '"'; continue; }
    out += c;
  }
  return { out, live };
}
// A harness command and nothing else. With stdin: true it may carry its text in a quoted heredoc or here-string.
export function isHarnessCommand(full, { stdin = false } = {}) {
  let cmd = full.trim();
  if (stdin) {
    cmd = cmd.replace(/\s*<<-?\s*(['"])(\w+)\1[^\S\n]*\n[\s\S]*?\n?[^\S\n]*\2\s*$/, '');
    cmd = cmd.replace(/^@'\r?\n[\s\S]*?\r?\n'@\s*\|\s*/, '');
  }
  const { out, live } = bare(cmd);
  if (/[;&|<>`\n]|\$\(/.test(out) || /`|\$\(/.test(live)) return false;
  return /^node(?:\.exe)?\s+["']?(?:[^"'\s]*[\\/])?\.harness[\\/]h\.mjs["']?(?:\s|$)/.test(cmd) || /^node(?:\.exe)?\s+"[^"]*[\\/]\.harness[\\/]h\.mjs"(?:\s|$)/.test(cmd);
}

export const BRIEFS = path.join(STATE, 'briefs');
const SNAP = path.join(STATE, 'snap.txt'), EDITED = path.join(STATE, 'edited.txt');
const stamp = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
export const touch = (which) => write(which === 'snap' ? SNAP : EDITED, now());
// Whether a snapshot holds everything that was edited so far.
export const snapped = () => stamp(SNAP) > 0 && stamp(SNAP) >= stamp(EDITED);
// Whether a short option is among the words, also inside a cluster such as -xdf. next: letters followed by a value of their
// own; rest: letters whose value is the rest of the cluster.
function has(args, letter, next = '', rest = '') {
  for (let i = 0; i < args.length && args[i] !== '--'; i += 1) {
    if (!/^-[A-Za-z]/.test(args[i])) continue;
    for (let k = 1; k < args[i].length; k += 1) { const c = args[i][k]; if (c === letter) return true; if (rest.includes(c)) break; if (next.includes(c)) { if (k === args[i].length - 1) i += 1; break; } }
  }
  return false;
}
// git without the options that stand before its command.
function git(args) {
  const a = args.slice(), set = [];
  while (a[0]?.startsWith('-')) { if (/^(?:-C|-c|--git-dir|--work-tree|--namespace)$/.test(a[0])) set.push(a[1] || ''); a.splice(0, /^(?:-C|-c|--git-dir|--work-tree|--namespace)$/.test(a[0]) ? 2 : 1); }
  return { what: a[0] || '', rest: a.slice(1), set, all: a.slice(1).some((x) => /^(?:\.|\.[\\/]\*?|:\/\*?|\*)$/.test(x)) };
}
// What throws work away. It runs once a snapshot of the current state exists.
function discards({ name, args }) {
  if (name !== 'git') return false;
  const { what, rest, all } = git(args), is = (...x) => x.some((y) => rest.includes(y));
  return { reset: () => is('--hard'), clean: () => (has(rest, 'f', 'e') || is('--force')) && !has(rest, 'n', 'e') && !is('--dry-run'), checkout: () => all || has(rest, 'f', 'bB') || is('--force'), switch: () => has(rest, 'f', 'cC') || is('--force', '--discard-changes'),
    restore: () => all && (!(is('--staged') || has(rest, 'S', 's')) || is('--worktree') || has(rest, 'W', 's')), stash: () => ['drop', 'clear'].includes(rest[0]), branch: () => has(rest, 'D') || ((is('--delete') || has(rest, 'd')) && (is('--force') || has(rest, 'f'))), worktree: () => rest[0] === 'remove' && (is('--force') || has(rest, 'f')) }[what]?.() || false;
}
const WHOLE = 'This deletes a whole drive, home or project folder. Name the exact files.';
// Why deleting this would take too much with it. cwd: where the command runs, or null when nobody can say.
function wipes(target, cwd) {
  const t = slash(target).replace(/\/+\**(?:\.\*)?$/, '') || '/';
  if (/^(?:\/|~|\$\{?HOME\}?|\$env:(?:USERPROFILE|HOME)|%USERPROFILE%|[A-Za-z]:|\/(?:mnt\/|cygdrive\/)?[a-z])$/i.test(t)) return WHOLE;
  if (/[$%]/.test(t)) return '';
  if (cwd === null) return /^(?:\.\.?(?:\/\.\.)*|\*)$/.test(t) ? WHOLE : '';
  const full = path.resolve(cwd, t === '*' ? '.' : process.platform === 'win32' ? t.replace(/^\/([a-z])(?=\/)/i, '$1:') : t);
  if (isInside(ROOT, full)) return WHOLE;
  if (samePath(full, path.join(ROOT, '.git'))) return 'This deletes the whole history of the project.';
  return [HOME, LEDGER, LESSONS].some((d) => samePath(full, d)) ? 'This deletes what the harness remembers about this project.' : '';
}
// What nobody here does, with the way that is right.
function never({ name, args }, cwd) {
  if (name === 'git') {
    const { what, rest, set, all } = git(args);
    if (what === 'push' && (has(rest, 'f', 'o') || rest.some((x) => /^--force(?:=|$)|^--mirror$|^\+\S/.test(x)))) return 'A forced push can erase history that exists nowhere else. Push normally, or use --force-with-lease on your own branch.';
    if (rest.includes('--no-verify') || (what === 'commit' && has(rest, 'n', 'mFCct', 'Su')) || set.some((x) => /^core\.hookspath=/i.test(x))) return 'Do not skip the checks. Fix what they report.';
    if (what === 'clean' && discards({ name, args }) && (has(rest, 'x', 'e') || has(rest, 'X', 'e')) && (all || !rest.some((x) => !x.startsWith('-')))) return 'This also deletes what git ignores, such as this person\'s own settings and what the harness remembers, and no snapshot holds that. Leave out -x, or name the folder.';
  }
  if (/^mkfs|^(?:format-volume|clear-disk|initialize-disk|diskpart)$/.test(name) || (name === 'format' && args.some((a) => /^[a-z]:/i.test(a))) || (name === 'dd' && args.some((a) => /^of=\/dev\/(?!null|zero|std)/.test(a)))) return WHOLE;
  if (!/^(?:rm|remove-item|ri|del|erase|rd|rmdir)$/.test(name) || !args.some((a) => /^-{1,2}\w*r\w*$/i.test(a) || /^\/{1,2}s$/i.test(a))) return '';
  const old = /^(?:del|erase|rd|rmdir)$/.test(name);
  return args.filter((a) => !/^[-<>]/.test(a) && !(old && /^\/{1,2}[a-z]$/i.test(a))).map((a) => wipes(a, cwd)).find(Boolean) || '';
}
const RUNS = /^(?:(?:ba|z|da|k)?sh|pwsh|powershell|cmd|python[\d.]*|py|node|deno|bun|ruby|perl|php)$/;

export function checkCommand(cmd, role = '', cwd = ROOT) {
  const g = config().guard;
  if (g.harnessOnly.includes(role) && !isHarnessCommand(cmd)) return { deny: `A ${role} runs nothing but h. Give this command to a worker.` };
  const list = calls(cmd); let told = cmd;
  // A text that is only written somewhere may speak about anything. One that a program runs is part of the command.
  list.forEach((c, i) => { const by = c.name ? c : list[i + 1]; if (by && (!RUNS.test(by.name) || /h\.mjs$/.test(by.args[0] || ''))) for (const t of c.texts) told = told.replace(t, () => ''); });
  for (const r of g.commands) {
    if (!new RegExp(r.match, 'i').test(told) || (r.unless && new RegExp(r.unless, 'i').test(told))) continue;
    if (r.roles && !r.roles.includes(role || 'main')) continue;
    if (r.deny) return { deny: r.deny };
    if (r.ask) return { ask: r.ask };
    if (r.note) return { note: r.note };
  }
  let at = cwd;
  for (const c of list) {
    if (/^(?:cd|chdir|pushd|popd|set-location|sl)$/.test(c.name)) { const to = c.args.find((a) => !a.startsWith('-')); at = at === null || !to || /[$%~]/.test(to) ? null : path.resolve(at, to); continue; }
    const why = never(c, at);
    if (why) return { deny: why };
  }
  if (list.some(discards) && !snapped()) return { deny: 'This throws work away. First measure how close it came and keep a copy: h snap "<what this state is>". Then run the command again. If the state is an attempt at a problem, log it with "h try log" and take back only what made it worse.' };
  return null;
}
export function checkPath(p, role = '') {
  const r = rel(p);
  if (config().guard.harnessOnly.includes(role) && !isInside(path.resolve(p), BRIEFS)) return { deny: `A ${role} writes only briefs, in ${rel(BRIEFS)}/. Give this change to a worker.` };
  for (const rule of config().guard.paths) {
    if (!globRe(rule.match).test(r) || (rule.except && globRe(rule.except).test(r))) continue;
    if (rule.roles && !rule.roles.includes(role || 'main')) continue;
    if (rule.deny) return { deny: rule.deny };
    if (rule.ask) return { ask: rule.ask };
    if (rule.note) return { note: rule.note };
  }
  return null;
}
