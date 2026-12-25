// Lessons: short rules this project has proven, handed to a mind only when its task calls for them.
// A lesson needs proof to get in, and is withheld once it proves wrong or the files behind it change.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { abs, cost, escapeRe, kept, LESSONS, list as toList, Problem, read, rel, sha, signature, today, withLock, words, write } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

const FIELDS = ['title', 'when', 'scope', 'status', 'proof', 'files', 'date', 'touched', 'expires', 'helped', 'wrong', 'source'];
const STOP = new Set('the and for with from that this when then than into onto over under have has had not but are was were will would should could can may use used using make made does did its your you they them their there here what which who how why one two all any each every some more most less only also about after before while where must need needs file files code'.split(' '));

export function parse(text, file) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text || '');
  if (!m) return null;
  const l = { id: path.basename(file, '.md'), file, body: m[2].trim() };
  for (const row of m[1].split(/\r?\n/)) { const i = row.indexOf(':'); if (i > 0) l[row.slice(0, i).trim()] = row.slice(i + 1).trim(); }
  l.helped = +(l.helped || 0); l.wrong = +(l.wrong || 0);
  return l;
}
export const format = (l) => `---\n${FIELDS.filter((f) => l[f] !== undefined && l[f] !== '').map((f) => `${f}: ${String(l[f]).replace(/\r?\n/g, ' ')}`).join('\n')}\n---\n${l.body ? `${l.body}\n` : ''}`;
export function all(dir = LESSONS) {
  let names;
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return []; }
  // A copy of each, because helped, wrong and retire change what they get.
  return names.map((f) => { const file = path.join(dir, f), l = kept(`lesson ${file}`, file, () => parse(read(file), file)); return l && { ...l }; }).filter(Boolean);
}

const evidence = (files) => files.map((f) => { const text = read(abs(f)); if (text === null) throw new Problem(`Evidence file ${f} does not exist.`); return `${rel(f)}@${sha(text)}`; }).join(', ');
// Why a lesson may no longer hold: a file it rests on has changed or gone, or its date has passed.
export function stale(l) {
  if (l.expires && l.expires < today()) return `expired ${l.expires}`;
  for (const ref of (l.files || '').split(/,\s*/).filter(Boolean)) {
    const [f, h] = ref.split('@'), file = abs(f);
    if (!signature(file)) return `${f} is gone`;
    if (h && kept(`sha ${file}`, file, () => sha(read(file) ?? '')) !== h) return `${f} has changed`;
  }
  return '';
}

// Words, names and paths that would tie a text to one project or one person. common: a text of the shared harness as it was
// accepted before. A name that stands there already, such as "Clock", is an ordinary word and gives nothing away.
export function privateIn(text, common = '') {
  const c = config();
  const root = path.resolve(abs('.'));
  const has = (t, where) => new RegExp(`(?<![a-z0-9])${escapeRe(t.toLowerCase())}(?![a-z0-9])`).test(where);
  const terms = [...c.privateTerms, c.human, c.name, c.harness, root, root.replaceAll('\\', '/'), process.env.USERNAME || '', process.env.USER || ''].filter((t) => t && t.length > 2 && !['root', 'claude', 'user', 'admin', 'administrator', 'agnostic harness'].includes(t.toLowerCase()));
  const low = text.toLowerCase(), before = common.toLowerCase();
  const hits = terms.filter((t) => has(t, low) && !(before && has(t, before)));
  if (/\b[\w.+-]+@(?!example\.)[\w-]+\.[a-z]{2,}\b/i.test(text)) hits.push('an e-mail address');
  if (/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|xox[bp]-[\w-]{10,}|eyJ[\w-]{20,}\.)/.test(text)) hits.push('a secret key');
  if (/\b[A-Za-z]:[\\/]+(?:Users|Games|Projects)[\\/]|(?<![\w.])\/(?:home|Users)\/\w+/.test(text)) hits.push('a path on this computer');
  return [...new Set(hits)];
}

