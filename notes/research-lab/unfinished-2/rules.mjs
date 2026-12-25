// What the human ordered once and for good, as far as a program can see whether it is kept. A rule that only stands in a
// text is read by everybody and forgotten by some; one that is checked speaks at the moment it is broken and costs nothing
// until then. Rules that take judgement stay text. A check holds only after its own examples came out right, and it is
// tried on this project's history first, because one that cries wolf is soon ignored.
import path from 'node:path';
import vm from 'node:vm';
import { appendLine, escapeRe, globRe, kept, LEDGER, now, plural, Problem, readLines, rel, ROOT, slash } from '../core/util.mjs';
import { tryGit } from '../core/git.mjs';
import { events } from '../core/transcript.mjs';
import { need, value } from '../core/values.mjs';
import { transcriptDirs, transcripts } from '../lead/meter.mjs';
import { calls as commandsIn } from './shell.mjs';

const FILE = path.join(LEDGER, 'rules.jsonl');
export const FORM = `kind: written | command | path | together | before | said
in: which files, as patterns with commas between them (written, path, together, before)
not: files it doesn't hold for
find: /pattern/i or plain words      (written: each new line, command: what is run, said: each line that is said; together: only when a new line in one of the files holds it)
unless: /pattern/ that makes it all right after all
with: files of which one has to change as well (together)
run: /command/ that has to have passed since the last change (before)
where: report, commit or title, the first line of a commit (said)
act: stop | note      (stop holds a command or an edit back, note only says it; left out: stop for command and path)
say: what to do instead, in one sentence
bad: an example that breaks the rule      (one line each; as many as it takes to show its borders)
good: an example that looks like it and is fine
Examples. written: the line, or "file: line". command: the command. path: the file. together: the files, with commas.
before: "change src/a.ts; npm test", in this order. said: the sentence.`;
const KINDS = { written: ['find'], command: ['find'], path: ['in'], together: ['in', 'with'], before: ['in', 'run'], said: ['find'] }, KEYS = ['kind', 'in', 'not', 'find', 'unless', 'with', 'run', 'where', 'act', 'say'];

export function understood(text) {
  const c = {}, bad = [], good = [], wrong = [];
  for (const l of String(text || '').split(/\r?\n/)) {
    const m = /^\s*(\w+)\s*:\s?(.*)$/.exec(l); if (!l.trim()) continue;
    if (!m || !(KEYS.includes(m[1]) || /^(?:bad|good)$/.test(m[1]))) { wrong.push(`Not understood: ${l.trim()}`); continue; }
    if (m[1] === 'bad') bad.push(m[2]); else if (m[1] === 'good') good.push(m[2]); else c[m[1]] = m[2].trim();
  }
  if (!KINDS[c.kind]) wrong.push(`kind is one of ${Object.keys(KINDS).join(', ')}.`); else for (const k of KINDS[c.kind]) if (!c[k]) wrong.push(`A check of the kind "${c.kind}" needs "${k}".`);
  if (!c.say) wrong.push('say: tell whoever breaks it what to do instead.');
  if (!bad.length || !good.length) wrong.push('It needs examples of both sorts: "bad" breaks the rule, "good" looks like it and is fine.');
  for (const k of ['find', 'unless', 'run']) if (c[k]) try { pattern(c[k]); } catch (e) { wrong.push(`${k}: ${e.message}`); }
  c.act ||= /^(?:command|path)$/.test(c.kind) ? 'stop' : 'note';
  return { check: c, bad, good, wrong };
}
const pattern = (t) => { const m = /^\/(.+)\/([a-z]*)$/s.exec(t); return m ? new RegExp(m[1], m[2].replace(/[gy]/g, '')) : new RegExp(escapeRe(t)); };
// A pattern that never comes to an end must not hold up everybody else, so each question has its time and no more.
const box = vm.createContext({}), ask = new vm.Script('xs.map((x) => re.test(x))');
function fits(source, xs) { if (!xs.length) return []; Object.assign(box, { re: pattern(source), xs }); return [...ask.runInContext(box, { timeout: Math.max(1, Math.round((value('serve.patience') || 1) * 500)) })]; }
const files = (globs, f) => globs.split(/,\s*(?![^{]*\})/).some((g) => globRe(g.trim().includes('/') ? g.trim() : `**/${g.trim()}`).test(f));
const meant = (c, f) => (!c.in || files(c.in, f)) && !(c.not && files(c.not, f));
const found = (c, xs) => { const a = fits(c.find, xs), b = c.unless ? fits(c.unless, xs) : []; return xs.filter((_, i) => a[i] && !b[i]); };

