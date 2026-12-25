// Everything the human ever said, statement by statement and word for word, so that none of it depends on a conversation
// still holding it.
import { human } from '../core/config.mjs';
import { cost, escapeRe, plural, words } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';
import { bag } from '../prove/lessons.mjs';
import { norm } from './form.mjs';
import { message, messages } from './record.mjs';
import { asks } from './score.mjs';
import { IMPERATIVE, ownWords, REQUEST, statements } from './signals.mjs';

// Something that is to hold beyond the moment it is said in.
const LASTING = /(?<![\w'])(?:always|never|every ?(?:time|thing|one|where)?|each time|from (?:now|here) on|in (?:the )?future|no longer|any ?more|whenever|until|unless|only|except|at all times|by default|permanent(?:ly)?|forever|without (?:asking|my|telling)|under no circumstances|no matter|(?:do not|don'?t|no) .*\b(?:ever|again))(?![\w'])/i;
const FORBIDS = /(?<![\w'])(?:do not|don'?t|dont|must(?:n'?t| not)|(?:can|may|should|shall|will)(?:n'?t| not)|cannot|won'?t|stop \w+ing|avoid|leave .* alone|hands off|keep .* (?:out|away|off)|no more)(?![\w'])/i;
const cut = new WeakMap();
// A message never changes, so it is taken apart once: their own statements, and the lines they pasted.
function apart(m) {
  let x = cut.get(m);
  if (!x) {
    const { text, unsure, pasted } = ownWords(m.text);
    x = { pasted: pasted.flatMap((t) => t.split('\n')).map((l) => l.trim()).filter(Boolean), all: [...statements(text), ...statements(unsure)].map((t, i) => { const lasting = LASTING.test(t) || FORBIDS.test(t); return { id: m.id, at: m.at, session: m.session, n: i + 1, text: t, lasting, order: lasting || IMPERATIVE.test(t) || REQUEST.test(t) }; }) };
    cut.set(m, x);
  }
  return x;
}
// The statements of one message, numbered as its review numbers them.
export const parts = (m) => apart(m).all;
export const spoken = () => messages().flatMap(parts);
// What of a message stands word for word in a request, a rule or a meaning that a review made of it. A quote may hold only
// one half of a sentence: the sentence counts as noted once most of its words are.
export function noted(m, items = asks().filter((a) => a.m === m.id)) {
  const quotes = items.map((x) => norm(x.quote || '')).filter(Boolean), least = value('match.same') ?? 1;
  // Whole words only: "shed" is not in "the sheds roof", and "no" is not in "know".
  const whole = (s) => ` ${s} `;
  return (p) => { const t = norm(p.text), all = words(t); let left = t; for (const q of quotes) { if (whole(q).includes(whole(t))) return true; left = left.replace(q, ' '); } return left !== t && 1 - words(left).length / (all.length || 1) >= least; };
}
// Statements that a review calls a request or a rule without quoting them in one. They are kept as they were said.
export function unquoted(m, { cover, items }) {
  const all = parts(m), out = [];
  for (const kind of ['ask', 'rule']) { const there = noted(m, items.filter((x) => x.t === kind)); for (const [n, k] of cover || []) { const p = all[n - 1]; if (k.has(kind) && p && !there(p)) out.push({ t: kind, text: p.text, quote: p.text }); } }
  return out;
}

export const day = (at) => String(at || '').slice(0, 16).replace('T', ' ');
const pictures = (m) => (m.context?.attachments || []).map((a) => a.file_path || a.type).filter(Boolean);
// An answer that is shorter than the question it answers says little without it.
export function question(m) { const q = /[^.!?\n]*\?(?=[^?]*$)/.exec(m.after || '')?.[0].trim() || ''; return q && words(m.text).length < words(q).length ? ` (you had asked: ${q})` : ''; }
export const whole = (m) => `${m.id} (${day(m.at)}): ${m.text.trim()}${question(m)}${pictures(m).length ? `\n(with ${pictures(m).join(', ')})` : ''}`;
// Around the place where the words were found, when a line is too long to be shown whole.
function near(line, want, width) {
  if (line.length <= width) return line;
  const low = line.toLowerCase(), at = Math.max(0, Math.min(...want.map((w) => low.indexOf(w)).filter((i) => i >= 0), line.length) - Math.floor(width / 3));
  return `${at ? '[...] ' : ''}${line.slice(at, at + width)}${at + width < line.length ? ' [...]' : ''}`;
}
// Finds what they said about something, or prints one message whole. Without words: the newest first.
export function said(query = '', { budget } = {}) {
  const most = need('answer.size', budget), who = human();
  if (/^M-[0-9a-z]{4}$/i.test(query)) return whole(message(query));
  const all = messages(); if (!all.length) return 'Nothing is on record yet.';
  const want = [...bag(query)], plain = words(query), asked = norm(query), width = (value('answer.line') ?? 200) * 3, rows = [], any = new RegExp((want.length ? want : plain).map(escapeRe).join('|'), 'i'), phrase = new RegExp(`(?<![\\p{L}\\d])${escapeRe(asked)}(?![\\p{L}\\d])`, 'u');
  // A number or a short word says little alone, but between two that are alike it decides.
  const score = (t) => { if (!plain.length) return 1; if (!any.test(t)) return 0; const n = norm(t); if (phrase.test(n)) return 2; const every = new Set(words(t)), b = want.length ? bag(t) : every, of = want.length ? want : plain, share = of.filter((w) => b.has(w)).length / of.length; return share && share + plain.filter((w) => every.has(w)).length / plain.length / 100; };
  for (const m of all) {
    for (const p of parts(m)) { const s = score(p.text); if (s) rows.push({ s, at: m.at, id: m.id, text: p.text }); }
    // What they pasted is on record too, and may be what is looked for.
    if (plain.length) for (const line of apart(m).pasted) { const s = score(line); if (s) rows.push({ s: s - 0.001, at: m.at, id: m.id, text: line, pasted: true }); }
  }
  if (!rows.length) return `${who[0].toUpperCase()}${who.slice(1)} never said that in ${plural(all.length, 'message')}. Try fewer or other words, or look through what was done: h recall me "${query}"`;
  rows.sort((a, b) => b.s - a.s || b.at.localeCompare(a.at));
  const out = [], seen = new Map(); let used = 0;
  for (const r of rows) { const k = norm(r.text); if (seen.has(k)) seen.get(k).n += 1; else seen.set(k, { ...r, n: 1 }); }
  for (const r of seen.values()) {
    const line = `${r.id} (${day(r.at)}${r.n > 1 ? `, said ${r.n} times` : ''}${r.pasted ? ', pasted' : ''}): ${cost(r.text) > most / 2 || r.pasted ? near(r.text, plain, width) : r.text}`; used += cost(line) + 1;
    if (out.length && used > most) break;
    out.push(line);
  }
  return `${out.join('\n')}${out.length < seen.size ? `\n${plural(seen.size - out.length, 'more place')} with fewer of these words, or older. Add a word, or raise --budget.` : ''}\nThe whole message: h said <M-id>`;
}
// What they said that bears on a task, for whoever is about to do it.
export function about(task, size) {
  const least = value('match.lesson'); if (least === null || !size || !task) return '';
  const w = bag(task), there = norm(task), out = [], seen = new Set(), all = spoken().map((p) => ({ p, b: [...bag(p.text)] })), often = new Map(); let used = 0;
  for (const { b } of all) for (const x of b) often.set(x, (often.get(x) || 0) + 1);
  // A sentence is about the two words in it that they use least; the rest is how they talk.
  const weight = (x) => Math.log(1 + all.length / often.get(x)), sum = (l) => l.reduce((n, x) => n + weight(x), 0);
  const rows = all.map(({ p, b }) => { const shared = b.filter((x) => w.has(x)), core = b.sort((x, y) => often.get(x) - often.get(y)).slice(0, 2); return { p, s: core.length ? sum(shared) / sum(core) : 0 }; }).filter((r) => r.s >= least && !there.includes(norm(r.p.text)));
  for (const { p } of rows.sort((a, b) => b.s - a.s || b.p.at.localeCompare(a.p.at))) { const k = norm(p.text), line = `- ${p.text} (${p.id}, ${day(p.at)})`; if (seen.has(k)) continue; seen.add(k); used += cost(line); if (used > size) break; out.push(line); }
  return out.join('\n');
}
