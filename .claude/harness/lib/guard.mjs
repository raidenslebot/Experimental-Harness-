// Rules for commands and files that no agent should have to remember.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { globRe, isInside, now, rel, STATE, write } from './util.mjs';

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
  return /^node(?:\.exe)?\s+["']?(?:[^"'\s]*[\\/])?\.claude[\\/]h\.mjs["']?(?:\s|$)/.test(cmd) || /^node(?:\.exe)?\s+"[^"]*[\\/]\.claude[\\/]h\.mjs"(?:\s|$)/.test(cmd);
}

export const BRIEFS = path.join(STATE, 'briefs');
const SNAP = path.join(STATE, 'snap.txt'), EDITED = path.join(STATE, 'edited.txt');
const stamp = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
export const touch = (which) => write(which === 'snap' ? SNAP : EDITED, now());
// Whether a snapshot holds everything that was edited so far.
export const snapped = () => stamp(SNAP) > 0 && stamp(SNAP) >= stamp(EDITED);
// Commands that throw work away. They run once a snapshot of the current state exists.
const DISCARD = [
  /\bgit\s+(?:-C\s+\S+\s+)?reset\s+(?:\S+\s+)*--hard\b/, /\bgit\s+(?:-C\s+\S+\s+)?clean\s+-\w*f/, /\bgit\s+(?:-C\s+\S+\s+)?(?:checkout|restore)\s+(?:--\s+)?(?:\.|:\/|\*)(?:\s|$)/,
  /\bgit\s+(?:-C\s+\S+\s+)?stash\s+(?:drop|clear)\b/, /\bgit\s+(?:-C\s+\S+\s+)?branch\s+-D\b/,
];
const NEVER = [
  [/\brm\s+(?:-\w+\s+)*-\w*[rR]\w*\s+(?:-\w+\s+)*["']?(?:\/|~|\$HOME|[A-Za-z]:[\\/]?|\.\.?)["']?\/?\*?(?:\s|$)/, 'This deletes a whole drive, home or project folder. Name the exact files.'],
  [/\bRemove-Item\b(?=.*-Recurse)[^|;]*\s["']?(?:[A-Za-z]:[\\/]?|~|\$HOME|\$env:USERPROFILE|\.\.?)["']?(?:\s|$)/i, 'This deletes a whole drive, home or project folder. Name the exact files.'],
  [/\bgit\s+(?:\S+\s+)*push\s+(?:\S+\s+)*(?:--force(?!-with-lease)|-f)\b/, 'A forced push can erase history that exists nowhere else. Push normally, or use --force-with-lease on your own branch.'],
  [/\bgit\s+(?:\S+\s+)*commit\s+(?:\S+\s+)*(?:--no-verify|-n)\b/, 'Do not skip the checks. Fix what they report.'],
];

export function checkCommand(cmd, role = '') {
  const g = config().guard;
  const { out } = bare(cmd);
  if (g.harnessOnly.includes(role) && !isHarnessCommand(cmd)) return { deny: `A ${role} runs only harness commands (node .claude/h.mjs ...), one at a time. Give this command to a worker.` };
  for (const r of g.commands) {
    if (!new RegExp(r.match, 'i').test(cmd) || (r.unless && new RegExp(r.unless, 'i').test(cmd))) continue;
    if (r.roles && !r.roles.includes(role || 'main')) continue;
    if (r.deny) return { deny: r.deny };
    if (r.ask) return { ask: r.ask };
    if (r.note) return { note: r.note };
  }
  const text = cmd.replace(/(["'])(?:\\.|(?!\1).)*\1/g, (s) => (/\s/.test(s) ? '""' : s));
  for (const [re, why] of NEVER) if (re.test(text)) return { deny: why };
  if (DISCARD.some((re) => re.test(out)) && !snapped()) return { deny: 'This throws work away. First measure how close it came and keep a copy: node .claude/h.mjs snap "<what this state is>". Then run the command again. If the state is an attempt at a problem, log it with "h try log" and take back only what made it worse.' };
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
