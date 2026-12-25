// What the harness writes down itself: the score, the places, the values, the bank, and beside them the app's own records, which
// show who really said what. All of that counts as proven only because nobody else writes there. Seen here are the usual ways
// to do it by hand; whoever hides it in a program of their own is not stopped by this, only by the look at the records.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isInside, LEDGER, ROOT, samePath, slash, STATE } from '../core/util.mjs';
import { calls, pieces } from './shell.mjs';

export const BRIEFS = path.join(STATE, 'briefs');
export const DELETES = /^(?:rm|remove-item|ri|del|erase|rd|rmdir)$/, PROGRAM = /^(?:python[\d.]*|py|node|deno|bun|ruby|perl|php)$/;
export const KEPT = 'The harness writes this itself, and it counts only because nobody else does. Reading is free. Values: h values set. Names: h summon, h bank. What the human said: h review, h asks. A brief goes into .harness/state/briefs/. If something in here is damaged: h doctor';
const RECORDS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'), ERRORS = path.join(STATE, 'errors.log');
// Briefs are written by hand, and the list of errors may be cleared once they are mended.
// Where a path really leads, also when its end does not exist yet.
export const real = (p) => { try { return fs.realpathSync.native(p); } catch { const up = path.dirname(p); return up === p ? p : path.join(real(up), path.basename(p)); } };
const within = (file, [state, briefs, errors, ledger, records]) => (isInside(file, state) && !isInside(file, briefs) && !samePath(file, errors)) || isInside(file, ledger) || (isInside(file, records) && /\.(?:jsonl|meta\.json)$/i.test(file));
// A folder has more than one name: a link to it, or on Windows the short spelling beside the long one. So a file is looked at
// as it is written and as where it really leads.
export const kept = (file) => { const own = [STATE, BRIEFS, ERRORS, LEDGER, RECORDS]; return within(file, own) || within(real(file), own.map(real)); };

