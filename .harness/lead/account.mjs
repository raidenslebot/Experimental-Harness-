// Where the effort of the main conversation went: what it paid for, and what the steps were for. Its steps are the most
// expensive ones there are, so whatever takes the largest share there is the first thing to look at.
import path from 'node:path';
import { caller } from '../core/call.mjs';
import { events, placeOf, textOf, usageOf } from '../core/transcript.mjs';
import { plural, Problem, readLines, short, STATE } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { named, priceOf, prices } from './meter.mjs';

const H = /\bh\.mjs["']?\s+(\S+)/, HEARING = /^(?:review|asks|human|said|voice)$/, LEADING = /^(?:minds|summon|arm|bank|rest|merge|delete|recall|heat|usage|focus|values|watch|handover)$/, KNOWING = /^(?:find|show|uses|outline|tree|path|map|pack|more|index|try|why|guess|check|coverage|snap)$/;
const HEAR = 'hearing the human', LEAD = 'leading others', HARNESS = 'the harness itself', TALK = 'talking', WORK = 'the work', VAIN = 'steps that were refused or failed';
function aim(c) {
  const i = c.input || {}, q = c.name === 'mcp__h__h' ? String(i.q || '').trim().replace(/^h\s+/, '').split(/\s/)[0] : H.exec(i.command || '')?.[1];
  if (q) return HEARING.test(q) ? HEAR : LEADING.test(q) ? LEAD : KNOWING.test(q) ? WORK : HARNESS;
  if (/^(?:Agent|SendMessage|Task\w*)$/.test(c.name)) return LEAD;
  return /[\\/]?\.(?:harness|claude)[\\/]/.test(i.file_path || i.path || i.command || '') ? HARNESS : WORK;
}
const ORDER = [HEAR, HARNESS, WORK, LEAD];
export function account({ file, since }) {
  const steps = new Map(), use = [], calls = new Map();
  for (const e of events(file, { from: placeOf(file, since) })) {
    if (!(Date.parse(e.timestamp) >= since)) continue;
    if (e.type === 'assistant' && e.message?.usage) use.push(e);
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use') { const c = { name: b.name, input: b.input, ok: null }; calls.set(b.id, c); if (!steps.has(e.message.id)) steps.set(e.message.id, []); steps.get(e.message.id).push(c); }
      if (b.type === 'tool_result' && calls.has(b.tool_use_id)) calls.get(b.tool_use_id).ok = !b.is_error && !/^(?:Not saved|There is no command|The harness itself failed)/.test(textOf([b]));
    }
  }
  const list = prices(), out = { steps: 0, dollars: 0, unpriced: new Set(), paid: { held: 0, again: 0, fresh: 0, said: 0 }, times: 0, aims: {}, holds: 0, from: 0 }; let before = 0;
  for (const [id, u] of usageOf(use)) {
    const size = u.input + u.read + u.write; if (!size) continue;
    out.steps += 1; out.from ||= Date.parse(u.at); out.holds = size;
    const q = priceOf(u.model, u, list); if (!q) { out.unpriced.add(named(u.model)); continue; }
    const read = u.read * q.read / 1e6, write = u.write * q.write / 1e6, fresh = u.input * q.in / 1e6, said = u.output * q.out / 1e6, all = read + write + fresh + said;
    // More written than read: the conversation had gone cold, and all of it was taken in again.
    const cold = u.write > u.read && u.write > (before || 1e5) / 2, mine = steps.get(id) || [];
    out.dollars += all; out.paid.held += read; out.paid[cold ? 'again' : 'fresh'] += write; out.paid.fresh += fresh; out.paid.said += said; out.times += cold ? 1 : 0; before = size;
    const aims = mine.map(aim), what = !mine.length ? TALK : mine.every((c) => c.ok === false) ? VAIN : ORDER.find((a) => aims.includes(a));
    const a = out.aims[what] ||= { n: 0, dollars: 0 }; a.n += 1; a.dollars += all;
  }
  return out;
}
export function report({ hours = 5, session } = {}) {
  const span = Number(hours), who = caller(), rows = readLines(path.join(STATE, 'transcripts.jsonl')), at = session ? rows.findLast((r) => r.session.startsWith(session)) : who.session ? { dir: who.transcript ? path.dirname(who.transcript) : rows.findLast((r) => r.session === who.session)?.dir, session: who.session } : rows.at(-1);
  if (!(span > 0)) throw new Problem('--hours is a number above 0.');
  if (!at?.dir) throw new Problem('There is no conversation on record yet.');
  const a = account({ file: path.join(at.dir, `${at.session}.jsonl`), since: Date.now() - span * 36e5 }), pct = (x) => `${Math.round((x / a.dollars) * 100)}%`;
  if (!a.steps) return `Tier 1 took no step in the last ${plural(span, 'hour')}.`;
  if (!a.dollars) return `Tier 1 took ${plural(a.steps, 'step')} and holds ${short(a.holds)} tokens. What they cost needs a price for ${[...a.unpriced].join(', ')}: h price`;
  const main = value('compact.main'), share = (a.paid.held + a.paid.again) / a.dollars;
  return [`Tier 1 since ${new Date(a.from).toISOString().slice(11, 16)}Z: ${plural(a.steps, 'step')}, about $${a.dollars.toFixed(2)}. It holds ${short(a.holds)} tokens now.`,
    `Paid for: taking in what it already holds ${pct(a.paid.held)}, taking all of it in again after a break ${pct(a.paid.again)}${a.times ? ` (${plural(a.times, 'time')})` : ''}, what was new ${pct(a.paid.fresh)}, its own words ${pct(a.paid.said)}`,
    `The steps were for: ${Object.entries(a.aims).sort((x, y) => y[1].dollars - x[1].dollars).map(([k, x]) => `${k} ${pct(x.dollars)} (${x.n})`).join(', ')}`,
    share > 0.5 ? `The largest share is the size of the conversation itself. compact.main is ${main ?? 'undecided'}; whatever is condensed stays findable word for word (h said, h recall me).` : ''].filter(Boolean).join('\n');
}