const stem = (w) => (w.length > 5 ? w.replace(/(?:ing|edly|ed|es|s|ly|ion|ions)$/, '') : w.replace(/s$/, ''));
export const bag = (t) => new Set(words(t).filter((w) => w.length > 2 && !STOP.has(w)).map(stem));
// How alike two texts are, 0 to 1: shared words out of all their words.
export function alike(a, b) {
  const [x, y] = [a instanceof Set ? a : bag(a), b instanceof Set ? b : bag(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / (x.size + y.size - both) : 0;
}
export function closest(text, dir = LESSONS) {
  const least = value('match.same');
  if (least === null) return null;
  const a = bag(text);
  let top = null;
  for (const l of all(dir)) { if (l.status === 'retired') continue; const s = alike(a, `${l.title} ${l.when} ${l.body}`); if (s >= least && (!top || s > top.s)) top = { s, l }; }
  return top?.l || null;
}

export function add(title, o = {}) {
  if (!title) throw new Problem('Give the rule in one sentence: what to do, or what is true.');
  if (/[.!?]\s+\S/.test(title)) throw new Problem('The rule must be one sentence. Put the detail in --body.');
  if (!o.id || o.id === true || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.id)) throw new Problem('Give --id: two to four words that name the lesson, such as "build-before-report".');
  if (!o.when || o.when === true) throw new Problem('Give --when: the situation, in the words a future task would use. It decides who gets to see the lesson.');
  if (!o.proof || o.proof === true) throw new Problem('Give --proof: the command, source or path:line that shows it. Without proof it is a guess: h guess add.');
  if (fs.existsSync(path.join(LESSONS, `${o.id}.md`))) throw new Problem(`There is already a lesson "${o.id}".`);
  const scope = ['agnostic', 'user'].includes(o.scope) ? o.scope : 'project';
  const text = [title, o.when, o.body || ''].join(' ');
  if (scope === 'agnostic') { const p = privateIn(`${o.id} ${text} ${o.proof}`); if (p.length) throw new Problem(`This lesson names ${p.join(', ')}. Reword it so that it holds in any project, or use --scope project.`); }
  const twin = closest(text);
  if (twin && !o.force) throw new Problem(`Lesson "${twin.id}" already covers this: ${twin.title}. Improve that file, or add --force if this is really different.`);
  const l = { title, when: o.when, scope, status: o.status || 'candidate', proof: o.proof, files: scope === 'project' ? evidence(toList(o.files).flatMap((f) => f.split(','))) : '', date: today(), touched: new Date().toISOString(), expires: o.expires && o.expires !== true ? o.expires : '', helped: 0, wrong: 0, source: scope === 'agnostic' ? '' : config().harness || config().name, body: o.body && o.body !== true ? o.body : '' };
  write(path.join(LESSONS, `${o.id}.md`), format(l));
  return { id: o.id, ...l };
}

function change(id, fn) {
  return withLock('lessons', () => {
    const file = path.join(LESSONS, `${id}.md`);
    const l = parse(read(file), file);
    if (!l) throw new Problem(`No lesson "${id}".`);
    const msg = fn(l); l.touched = new Date().toISOString();
    write(file, format(l));
    return msg;
  });
}
export const trust = (id) => change(id, (l) => { l.status = 'trusted'; l.date = today(); if (l.files) l.files = evidence(l.files.split(/,\s*/).map((f) => f.split('@')[0])); return `${id} is trusted.`; });
export const helped = (id) => change(id, (l) => { l.helped += 1; const n = value('lessons.trust'); if (l.status === 'candidate' && n !== null && l.helped >= n && !l.wrong) l.status = 'trusted'; return `${id} helped ${l.helped} time${l.helped === 1 ? '' : 's'}${l.status === 'trusted' ? ' and is trusted' : ''}.`; });
export const wrong = (id, why) => change(id, (l) => { l.wrong += 1; l.status = 'disputed'; if (why) l.body = `${l.body}\nWrong on ${today()}: ${why}`.trim(); return `${id} is disputed. Nobody gets it until it is proven again (h lessons trust ${id}) or retired (h lessons retire ${id}).`; });
export const retire = (id) => change(id, (l) => { l.status = 'retired'; return `${id} retired.`; });

// The few lessons that fit a task. A word counts by how rare it is among the lessons.
export function relevant(task, { budget, exclude = [] } = {}) {
  const least = value('match.lesson'), room = budget ?? value('lessons.size');
  if (least === null || room === null) return [];
  const live = all().filter((l) => ['trusted', 'candidate'].includes(l.status) && !exclude.includes(l.id) && !stale(l));
  const docs = live.map((l) => bag(`${l.when} ${l.title}`));
  const df = new Map();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) || 0) + 1);
  const t = bag(task);
  const idf = (w) => Math.log(1 + live.length / df.get(w));
  const rows = live.map((l, i) => { let hit = 0, whole = 0; for (const w of docs[i]) { whole += idf(w); if (t.has(w)) hit += idf(w); } return { l, share: whole ? hit / whole : 0 }; })
    .filter((x) => x.share >= least).sort((a, b) => (b.l.status === 'trusted') - (a.l.status === 'trusted') || b.share - a.share || b.l.helped - a.l.helped);
  const out = [];
  let used = 0;
  for (const { l } of rows) {
    const text = `[${l.id}] ${l.title}${l.body ? ` ${l.body.replace(/\s+/g, ' ')}` : ''}${l.status === 'candidate' ? ' (new, not proven often yet: check that it fits)' : ''}`;
    if (used + cost(text) > room) continue;
    used += cost(text);
    out.push({ id: l.id, text });
  }
  return out;
}

export function listing(query) {
  let rows = all();
  if (query) { const t = bag(query); rows = rows.filter((l) => [...bag(`${l.id} ${l.title} ${l.when} ${l.body}`)].some((w) => t.has(w))); }
  if (!rows.length) return query ? `No lesson matches "${query}".` : 'No lessons yet.';
  return rows.sort((a, b) => b.status.localeCompare(a.status) || a.id.localeCompare(b.id)).map((l) => { const o = stale(l); return `${l.id} [${l.status}, ${l.scope}${l.helped ? `, helped ${l.helped}` : ''}${l.wrong ? `, wrong ${l.wrong}` : ''}${o ? `, stale: ${o}` : ''}] ${l.title}`; }).join('\n');
}
// Lessons need no gate, because nothing runs them: they go from folder to folder. What holds anywhere and what is about the
// human belongs everywhere; what is about one project stays there. The newer version of a lesson wins.
export function carry(from, to) {
  const out = [];
  for (const l of all(from)) {
    if (l.scope === 'agnostic') l.source = '';
    if (!['agnostic', 'user'].includes(l.scope) || (l.scope === 'agnostic' && privateIn(format(l)).length)) continue;
    const file = path.join(to, `${l.id}.md`), old = parse(read(file), file), when = (x) => x.touched || x.date || '';
    if (old ? when(l) <= when(old) : l.status === 'retired' || closest(`${l.title} ${l.when} ${l.body}`, to)) continue;
    write(file, format({ ...l, helped: Math.max(l.helped, old?.helped || 0), wrong: Math.max(l.wrong, old?.wrong || 0) }));
    out.push(l.id);
  }
  return out;
}
