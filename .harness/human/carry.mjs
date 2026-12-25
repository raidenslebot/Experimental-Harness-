// What a conversation needs back once it no longer holds what was said: at its start, and after its memory was condensed. A
// summary tells it in somebody's words. This tells it in the words of the human, and says where the rest is.
import { human } from '../core/config.mjs';
import { cost, plural } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { norm } from './knowing.mjs';
import { messages } from './record.mjs';
import { day, noted, parts, question, whole } from './said.mjs';
import { asks } from './score.mjs';
import { LEX } from './signals.mjs';

// In their words first; how tier 1 read them stands behind it where that says something else.
const told = (a) => { const same = !a.quote || norm(a.quote) === norm(a.text); return `${a.id} ${same ? a.text : `"${a.quote}" (${a.text}${a.when ? `; ${a.when}` : ''})`}`; };
// What the number and the day in front of a message cost.
const HEAD = cost('M-0000 12-31: ');
export function carry(session = '') {
  const all = messages(), open = asks().filter((a) => a.state === 'open').reverse(), rules = open.filter((a) => a.t === 'rule'), wanted = open.filter((a) => a.t === 'ask');
  if (!all.length && !open.length) return '';
  const size = value('carry.size') ?? 0, who = human(), out = [`What ${who} said, word for word. It holds whatever a summary says, and where two of these contradict each other, the newer one counts.`];
  if (rules.length) out.push(`Rules that hold (${rules.length}):`, ...rules.map(told));
  let left = size;
  const take = (line, room = left) => { const c = cost(line) + 1; if (c > room || c > left) return false; left -= c; out.push(line); return true; };
  // This conversation's own before those of others, the newest first by when it was said: what is found again later comes onto the
  // record behind newer messages.
  const mine = (m) => m.session === session, order = all.map((m, i) => ({ m, i })).sort((a, b) => mine(b.m) - mine(a.m) || (Date.parse(b.m.at) || 0) - (Date.parse(a.m.at) || 0) || b.i - a.i).map((x) => x.m), last = order[0], shown = new Set();
  const lines = new Map(), notes = new Map(), by = new Map(); for (const a of asks()) { if (!by.has(a.m)) by.set(a.m, []); by.get(a.m).push(a); }
  // "ok" and "go on" say something only where they answer a question.
  const empty = (p, m) => LEX.flat.test(p.text) && !question(m);
  const isNoted = (p, m) => { if (!notes.has(m.id)) notes.set(m.id, by.has(m.id) ? noted(m, by.get(m.id)) : () => false); return notes.get(m.id)(p); };
  if (last) {
    out.push('Their last message:');
    if (cost(whole(last)) <= Math.max(size, 1)) { left -= cost(whole(last)); out.push(whole(last)); for (const p of parts(last)) shown.add(norm(p.text)); } else out.push(`${last.id} (${day(last.at)}) is too long to stand here: h said ${last.id}`);
  }
  // Every section leaves room for the next one: half of what is left.
  if (wanted.length) {
    out.push('Open requests, newest first:'); const room = left / 2, before = left; let n = 0;
    for (const a of wanted) { if (!take(told(a), room - (before - left))) break; n += 1; }
    if (n < wanted.length) out.push(`${wanted.length - n} more: h asks`);
  }
  // Statements of one message stay together, in its own order; what stands between them and is not shown leaves a mark.
  const pick = (title, fits, room) => {
    const before = left, found = [];
    for (const m of order) for (const p of parts(m)) { const k = norm(p.text); if (shown.has(k) || empty(p, m) || !fits(p, m)) continue; const c = cost(p.text) + (found.at(-1)?.m === m ? 1 : HEAD + cost(question(m))); if (c > left || before - left + c > room) continue; shown.add(k); left -= c; found.push({ m, p }); }
    if (!found.length) return;
    out.push(title); lines.clear(); for (const f of found) { if (!lines.has(f.m)) lines.set(f.m, []); lines.get(f.m).push(f.p); }
    for (const [m, list] of lines) { list.sort((a, b) => a.n - b.n); out.push(`${m.id} ${m.at.slice(5, 10)}${question(m)}: ${list.map((p, i) => (i && p.n > list[i - 1].n + 1 ? `[...] ${p.text}` : p.text)).join(' ')}`); }
  };
  pick('Said to hold on, and on no list yet:', (p, m) => p.lasting && !isNoted(p, m), left / 2);
  pick('Asked for, and on no list yet:', (p, m) => p.order && !isNoted(p, m), left / 2);
  pick('What else they said, newest first:', (p, m) => !isNoted(p, m), left);
  const rest = all.reduce((n, m) => n + parts(m).filter((p) => !shown.has(norm(p.text)) && !empty(p, m) && !isNoted(p, m)).length, 0);
  out.push(`${rest ? `${plural(rest, 'older statement')} of theirs ${rest === 1 ? 'is' : 'are'} not shown here. ` : ''}Before you decide something they may have spoken about, look: h said "<words>" finds every word they ever said, h recall me "<words>" everything that was read, run and answered here.`);
  return out.join('\n');
}
