// How satisfied the human is, from 1 to 1000, and what they asked for. The code records and compares; tier 1 and the
// judge weigh. A rise counts only after a reader who knows neither the score nor the reasons has reached it too.
import path from 'node:path';
import { config } from '../core/config.mjs';
import { appendLine, CODE, keptJson, now, Problem, readLines, STATE, withLock, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { saysDone } from './done.mjs';
import { DIR, pending } from './record.mjs';

export const REVIEWS = path.join(DIR, 'reviews.jsonl'), ASKS = path.join(DIR, 'asks.jsonl');
// A project may start elsewhere than at the bottom, when the human wants its own work to come first there.
export const charter = () => { const c = keptJson(path.join(CODE, 'human', 'charter.json')), start = Number(config().scoreStart ?? NaN); return !(start >= c.scale.lowest && start <= c.scale.highest) ? c : { ...c, scale: { ...c.scale, start }, scoring: c.scoring.map((x) => x.replace('starts at 1.', `starts at ${start}.`)) }; };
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
// How far a message without a good word and without a complaint may move the score: slowly towards the middle, by no more
// than tier 1 decided, and only if something was delivered since the message before. A rise that still waits for the judge is
// where the next one starts, so that calm messages add up.
export function drift(message) {
  const { neutral } = charter().scale, s = score(), last = unread().at(-1)?.score ?? s, from = Math.max(s, last), step = message.answered || message.source === 'import' ? value('score.drift') ?? 0 : 0;
  if (from < neutral) return { from: s, to: Math.min(neutral, from + step) };
  return { from: Math.min(s, Math.max(neutral, from - step)), to: step ? Math.max(neutral, from - 1) : from };
}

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
// How often, since there was last something to do, the human has said that everybody is done for now. What was booked as that
// before the words themselves were checked is checked here. A request, a complaint or something they had to say again means
// that there is work; in a message that also says all is done, only a request for something else does.
export function doneCount() {
  let n = 0;
  for (const r of reviews()) { const says = r.done && (r.says ?? saysDone(r.done)); if (says ? r.more : r.items.some((x) => ['ask', 'complaint', 'repeat'].includes(x.t))) n = 0; if (says) n += 1; }
  return n;
}
// Whether everybody may be ended for good. A message that nobody has reviewed yet may bring new work, so until then: no.
const DONE = path.join(STATE, 'done.json');
export function lock() { const n = doneCount(), need = value('done.times'), over = need !== null && n >= need, ok = over && !pending().some((p) => !p.old); writeJson(DONE, { said: n, need, ok }); return { n, need, over, ok }; }
