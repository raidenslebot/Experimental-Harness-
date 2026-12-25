// Inventing on purpose. The gift of seeing what isn't there is used at full strength, by a mind that may not act on it; and
// then another mind tries to kill every dream in the cheapest way. Only what survives is built.
import path from 'node:path';
import { caller } from '../core/call.mjs';
import { appendLine, HOME, now, Problem, readLines } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';
import { alike } from './lessons.mjs';
import { decide } from './ledger.mjs';

const LOG = path.join(HOME, 'ledger', 'dreams.jsonl');
const LENSES = ['as if it had to cost nothing', 'as if it had to work without anyone looking', 'as if a million did it at once', 'as if the opposite of today\'s way were the law', 'as if it had been solved in nature long ago', 'as if the result had to exist before the question', 'as if time ran backwards from the finished thing', 'as if the main part were removed', 'as if waste were the fuel', 'as if two parts that never met were one'];
const FIELDS = ['tides', 'beekeeping', 'cathedral building', 'immune systems', 'jazz', 'cartography', 'origami', 'river deltas', 'watchmaking', 'mycelium', 'sailing', 'fermentation', 'chess endings', 'weather', 'bird flocks', 'glass', 'theatre', 'seed banks', 'railway signals', 'perfume'];
const WORDS = ['hinge', 'echo', 'yeast', 'lens', 'ballast', 'graft', 'tuning fork', 'moth', 'ledger', 'sluice', 'loom', 'keystone', 'pollen', 'gyroscope', 'mirror', 'anchor', 'sieve', 'ember', 'spiral', 'lock'];
const pick = (l, n) => [...l].sort(() => Math.random() - 0.5).slice(0, n);
export function dreams() { const all = new Map(); for (const e of readLines(LOG)) all.set(e.id, { ...all.get(e.id), ...e }); return [...all.values()]; }
export function start(problem) {
  if (!problem) throw new Problem('Write: h dream start "<what should become possible>"');
  const n = need('dream.seeds'), seeds = Array.from({ length: n }, (_, i) => `${i + 1}. ${pick(LENSES, 1)[0]}; borrow from ${pick(FIELDS, 1)[0]}; it contains: ${pick(WORDS, 2).join(', ')}`);
  return `Dream about: ${problem}\nTake what everybody assumes about it, name three of those, and turn each around. Then one dream or more per seed, none of them held back for being strange:\n${seeds.join('\n')}\nHand them in with h dream add, one per line as the text: the idea | odds that it works, 0-100 | the cheapest check that would kill it`;
}
export function add(about, text) {
  const out = [], same = value('match.same');
  for (const line of String(text).split('\n')) {
    const [idea, odds, kill] = line.replace(/^\s*(?:\d+\.|-)\s*/, '').split(/\s*\|\s*/);
    if (!idea?.trim()) continue;
    if (!kill || !Number.isFinite(Number(odds))) throw new Problem(`Each line: idea | odds 0-100 | cheapest check that would kill it. This one doesn't fit: ${line}`);
    const twin = same === null ? null : dreams().find((d) => alike(d.idea, idea) >= same);
    if (twin) { out.push(`${twin.id} already is this one (${twin.state})`); continue; }
    const id = `D-${Math.floor(Math.random() * 36 ** 3).toString(36).padStart(3, '0')}`;
    appendLine(LOG, { id, at: now(), about, idea, odds: Number(odds), kill, state: 'dream', by: caller().id || 'tier 1' });
    out.push(`${id} ${idea}`);
  }
  if (!out.length) throw new Problem('Give the dreams as the text, one per line.');
  return `${out.join('\n')}\nNone of these is a fact. Somebody else tries to kill each one: h dream kill <D-id> "<evidence>" or h dream survives <D-id> "<evidence>"`;
}
export function settle(id, state, evidence) {
  const d = dreams().find((x) => x.id === id);
  if (!d) throw new Problem(`No dream "${id}".`);
  if (!evidence) throw new Problem('Give the evidence: the command and its result, a source, or path:line.');
  if ((caller().id || 'tier 1') === d.by) throw new Problem('Whoever dreamt it is the last to see what is wrong with it. Let another mind try.');
  appendLine(LOG, { id, state, evidence, settledAt: now(), settledBy: caller().id || 'tier 1' });
  if (state === 'dead') decide(`Not possible, or not that way: ${d.idea}`, evidence);
  return state === 'dead' ? `${id} is dead. What killed it is a fact now, and facts are what the next dreams start from.` : `${id} survived. Build the smallest version that could still fail: h try start "${d.idea}"`;
}
export function cross() { const alive = dreams().filter((d) => d.state !== 'dead'), p = pick(alive, 2); if (p.length < 2) throw new Problem('Two living dreams are needed.'); return `What if both were one?\n${p.map((d) => `${d.id} ${d.idea}`).join('\n')}\nHand in what comes out: h dream add`; }
export const list = () => dreams().map((d) => `${d.id} [${d.state}] ${d.idea} (${d.odds}%; dies if: ${d.kill}${d.evidence ? `; ${d.evidence}` : ''})`).join('\n') || 'Nobody has dreamt yet: h dream start "<what should become possible>"';
export const isDream = (text) => dreams().filter((d) => d.state === 'dream' && text.includes(d.id));