// Where an act breaks a check, as short lines; nothing when it doesn't.
// act: { file, lines } written, { command }, { path }, { changed: [files], lines: { file: [new lines] } }, { steps: [{ file } | { command, ok }] }, { said, where }.
export function breaks(c, act) {
  if (c.kind === 'written') return act.lines && meant(c, act.file || '') ? found(c, act.lines).map((l) => l.trim()) : [];
  if (c.kind === 'command') return act.command === undefined ? [] : found(c, commandsIn(act.command).map((x) => [x.name, ...x.args].join(' ')));
  if (c.kind === 'path') return act.path !== undefined && meant(c, act.path) ? [act.path] : [];
  if (c.kind === 'together') { const hit = (act.changed || []).filter((f) => meant(c, f) && !files(c.with, f) && (!c.find || !act.lines || found(c, act.lines[f] || []).length)); return hit.length && !act.changed.some((f) => files(c.with, f)) ? hit : []; }
  if (c.kind === 'before') { const last = (act.steps || []).findLastIndex((s) => s.file !== undefined && meant(c, s.file)); return last >= 0 && !act.steps.slice(last + 1).some((s) => s.command !== undefined && s.ok !== false && fits(c.run, [s.command])[0]) ? [act.steps[last].file] : []; }
  if (act.said === undefined || (c.where || 'report') !== act.where && !(c.where === 'title' && act.where === 'commit')) return [];
  let fence = false; return found(c, (c.where === 'title' ? act.said.trim().split('\n', 1) : act.said.split(/\r?\n/)).filter((l) => { if (/^\s*(?:```|~~~)/.test(l)) { fence = !fence; return false; } return !fence && l.trim(); })).map((l) => l.trim());
}
// An example as the act it stands for.
function shown(c, x) {
  if (c.kind === 'written') { const m = /^([\w./@-]+\.\w+|[\w./@-]+\/[\w.@-]+):\s(.*)$/s.exec(x), any = (c.in || '').split(',')[0].trim().replace(/\*\*\//g, '').replace(/\{([^,}]*)[^}]*\}/g, '$1').replace(/\*+/g, 'x'); return m && meant(c, m[1]) !== undefined ? { file: m[1], lines: m[2].split('\\n') } : { file: any || 'x', lines: x.split('\\n') }; }
  if (c.kind === 'command') return { command: x }; if (c.kind === 'path') return { path: slash(x) }; if (c.kind === 'together') return { changed: x.split(/,\s*/).map(slash) };
  if (c.kind === 'before') return { steps: x.split(/;\s*/).map((s) => { const m = /^change\s+(.+)$/.exec(s.trim()); return m ? { file: slash(m[1]) } : { command: s.trim(), ok: true }; }) };
  return { said: x, where: c.where || 'report' };
}
export const examples = (c, bad, good) => [...bad.filter((x) => !breaks(c, shown(c, x)).length).map((x) => `It lets this pass: ${x}`), ...good.filter((x) => breaks(c, shown(c, x)).length).map((x) => `It stops this, which is fine: ${x}`)];

// The new lines of a change, without those that only moved or were indented anew.
export const fresh = (lines) => { const gone = new Set(lines.filter((l) => l[0] === '-').map((l) => l.slice(1).trim())); return lines.filter((l) => l[0] === '+' && l.slice(1).trim() && !gone.has(l.slice(1).trim())).map((l) => l.slice(1)); };
// The new lines of a whole difference, by file; a file that went counts with none.
const added = (diff) => Object.fromEntries(diff.split(/^diff --git /m).slice(1).map((part) => [/^\+\+\+ b\/(.*)$/m.exec(part)?.[1] || /^--- a\/(.*)$/m.exec(part)?.[1] || / b\/(.*)$/m.exec(part)?.[1] || '', fresh(part.split('\n').filter((l) => /^[-+](?!--|\+\+)/.test(l)))]));
// What the check would have said about the latest commits and commands of this project. Nobody broke a rule there that did not
// exist yet; but where it speaks about ordinary work, it is too wide.
export function history(c, most, { root = ROOT, from = 'HEAD' } = {}) {
  const out = []; let looked = 0;
  if (['written', 'path', 'together'].includes(c.kind) || (c.kind === 'said' && /^(?:commit|title)$/.test(c.where))) {
    const deep = c.kind === 'written' || (c.kind === 'together' && !!c.find);
    // The sign between two commits is made up anew, because a commit may hold any text. One without a parent is where the
    // project, or this copy of its history, begins: everything in it looks new and nothing is.
    const cut = `<${Math.random().toString(36).slice(2)}>`, log = tryGit(root, ['log', from, '--no-merges', `-n${most}`, '--no-renames', '--no-color', '--no-ext-diff', ...(deep ? ['-p', '-U0'] : c.kind === 'said' ? [] : ['--name-only']), `--format=${cut}%h %p%n%B${cut}`]) || '', parts = log.split(cut).slice(1);
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const nl = parts[i].indexOf('\n'), [id, parent] = parts[i].slice(0, nl).split(' '), body = parts[i + 1]; if (!parent) continue;
      looked += 1; const say = (x, f = '') => { for (const l of x) out.push(`${id} ${f ? `${f}: ` : ''}${l.slice(0, 160)}`); };
      if (c.kind === 'said') { say(breaks(c, { said: parts[i].slice(nl + 1), where: 'commit' })); continue; }
      if (!deep) { const all = body.split('\n').map((l) => l.trim()).filter(Boolean); if (c.kind === 'path') for (const f of all) say(breaks(c, { path: f })); else say(breaks(c, { changed: all })); continue; }
      const lines = added(body); if (c.kind === 'together') say(breaks(c, { changed: Object.keys(lines), lines })); else for (const [f, l] of Object.entries(lines)) say(breaks(c, { file: f, lines: l }), f);
    }
  }
  if (c.kind === 'command') { const all = []; for (const d of transcriptDirs()) for (const f of transcripts(d)) for (const e of events(f)) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) if (b.type === 'tool_use' && /^(?:Bash|PowerShell)$/.test(b.name) && b.input?.command) all.push(b.input.command); for (const x of all.slice(-most)) { looked += 1; out.push(...breaks(c, { command: x }).map((l) => l.slice(0, 160))); } }
  return { looked, spoke: out };
}

export const all = () => kept('rules', FILE, () => { const m = new Map(); for (const r of readLines(FILE)) { const old = m.get(r.id); if (r.check) m.set(r.id, { ...r, wrongs: old?.wrongs || [] }); else if (old && r.wrong) old.wrongs.push(r.wrong); else if (old && r.off) old.off = r.off; } return m; });
const on = (kind) => [...all().values()].filter((r) => !r.off && (!kind || kind.includes(r.check.kind)));
const name = (id) => { const n = String(id || '').toLowerCase(); if (!/^[a-z0-9][a-z0-9-]*$/.test(n)) throw new Problem('Give the rule a short name in small letters, such as no-tabs.'); return n; };
export function set(id, text, { history: most } = {}) {
  const n = name(id), { check, bad, good, wrong } = understood(text);
  if (wrong.length) throw new Problem(`${wrong.map((w) => `- ${w}`).join('\n')}\nThe form:\n${FORM}`);
  const off = examples(check, bad, good); if (off.length) throw new Problem(`Not taken up, its own examples come out wrong:\n- ${off.join('\n- ')}`);
  const past = history(check, need('rules.history', most));
  appendLine(FILE, { at: now(), id: n, check, bad, good });
  const what = check.kind === 'command' ? 'command' : 'commit', head = past.looked ? `Tried on the last ${plural(past.looked, what)}, it would have spoken ${plural(past.spoke.length, 'time')}${past.spoke.length ? ', here for example:' : '.'}` : 'There is no history here to try it on, so watch what it says at first.';
  return [`"${n}" is checked from now on.`, head, ...past.spoke.slice(0, 5).map((l) => `  ${l}`), past.spoke.length ? 'Is any of that all right? Then it is too wide: write it again with "not" or "unless" and that case as "good".' : ''].filter(Boolean).join('\n');
}
export function note(id, what, why) { const r = all().get(name(id)); if (!r) throw new Problem(`There is no check "${id}". h rule lists them.`); if (!why) throw new Problem('Say why.'); appendLine(FILE, { at: now(), id: r.id, [what]: why }); return what === 'off' ? `"${r.id}" is no longer checked.` : `Noted. "${r.id}" has now been wrong ${plural(r.wrongs.length + 1, 'time')}: write it again with that case as "good", or h rule off ${r.id} "<why>".`; }
export function listing(spoke = () => 0) {
  const rows = [...all().values()].map((r) => `${r.id}${r.off ? ` (off: ${r.off})` : ''}: ${r.check.kind}, ${r.check.act}. ${r.check.say} Spoke ${plural(spoke(r.id), 'time')}${r.wrongs.length ? `, wrong ${plural(r.wrongs.length, 'time')}, last: ${r.wrongs.at(-1)}` : ''}`);
  return `${rows.length ? rows.join('\n') : 'No rule is checked yet.'}\nh rule <name>, with this as the text, makes or replaces one. What takes judgement stays a rule in words.\n${FORM}`;
}

// The moments. Each gives back { id, act, text } per broken rule.
const told = (r, hit) => ({ id: r.id, act: r.check.act, text: `${r.check.say} (rule ${r.id}: ${hit[0].slice(0, 160)}${hit.length > 1 ? ` and ${hit.length - 1} more` : ''})` });
const each = (kinds, act) => on(kinds).flatMap((r) => { const h = breaks(r.check, act); return h.length ? [told(r, h)] : []; });
export const ofCommand = (command) => each(['command'], { command });
export const ofPath = (f) => each(['path'], { path: f });
export const ofWritten = (f, lines) => each(['written'], { file: f, lines });
// What somebody did, from the record of their steps, and what they say about it.
const stepsOf = (calls, place = rel) => calls.flatMap((c) => (/^(?:Edit|Write|NotebookEdit)$/.test(c.name) && c.ok !== false ? [{ file: place(c.input.file_path || c.input.notebook_path || '') }] : /^(?:Bash|PowerShell)$/.test(c.name) ? [{ command: c.input.command || '', ok: c.ok }] : []));
export function ofWork(calls, said, place = rel) {
  const steps = stepsOf(calls, place), lines = {};
  for (const c of calls) if (/^(?:Edit|Write)$/.test(c.name) && c.ok !== false && c.input.file_path) { const had = new Set((c.input.old_string || '').split('\n').map((l) => l.trim())); (lines[place(c.input.file_path)] ||= []).push(...(c.input.new_string ?? c.input.content ?? '').split('\n').filter((l) => l.trim() && !had.has(l.trim()))); }
  return [...each(['together'], { changed: Object.keys(lines), lines }), ...each(['before'], { steps }), ...(said ? each(['said'], { said, where: 'report' }) : [])];
}
// A commit is the moment at which things have to be complete. The message counts too.
export function ofCommit(command, calls, place) {
  const run = commandsIn(command), at = run.findIndex((c) => c.name === 'git' && c.args.includes('commit')); if (at < 0 || !on(['together', 'before', 'said']).length) return [];
  const a = run[at].args, words = []; a.forEach((x, i) => { if (/^(?:-\w*m|--message)$/.test(x) && a[i + 1] && a[i + 1] !== '$()') words.push(a[i + 1]); else if (x.startsWith('--message=')) words.push(x.slice(10)); }); for (const c of run) words.push(...c.texts);
  const lines = added(tryGit(ROOT, ['diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', ...(a.some((x) => /^-[a-z]*a/.test(x) || x === '--all') ? ['HEAD'] : ['--cached'])]) || ''), changed = Object.keys(lines);
  return [...each(['together'], { changed, lines }), ...each(['before'], { steps: stepsOf(calls, place) }), ...(words.length ? each(['said'], { said: words.join('\n'), where: 'commit' }) : [])];
}
