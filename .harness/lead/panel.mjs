// Everything the human may want to see at a glance, in one small file, and the switch that is theirs alone.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { isSeat } from '../core/seats.mjs';
import { now, Problem, read, readJson, STATE, writeJson } from '../core/util.mjs';
import { decide, value } from '../core/values.mjs';
import { pending } from '../human/record.mjs';
import { lastReview, score } from '../human/score.mjs';
import { keep, mind, named, rest, resting, slots, stateOf, working } from './bank.mjs';
import { glance, switchTo } from './deepseek.mjs';
import { warmth } from './heat.mjs';
import { look } from './minds.mjs';
import { clockAhead, limit, line, plan, showTime } from './usage.mjs';

const FILE = path.join(STATE, 'panel.json'), PAUSED = path.join(STATE, 'paused.json'), OFF = path.join(STATE, 'off.json'), RESTING = path.join(STATE, 'resting.json');
// The file itself is the switch: also a damaged one keeps everything off until the human switches it on again.
export const off = () => (read(OFF) === null ? null : safe(() => JSON.parse(read(OFF)), {}));
const safe = (fn, or = null) => { try { return fn() ?? or; } catch { return or; } };
export function panel() {
  const people = named(), byId = new Map([...people.values()].map((m) => [m.id, m]));
  const s = slots(), busy = working(), l = safe(() => limit()), w = safe(() => limit('seven_day')), rows = safe(() => look(), []), last = lastReview();
  // null wherever nothing is known: whoever draws this says so instead of showing something.
  const parent = (id) => { const by = busy.get(id)?.parent; return by || null; }, field = (r) => byId.get(r.id)?.field || null;
  const minds = rows.map((r) => ({ id: r.id, parent: parent(r.id), effort: r.step.effort ?? null, name: r.name || r.id, role: r.role, seat: r.seat || null, field: field(r), state: 'working', task: r.task || null, last: r.step.text, minutesAgo: Math.round((Date.now() - r.step.at) / 6e4), power: r.used, budget: r.most || null, warmMinutes: null, workers: r.role === 'manager' ? [...busy.values()].filter((b) => b.parent === r.id).length : null, uses: byId.get(r.id)?.uses ?? 1, trouble: r.trouble.at(-1)?.text || r.quiet || null }));
  for (const m of people.values()) if (['awake', 'banked'].includes(m.state) && !busy.has(m.id)) minds.push({ id: m.id || null, parent: null, effort: null, name: m.name, role: m.tier, seat: isSeat(m.id) ? 'deepseek' : null, field: m.field, state: m.state === 'banked' ? 'banked' : 'primed', task: m.reports.at(-1)?.text || null, last: m.reports.at(-1)?.status || null, minutesAgo: m.last ? Math.round((Date.now() - m.last) / 6e4) : null, power: m.size || null, budget: null, uses: m.uses, workers: 0, warmMinutes: m.state === 'awake' ? Math.round(warmth(m).left / 6e4) : 0, trouble: null });
  const tier = (t) => ({ slots: t.most, working: t.working.length, coming: t.coming.length, primed: t.primed.length });
  return { at: Date.now(), name: config().name, harness: config().harness, on: !off(), pausedSince: safe(() => Object.values(readJson(PAUSED, {})).map((p) => p.t).sort()[0]), score: score(), scoreProposed: last && last.score > score() ? last.score : null,
    usage: { clockAhead: clockAhead(), percent: l && !l.over ? l.used : null, resets: l && !l.over ? l.resets : null, resetsShown: l?.resets && !l.over ? showTime(l.resets) : null, week: w && !w.over ? w.used : null, weekResets: w && !w.over ? w.resets : null, weekTarget: value('week.target'), ...safe(() => { const k = plan().week; return { weekEnd: k.end, windowGoal: k.open ? null : k.goal, windowCosts: k.cost ? [k.cost.low * 100, k.cost.high * 100] : null, weekAhead: k.over ?? null }; }, {}), target: value('usage.target'), projectShare: l && !l.over ? l.here ?? null : null, pace: safe(() => line()) },
    deepseek: safe(() => glance()),
    tiers: { manager: tier(s.manager), worker: tier(s.worker) }, bank: { count: [...people.values()].filter((m) => m.state === 'banked').length, places: value('bank.manager') }, minds, waiting: pending().length, note: off() ? 'Switched off by the human' : null };
}
let wrote = 0;
// A file from the future is as stale as an old one: the clock of the computer was set back.
export const stale = (ms) => { const at = safe(() => fs.statSync(FILE).mtimeMs, 0); return Math.abs(Date.now() - at) > ms; };
export function refresh(force) { if (!force && Date.now() - wrote < 1000) return; wrote = Date.now(); writeJson(FILE, panel()); }
// The human's own hand. It asks nobody, works without tier 1, and still loses nothing: every mind is saved first.
export function hand(what, a, b) {
  if (what === 'off') {
    let n = 0; for (const m of named().values()) if (m.state === 'awake' && m.transcript) { keep(m.name, m.transcript, m.id); n += 1; }
    writeJson(OFF, { at: now() }); rest('all', 'The human switched everything off.', true); refresh(true);
    return `Off. ${n} named minds are saved, everybody finishes the step they are in, and nobody starts anything until: switch on`;
  }
  if (what === 'on') { fs.rmSync(OFF, { force: true }); fs.rmSync(RESTING, { force: true }); refresh(true); return 'On. Everybody goes on where they were as soon as tier 1 calls them.'; }
  if (what === 'rest') { const r = rest(a, b || 'The human wants this one to rest.'); refresh(true); return r; }
  if (what === 'wake') { const r = resting(), id = safe(() => mind(a).id, a); delete r[id]; delete r.all; writeJson(RESTING, r); refresh(true); return `${a} may go on.`; }
  if (what === 'slots') { const r = decide(`slots.${a}`, b, 'set by the human\'s own hand', 'the human'); refresh(true); return r; }
  if (what === 'deepseek') { if (!['on', 'off', 'auto'].includes(a)) throw new Problem('switch deepseek on | off | auto'); const r = switchTo(a); refresh(true); return r; }
  throw new Problem('switch off | on | deepseek on, off or auto | rest <name> | wake <name> | slots manager|worker <n>');
}
