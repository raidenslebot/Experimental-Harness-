// Who is still warm. What a mind has taken in stays cheap to reuse only for a while after its last step, so the warm one
// that knows the field goes before the cold one, and a cold one goes before a stranger.
import path from 'node:path';
import { agentFile, follow } from '../core/transcript.mjs';
import { plural, readJson, short, STATE } from '../core/util.mjs';
import { isSeat } from '../core/seats.mjs';
import { value } from '../core/values.mjs';
import { named, stateOf } from './bank.mjs';

// DeepSeek keeps what it has read for some hours up to some days; the shortest of that counts.
const HOUR = 36e5, FIVE = 3e5, THERE = 2 * HOUR;
// Two sources for the last step: the record of the conversation, and the mod that sees each step as it happens.
export function warmth(m, at = Date.now()) {
  const f = m.transcript ? follow(agentFile(m.transcript, m.id)) : { last: null }, live = readJson(path.join(STATE, 'heat', `${m.id}.json`), null);
  const last = f.last && (!live || f.last.at >= live.at) ? f.last : live;
  if (!last) return { left: 0, size: m.size || 0, last: null };
  const stays = isSeat(m.id) ? THERE : last.hour ? HOUR : FIVE;
  return { left: Math.max(0, last.at + stays - at), size: last.input + last.read + last.write + last.output, last };
}
export function heat(who) {
  const full = value('heat.full'), rows = [...named().values()].filter((m) => m.state === 'awake').map((m) => ({ m, w: warmth(m) })).sort((a, b) => b.w.left - a.w.left);
  const me = who?.transcript ? follow(who.transcript) : null, cold = [];
  for (const f of [me, ...rows.map((r) => (r.m.transcript ? follow(agentFile(r.m.transcript, r.m.id)) : null))]) if (f) { const s = [...f.steps.values()]; for (let i = 1; i < s.length; i += 1) { const known = s[i - 1].read + s[i - 1].write; if (known && s[i].read < known / 2) cold.push({ gap: s[i].at - s[i - 1].at, lost: s[i].write }); } }
  const slow = cold.filter((c) => c.gap > FIVE), other = cold.length - slow.length;
  return [rows.length ? rows.map(({ m, w }) => `${m.name} (${m.field}): ${stateOf(m)}, ${w.left ? `warm for ${Math.ceil(w.left / 6e4)} min` : 'cold'}, ${short(w.size)}${full !== null && w.size > full ? ', nearly full: a light start is cheaper' : ''}`).join('\n') + '\nNobody spends anything while they rest, stopped or not. Once somebody is cold, what they know is taken in one more time; nothing is lost.' : 'Nobody with a name is awake.',
    cold.length ? `${plural(cold.length, 'cold step')} so far, ${short(cold.reduce((n, c) => n + c.lost, 0))} taken in twice: ${slow.length} after a pause, ${other} because something at the start of the conversation changed.` : 'No step was cold so far.'].join('\n');
}
