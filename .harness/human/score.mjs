// How satisfied the human is, from 1 to 1000, and what they asked for. The code records and compares; tier 1 and the
// judge weigh. A rise counts only after a reader who knows neither the score nor the reasons has reached it too.
import path from 'node:path';
import { config } from '../core/config.mjs';
import { appendLine, CODE, keptJson, now, Problem, readLines, withLock } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { DIR } from './record.mjs';

export const REVIEWS = path.join(DIR, 'reviews.jsonl'), ASKS = path.join(DIR, 'asks.jsonl');
// A project may start elsewhere than at the bottom, when the human wants its own work to come first there.
export const charter = () => { const c = keptJson(path.join(CODE, 'human', 'charter.json')), start = config().scoreStart; return start == null ? c : { ...c, scale: { ...c.scale, start }, scoring: c.scoring.map((x) => x.replace('starts at 1.', `starts at ${start}.`)) }; };
const log = () => readLines(REVIEWS);
export const reviews = () => log().filter((r) => r.by !== 'judge');
export const readings = () => log().filter((r) => r.by === 'judge');
export const lastReview = () => reviews().at(-1) || null;
// The score that stands. A review that leaves it where it was changes nothing. A fall counts at once. A rise waits for the judge's reading, and the lower of the two stands.
export function score() {
  let s = charter().scale.start;
  for (const r of log()) s = r.by === 'judge' ? r.result : (r.score < (r.old ?? Infinity) ? Math.min(s, r.score) : s);
  return s;
}
// Reviews that the judge has not read yet.
export const unread = () => { const all = log(); return all.slice(all.findLastIndex((r) => r.by === 'judge') + 1); };
const rising = () => { const s = score(); return unread().filter((r) => r.score > s); };
export const readingDue = () => { const every = value('human.audit'); return every !== null && rising().length > 0 && rising().length >= every; };
// What the human ordered for a score like this one.
export const guidance = (s) => charter().share.find((g) => s >= g.from && s < g.to) || null;

// Requests, standing rules, and what certain words of theirs stand for.
export function asks() {
  const all = new Map();
  for (const e of readLines(ASKS)) { if (e.t === 'state') { const a = all.get(e.id); if (a) all.set(e.id, { ...a, state: e.state, proof: e.proof, settledAt: e.at }); } else all.set(e.id, { ...e, state: 'open' }); }
  return [...all.values()];
}
export const openAsks = () => asks().filter((a) => a.t === 'ask' && a.state === 'open');
export function settle(key, state, proof) {
  const a = asks().find((x) => x.id === key || (key && x.id.endsWith(key)));
  if (!a) throw new Problem(`No request "${key}". Open: ${openAsks().map((x) => `${x.id} ${x.text}`).join('; ') || 'none'}`);
  if (!proof) throw new Problem(`Give the proof that ${a.id} is ${state}: a command and its result, a path, or their words.`);
  withLock('human', () => appendLine(ASKS, { t: 'state', at: now(), id: a.id, state, proof }));
  return `${a.id} is ${state}.`;
}
// How often, since the last time they asked for work, the human has said that everybody is done for now.
export function doneCount() {
  let n = 0;
  for (const r of reviews()) { if (r.done) n += 1; else if (r.items.some((x) => x.t === 'ask')) n = 0; }
  return n;
}
