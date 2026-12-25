// What is known about this one person: what their words stand for, what they praise and what they don't, and how well the
// harness sees their reactions coming. Being in tune with somebody shows in one number: how often they surprise you.
import { alike, bag } from '../prove/lessons.mjs';
import { beat } from '../core/pulse.mjs';
import { plural } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { measured, message, messages } from './record.mjs';
import { parts } from './said.mjs';
import { asks, charter, openAsks, readings, reviews, score } from './score.mjs';
import { norm } from './form.mjs';
import { compare } from './signals.mjs';

// Earlier messages and requests that sound like this one: the sign that something had to be said twice.
export function related(m, own, history) {
  const least = value('match.same');
  if (least === null) return [];
  const mine = bag(own), rows = [];
  for (const a of asks()) { if (a.t === 'meaning') continue; const b = bag(`${a.text} ${a.quote}`), covered = [...b].filter((w) => mine.has(w)).length / (b.size || 1); rows.push({ s: Math.max(alike(mine, b), covered), text: `${a.id} [${a.t === 'rule' ? 'standing rule' : a.state}] ${a.text}` }); }
  // Sentence by sentence: one that fits would drown in a long message.
  let checked = 0;
  for (const o of history ?? messages().filter((x) => x.id !== m.id && x.at <= m.at)) {
    if (checked++ % 256 === 0) beat();
    for (const p of parts(o)) {
      const s = alike(mine, p.text);
      if (s >= least) rows.push({ s, text: `${o.id} (${o.at.slice(0, 10)}) "${p.text}"` });
    }
  }
  return rows.filter((r) => r.s >= least).sort((a, b) => b.s - a.s).map((r) => r.text);
}
// Words of theirs whose meaning was worked out before and that occur again.
export function dictionary(text) {
  const said = norm(text), newest = new Map();
  for (const a of asks()) if (a.t === 'meaning' && said.includes(norm(a.quote))) newest.set(norm(a.quote), a);
  return [...newest.values()].map((a) => `"${a.quote}" meant: ${a.text}`);
}

// What tier 1 expected them to feel about the next result, against what the judge then read in their words. 0 is anger, 3
// is neutral, 5 is delight.
export function predictions() {
  const real = new Map(readings().flatMap((r) => Object.entries(r.scores).map(([id, s]) => [id, s.mood]))), all = reviews(), out = [];
  for (let i = 1; i < all.length; i += 1) { const e = all[i - 1].expect, mood = real.get(all[i].id); if (e && Number.isFinite(e.mood) && Number.isFinite(mood)) out.push({ id: all[i].id, expected: e.mood, mood, text: e.text }); }
  return out;
}
export function inTune() {
  const p = predictions();
  if (!p.length) return '';
  const off = (rows) => rows.reduce((s, x) => s + Math.abs(x.expected - x.mood), 0) / rows.length, half = Math.ceil(p.length / 2), one = (n) => Math.round(n * 10) / 10;
  const lean = p.reduce((s, x) => s + x.expected - x.mood, 0) / p.length;
  return `Their reaction was foreseen ${plural(p.length, 'time')}, off by ${one(off(p))} of 5 on average${p.length > 3 ? ` (the newer half ${one(off(p.slice(-half)))}, the older ${one(off(p.slice(0, -half)))})` : ''}${Math.abs(lean) >= 0.5 ? `, and ${lean > 0 ? 'too hopeful' : 'too gloomy'}` : ''}.`;
}

// Everything known about them: what they praise, what they complain about, their rules, and how the score moved.
export function profile() {
  const all = reviews(), items = all.flatMap((r) => r.items.map((x) => ({ ...x, m: r.id })));
  const areas = charter().areas.map((a) => ({ a, good: items.filter((x) => x.t === 'praise' && x.area === a), bad: items.filter((x) => x.t === 'complaint' && x.area === a) })).filter((x) => x.good.length || x.bad.length).sort((x, y) => y.bad.length - x.bad.length || x.good.length - y.good.length);
  const last = readings().at(-1), rules = asks().filter((a) => a.t === 'rule'), words = asks().filter((a) => a.t === 'meaning'), open = openAsks();
  return [`Score ${score()} of ${charter().scale.highest} after ${plural(all.length, 'review')}. Reviews: ${all.map((r) => r.score).join(' ') || 'none yet'}${last ? `. The judge was ${last.mean >= 0 ? `${last.mean} lower` : `${-last.mean} higher`} on average` : ''}`,
    inTune(),
    ...areas.map((x) => `${x.a}: ${x.bad.length} against${x.bad.length ? ` (${x.bad.map((b) => `"${b.quote}"`).join('; ')})` : ''}, ${x.good.length} for${x.good.length ? ` (${x.good.map((b) => `"${b.quote}"`).join('; ')})` : ''}`),
    ...items.filter((x) => x.t === 'repeat').map((x) => `Said again in ${x.m}: ${x.text} ("${x.quote}")`),
    ...all.filter((r) => r.surprise).map((r) => `Surprise in ${r.id}: ${r.surprise}`),
    ...all.filter((r) => r.cause).map((r) => `Cause behind ${r.id} [${r.part}]: ${r.cause}`),
    words.length ? `Their words:\n${words.map((a) => `- "${a.quote}" means ${a.text}`).join('\n')}` : '',
    rules.length ? `Standing rules:\n${rules.map((a) => `- ${a.text} ("${a.quote}")`).join('\n')}` : '',
    open.length ? `Open requests:\n${open.map((a) => `- ${a.id} ${a.text}`).join('\n')}` : 'No open requests.'].filter(Boolean).join('\n');
}
export function facts(key) {
  const m = message(key), x = measured(m);
  const ranked = compare(x.signals, messages().filter((o) => o.id !== m.id).map((o) => o.signals)).filter((s) => s.value);
  return [`${m.id} ${m.at} "${m.text}"`, ...x.statements.map((t, i) => `${i + 1}. ${t}`), ...ranked.map((s) => `[${s.layer}] ${s.id} = ${s.value}${s.rank === null ? '' : ` (rank ${Math.round(s.rank * 100)}% of ${s.seen})`}${s.quotes.length ? `: "${s.quotes.join('", "')}"` : ''}`)].join('\n');
}
