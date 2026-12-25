// The minds that DeepSeek answers, seen from the conversation: the human's switch for them, what they have to say, and their end.
import { letters, seats } from '../../core/seats.mjs';
import { said as asked, report, switchTo } from '../../lead/deepseek.mjs';
import { busy, halt, hold, lines, news as gone, said as named } from '../../lead/seats.mjs';
import { times } from '../memo.mjs';

// "deepseek on", "off", "auto" or "stop" in the chat. The message ends here: the answer costs nothing, and nobody has to act on it.
export function said(e) {
  const m = asked(e.prompt), to = m?.[1]?.toLowerCase(); if (!m) return null;
  return { kind: 'switch', block: to === 'stop' ? halt() : to ? switchTo(to) : report(lines()) };
}
export function news(e) {
  if (!seats().length) return null;
  if (e.main && e.name !== 'PostToolUse') e.notes.push(gone(e.session_id));
  e.notes.push(...letters(e.main ? '' : e.agent_id, e.session_id)); return null;
}
// Whoever leads below tier 1 is not woken from outside the app, so they don't leave while somebody still works for them there.
export function below(e) {
  if (e.seat || e.main) return null;
  const left = busy(e.session_id, e.agent_id), got = letters(e.agent_id, e.session_id);
  if (got.length) return { kind: 'seat-report', block: `${got.join('\n\n')}\n\nCheck this, go on, and report again.` };
  return left.length && times(e.agent_id, `below ${left.map((s) => s.id)}`) <= 3 ? { kind: 'seat-waits', block: `${left.map(named).join(', ')} still work for you on DeepSeek. Their next report, without spending anything until it is there: h wait` } : null;
}
export function interrupt(e) { if (e.main && e.source === 'user') hold(e.session_id, 'held by the human\'s stop'); return null; }