// The names everybody knows for a folder, as they stand at the start of a word. $() is a program's answer: only the line that
// writes there takes it for the present folder, a cd to there leads nobody knows where.
const KNOWN = [[/^(?:\$\{?(?:CLAUDE_PROJECT_DIR|env:CLAUDE_PROJECT_DIR)\}?|%CLAUDE_PROJECT_DIR%)(?=\/|$)/i, ROOT], [/^(?:~|\$\{?HOME\}?|\$env:USERPROFILE|%USERPROFILE%)(?=\/|$)/i, os.homedir()], [/^(?:\$PWD|\$\{PWD\})(?=\/|$)/, '.']];
// A word as [the folder such a name stands for, what was typed behind it]. Only what was typed is read as a shell reads it:
// a real folder may carry any of these characters in its name, as Windows does with ~ when it writes a long name short.
function parts(p) {
  const t = slash(p);
  for (const [name, at] of KNOWN) { const m = name.exec(t); if (m) return [slash(at), t.slice(m[0].length)]; }
  return ['', t];
}
// Where a command stands after a cd to there, or nothing when only the shell can say. A ~ means that only at the start.
export function folder(to, cwd) {
  if (!to) return null;
  const [head, typed] = parts(to);
  return /[$%*?{]/.test(typed) || (!head && typed.startsWith('~')) ? null : placed(to, cwd);
}
// The file a word means, with the folders put in that everybody knows by a name.
function placed(p, cwd) {
  const [head, typed] = parts(p), here = head ? typed : typed.replace(/^\$\(\)(?=\/|$)/, '.');
  const rest = !head && process.platform === 'win32' ? here.replace(/^\/([a-z])(?=\/|$)/i, '$1:') : here;
  if ((!head && /^[$%]/.test(rest)) || (cwd === null && !path.isAbsolute(head + rest))) return null;
  // What stands before a pattern or a variable says enough about the folder.
  return path.resolve(cwd ?? ROOT, head + rest.replace(/[$%*?{].*$/s, ''));
}
const VALUED = /^-(?:filepath|literalpath|path|destination|outfile|t|target-directory)$/i;
const ALL = /^(?:tee|tee-object|out-file|set-content|add-content|clear-content|new-item|sc|ac|ni|clc|truncate|touch|shred|unlink|mv|move|move-item|mi|ren|rename|rename-item|rni|rimraf)$/, LAST = /^(?:cp|copy|copy-item|cpi|install|ln|rsync|scp|xcopy)$/;
// The files a command writes, empties or takes away.
function touched({ name, args }) {
  const out = [], plain = []; let aimed = null;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i], next = args[i + 1];
    if (/^>/.test(a)) { if (next && !(a.endsWith('&') && /^[\d-]$/.test(next))) out.push(next); i += 1; } else if (a.startsWith('<')) i += 1;
    else if (VALUED.test(a) && next) { plain.push(next); if (/^-(?:destination|t|target-directory)$/i.test(a)) aimed = next; i += 1; } else if (name === 'dd' && /^of=/.test(a)) out.push(a.slice(3));
    else if (!a.startsWith('-')) plain.push(a);
  }
  if (ALL.test(name) || DELETES.test(name) || (/^(?:sed|perl|ruby)$/.test(name) && args.some((a) => /^(?:-[a-zA-Z]*i|--in-place)/.test(a)))) out.push(...plain);
  else if (LAST.test(name)) out.push(aimed ?? plain.at(-1) ?? '');
  else if (name === 'robocopy') out.push(plain[1] ?? '');
  else if (name === 'git' && /^(?:checkout|restore|rm|mv)$/.test(plain[0])) out.push(...plain.slice(1));
  return out.filter(Boolean);
}
// The same from inside a program that is written into the command.
const HERE = /(?:^|\/)\.harness\/+(?:ledger|state(?!\/+(?:briefs\/|errors\.log)))(?:\/|$)/i, flat = (t) => slash(t).replace(/["'`\s,()+]+/g, '/').replace(/\/{2,}/g, '/');
const WRITE = /\b(?:write|append|truncate|unlink|rename|copy|rm|remove|move|replace|link|symlink|createWrite)\w*\s*\(|\bopen\s*\((?=[^)]*,\s*(?:mode\s*=\s*)?["'][^"']*[wax+])/gi, AFTER = /\.(?:write_text|write_bytes|unlink|open\(\s*["'][wa])/;
const PARTS = /\.harness[\\/]+(?:state[\\/]+live[\\/]+\w+[\\/]+)?(?:human|lead|run|core[\\/]+values)\b/, ACTS = /\b(?:decide\w*|inherit|judged|review|record|hear|settle|handle|main|lines|run|leave|give|back|noteAgent|stopped|born|summon|bank|remove|merge|adopt)\s*\(/;
function inside(text) {
  if (!/\.harness\b/.test(text)) return false;
  if (PARTS.test(text) && ACTS.test(text)) return true;
  const steps = text.split(/[;\n]/), names = steps.map((s) => (HERE.test(flat(s)) ? /([A-Za-z_]\w*)\s*=(?!=)/.exec(s)?.[1] : '')).filter(Boolean), means = (s) => HERE.test(flat(s)) || names.some((n) => new RegExp(`\\b${n}\\b`).test(s));
  return steps.some((s) => (AFTER.test(s) && means(s)) || [...s.matchAll(WRITE)].some((m) => means(s.slice(m.index + m[0].length).split(/\bread\w*\s*\(/i)[0])));
}
// Whether this command, one of the list, does by hand what only the harness does.
export function byHand(list, i, cwd) {
  const { name, args, texts } = list[i];
  if (touched(list[i]).some((f) => { const p = placed(f, cwd); return p && kept(p); })) return true;
  return PROGRAM.test(name) && !/h\.mjs$/.test(args[0] || '') && [...args, ...texts, ...(list[i - 1]?.name === '' ? list[i - 1].texts : [])].some(inside);
}
// The doors that only the app uses, those that only the human uses, and the words by which the app says who asks.
const WHOSE = /^(?:HARNESS_CALLER|CLAUDECODE|CLAUDE_CODE_SESSION_ID)(?:=|$)|^\$?\{?env:[\\/]*(?:HARNESS_CALLER|CLAUDECODE|CLAUDE_CODE_SESSION_ID)\b/i;
export function door(cmd, commands = calls(cmd)) {
  const list = commands.map((c) => ({ ...c, at: c.name === 'h.mjs' ? 0 : c.args.findIndex((a) => /(?:^|[\\/])h\.mjs$/i.test(a)) + 1 })).filter((c) => c.at || c.name === 'h.mjs');
  if (!list.length) return '';
  if (list.some((c) => /^(?:hook|serve)$/.test(c.args[c.at] || ''))) return 'This is how the app tells the harness what happened. Whoever sends such a word by hand puts it into somebody else\'s mouth: the human\'s, another mind\'s, the judge\'s. Ask with the commands: h help';
  if (list.some((c) => c.args[c.at] === 'switch' || (c.args[c.at] === 'improve' && c.args.some((a) => /^--outside(?:=|$)/.test(a))))) return 'That one belongs to the human and nobody runs it for them. Tell them what it would do and why';
  // Set in front of the command, set or taken away before it, or everything emptied.
  if (pieces(cmd).some(({ words: w }) => w.some((x, i) => WHOSE.test(x) && (x.includes('=') || /^\$?\{?env:/i.test(x) || /^(?:-u|--unset|unset|export|-n)$/.test(w[i - 1] || ''))) || (w[0] === 'env' && /^(?:-|-i|--ignore-environment)$/.test(w[1] || '')))) return 'Who asks is not for a command to say: the harness knows whose step it is. Leave that out and write the command alone';
  return '';
}
