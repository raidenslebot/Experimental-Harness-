// Rules for commands and files that nobody should have to remember.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { abs, globRe, HOME, isInside, LEDGER, LESSONS, now, rel, ROOT, samePath, slash, STATE, write } from '../core/util.mjs';
import { BRIEFS, byHand, DELETES as DEL, door, folder, KEPT, kept, PROGRAM, real } from './kept.mjs';
import { calls } from './shell.mjs';

export { BRIEFS };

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
  // PowerShell runs what stands in brackets, also behind a program's name.
  if (/[;&|<>`\n()]/.test(out) || /`|\$\(/.test(live)) return false;
  return /^node(?:\.exe)?\s+["']?(?:[^"'\s]*[\\/])?\.harness[\\/]h\.mjs["']?(?:\s|$)/.test(cmd) || /^node(?:\.exe)?\s+"[^"]*[\\/]\.harness[\\/]h\.mjs"(?:\s|$)/.test(cmd);
}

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
const OLD = /^(?:del|erase|rd|rmdir)$/;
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
    if (/^(?:filter-branch|filter-repo|prune)$/.test(what) || (what === 'reflog' && /^(?:expire|delete)$/.test(rest[0])) || (what === 'gc' && rest.some((x) => /^--prune=(?:now|all)$/.test(x)))) return 'This throws away history that exists nowhere else. git tidies up by itself; anything beyond that is for the human to do.';
    if (what === 'clean' && discards({ name, args }) && (has(rest, 'x', 'e') || has(rest, 'X', 'e')) && (all || !rest.some((x) => !x.startsWith('-')))) return 'This also deletes what git ignores, such as this person\'s own settings and what the harness remembers, and no snapshot holds that. Leave out -x, or name the folder.';
  }
  if (/^mkfs|^(?:format-volume|clear-disk|initialize-disk|diskpart)$/.test(name) || (name === 'format' && args.some((a) => /^[a-z]:/i.test(a))) || (name === 'dd' && args.some((a) => /^of=\/dev\/(?!null|zero|std)/.test(a)))) return WHOLE;
  if (name === 'clear-recyclebin' || (/^(?:vssadmin|wbadmin)$/.test(name) && /^delete$/i.test(args[0] || '')) || (name === 'cipher' && args.some((a) => /^\/{1,2}w/i.test(a))) || (name === 'reg' && /^delete$/i.test(args[0] || '') && !args.some((a) => /^\/{1,2}v$/i.test(a)))) return 'Nothing brings this back, and it reaches beyond the project. That is for the human to do.';
  if (!DEL.test(name) || !args.some((a) => /^-{1,2}\w*r\w*(?::\$?true)?$/i.test(a) || /^\/{1,2}s$/i.test(a))) return '';
  return args.filter((a) => !/^[-<>]/.test(a) && !(OLD.test(name) && /^\/{1,2}[a-z]$/i.test(a))).map((a) => wipes(a, cwd)).find(Boolean) || '';
}
// Whether a delete goes into folders: -r in a cluster, PowerShell's -Recurse and every way to shorten it, /s of cmd.
const deep = (name, args) => args.some((a) => /^(?:--r.*|-[dfiIrRvPWx]*[rR][dfiIrRvPWx]*|-r(?:ec?|ecur?|ecurse?)?(?::(?!\$?false).*)?)$/i.test(a) || (OLD.test(name) && /^(?:\/{1,2}[a-z])*\/{1,2}s(?:\/{1,2}[a-z])*$/i.test(a)));
// The things a delete names, without its switches, the value of -ErrorAction and where its output goes.
function named(name, args) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (/^[<>]/.test(a) || /^-e(?:a|rrora\w*)$/i.test(a)) { i += 1; continue; }
    if (a.startsWith('-') || (/^\d$/.test(a) && /^[<>]/.test(args[i + 1] || '')) || (OLD.test(name) && /^(?:\/{1,2}[a-z](?::[-\w]+)?)+$/i.test(a))) continue;
    out.push(a);
  }
  return out;
}
// The system's folders for what nobody keeps. One that holds a home folder is set wrong and doesn't count.
const temps = () => [os.tmpdir(), ...(process.platform === 'win32' ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Temp')] : [])].map(real).filter((t) => !isInside(real(os.homedir()), t));
// Whether this is written out in full, without a variable, a pattern or a step upwards, and really lies in there.
const temporary = (target) => target.split(',').every((t) => {
  if (!path.isAbsolute(t) || /[*?$%`{}[\]]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(t)) return false;
  const p = real(abs(t)), top = real(ROOT);
  return temps().some((d) => isInside(p, d) && !samePath(p, d)) && !isInside(p, top) && !isInside(top, p);
});
const INSIDE = /\b(?:rmtree|remove_tree|Directory\.Delete)\s*\(|\bFileUtils\.(?:rm_rf?|rmtree|remove_dir|remove_entry\w*)\b|\brm(?:dir)?(?:Sync)?\s*\([^;]*?\brecursive\b|\brimraf\b/;
const LISTS = /\b(?:listdir|scandir|walk|i?r?glob|iterdir|readdir(?:Sync)?)\b/, ONE = /\b(?:os\.(?:remove|unlink|rmdir)|(?:unlink|rm|rmdir)(?:Sync)?)\s*\(/;
// A string that a call only writes or shows is text, not code: a delete word in it does not run. Code that runs is still read.
const SHOWN = /(\b(?:replace|print|write|writeFileSync|echo|printf|append|startswith|endswith|log|info|warn|error|Write-Host|Write-Output)\s*\(\s*(['"]))((?:(?!\2)[^\\]|\\.)*)/g;
const code = (t) => t.replace(SHOWN, (m, pre, q, body) => pre + ' '.repeat(body.length));
const FOUND = 'deletes whatever another command finds', FOLDERS = 'deletes whole folders';
// Every usual way to delete many things at once: what the command at this place does, or nothing when it names single files.
function wide(list, i) {
  const { args, texts } = list[i], any = (re) => args.some((a) => re.test(a)), starts = (words) => calls(words.join(' ')).some((c) => DEL.test(c.name));
  // PowerShell lets a block begin right behind a word: %{Remove-Item $_}
  let name = list[i].name.replace(/^.*\{/, ''), rest = args;
  if (/^(?:npx|pnpx|bunx)$/.test(name) || (/^(?:npm|pnpm|yarn|bun)$/.test(name) && /^(?:exec|x|dlx|rimraf)$/.test(args[0]))) { const at = args.findIndex((a) => /^rimraf(?:@|$)/.test(a)); if (at >= 0) { name = 'rimraf'; rest = args.slice(at + 1); } }
  if (DEL.test(name) || name === 'rimraf') {
    if (any(/^(?:--help|--version|[-/]\?|-whatif|-wi)$/i)) return '';
    const things = named(name, rest);
    if (!things.length || things.some((t) => /^\$(?:\(\)$|_|PSItem)/i.test(t))) return FOUND;
    if (name === 'rimraf' || deep(name, rest)) return things.every(temporary) ? '' : FOLDERS;
    if (things.some((t) => /[*?]/.test(t))) return 'deletes whatever fits a pattern';
    // A single variable names a single file, unless a loop fills it again and again.
    const turns = list.slice(0, i).flatMap((c) => (c.name === 'for' ? c.args.slice(0, Math.max(1, c.args.indexOf('in'))) : c.name === 'read' ? c.args : c.args[0] === 'in' ? [c.name] : [])).map((v) => /^[$%]*(\w+)$/.exec(v)?.[1]).filter(Boolean);
    return things.some((t) => turns.some((v) => new RegExp(`[$%]\\{?${v}\\b`, 'i').test(t))) ? 'deletes whatever a loop comes across' : '';
  }
  if (/^(?:xargs|parallel)$/.test(name)) { let k = 0; while (args[k]?.startsWith('-')) k += /^-[InPLsdaEj]$/.test(args[k]) ? 2 : 1; if (starts(args.slice(k))) return FOUND; }
  if (/^(?:find|fd)$/.test(name)) {
    const run = args.findIndex((a) => /^(?:-(?:exec|ok)(?:dir)?|-x|--exec(?:-batch)?)$/i.test(a)), first = args.findIndex((a) => /^[-(!]/.test(a));
    if ((run >= 0 && starts(args.slice(run + 1))) || (args.includes('-delete') && !(first > 0 && args.slice(0, first).every(temporary)))) return 'deletes whatever it finds';
  }
  if ((name === 'robocopy' && any(/^\/{1,2}(?:mir|purge)$/i)) || (name === 'rsync' && any(/^--del(?:ete.*)?$/))) return 'also deletes whatever the source lacks';
  if (/\bio\.directory\]::delete$/.test(name)) return FOLDERS;
  // PowerShell: (Get-Item x).Delete($true) and ... | % { $_.Delete() }
  if (/^\$_?\.delete$/.test(name)) return FOUND;
  if (/^(?:\$[\w.]+)?\.delete$/.test(name) && /^(?:\$true|1)$/.test(list[i + 1]?.name || '')) return FOLDERS;
  if (name === 'forfiles' && starts([args[args.findIndex((a) => /^\/{1,2}c$/i.test(a)) + 1] || ''])) return FOUND;
  if (/^(?:clear-content|clc)$/.test(name) && (!named(name, args).length || any(/[*?]/))) return 'empties whatever it comes across';
  // A text in front of a program, as PowerShell writes it, is run by it too.
  return PROGRAM.test(name) && !/h\.mjs$/.test(args[0] || '') && [...args, ...texts, ...(list[i - 1]?.name === '' ? list[i - 1].texts : [])].some((t) => INSIDE.test(code(t)) || (LISTS.test(code(t)) && ONE.test(code(t)))) ? `${FOLDERS} from inside a program` : '';
}
const SHELLS = /^(?:(?:ba|z|da|k)?sh|pwsh|powershell|cmd)$/;

// What holds for the harness's own commands too.
export function checkDoor(cmd, list) { const why = door(cmd, list); return why ? { deny: why } : null; }
export function checkCommand(cmd, role = '', cwd = ROOT) {
  const g = config().guard, list = calls(cmd), shut = checkDoor(cmd, list);
  if (g.harnessOnly.includes(role) && !isHarnessCommand(cmd)) return { deny: `A ${role} runs nothing but h. Give this command to a worker.` };
  if (shut) return shut;
  let told = cmd;
  // A text that is only written somewhere may speak about anything. One that a program runs is part of the command.
  list.forEach((c, i) => { const by = c.name ? c : list[i + 1]; if (by && (!(SHELLS.test(by.name) || PROGRAM.test(by.name)) || /h\.mjs$/.test(by.args[0] || ''))) for (const t of c.texts) told = told.replace(t, () => ''); });
  for (const r of g.commands) {
    if (!new RegExp(r.match, 'i').test(told) || (r.unless && new RegExp(r.unless, 'i').test(told))) continue;
    if (r.roles && !r.roles.includes(role || 'main')) continue;
    if (r.deny) return { deny: r.deny };
    if (r.ask) return { ask: r.ask };
    if (r.note) return { note: r.note };
  }
  let at = cwd, forged = false, read = false;
  for (const [i, c] of list.entries()) {
    if (/^(?:cd|chdir|pushd|popd|set-location|sl)$/.test(c.name)) { const to = c.args.find((a) => !a.startsWith('-')); at = folder(to, at); read ||= /[$%~]/.test(to || ''); continue; }
    // Where a name or a ~ had to be read to know the folder, a delete is also judged as if nobody knew it.
    const why = never(c, at) || (read && never(c, null));
    if (why) return { deny: why };
    forged ||= byHand(list, i, at);
  }
  const many = list.map((_, i) => wide(list, i)).find(Boolean);
  if (many) return { deny: `This ${many}, and nothing brings that back. Move away exactly what has to go, which can be taken back: h away <exact names>.${temps().length ? ` Only folders below ${slash(temps()[0])} may be deleted, each by its full path, without variables or patterns.` : ''}` };
  if (forged) return { deny: KEPT };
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
  return p && kept(path.resolve(ROOT, p)) ? { deny: KEPT } : null;
}
