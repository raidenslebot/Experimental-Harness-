// The pace: the five-hour and the weekly limit, everybody's budget, and who still works when little is left.
import { spent, budgetFor } from '../../lead/meter.mjs';
import { fromLimitMessage, held, line, readAnswer, report, showUntil, tier1Only, whyAlone } from '../../lead/usage.mjs';
import { goes, standing } from '../../lead/deepseek.mjs';
import { behind } from '../../lead/focus.mjs';
import { value } from '../../core/values.mjs';
import { short } from '../../core/util.mjs';
import { once, quiet } from '../memo.mjs';

// The same pace line from step to step, with nothing changing it: from the third step on, a line asks for the decision, and it
// stays in view until the pace line changes. Nothing is taken away from the pace line itself.
export function repeated(prev, text) {
  if (!text) return { state: { text: '', n: 0 }, note: '' };
  const n = text === prev.text ? prev.n + 1 : 1;
  return { state: { text, n }, note: n >= 3 ? `The pace line has been the same for ${n} steps and nothing has changed it. Decide the pace: h values set with the line "usage.target = <percent> | why", or h usage set <percent> --resets <time>; or say in one line why it stays.` : '' };
}
let paceSaid = { text: '', n: 0 };
export async function said(e) {
  const text = await quiet('usage', () => line());
  e.notes.unshift(text);
  const r = repeated(paceSaid, text);
  paceSaid = r.state;
  if (r.note) e.notes.unshift(r.note);
  return null;
}
export async function before(e) {
  // Whoever DeepSeek answers takes nothing from the plan, so its limits don't hold them up.
  const alone = e.seat ? null : await quiet('usage', () => tier1Only(), null);
  if (e.main) {
    if (e.tool !== 'Agent') return null;
    if (alone && !(await quiet('deepseek', () => goes(e.args.subagent_type), false))) return { kind: 'usage-stop', deny: `${report()} Nobody new starts until then. Everybody else rests primed and keeps what they know.${standing().asleep ? ' With a key for DeepSeek on this computer new ones could start there meanwhile: h deepseek' : ''}` };
    const wait = await quiet('usage', () => held(), null);
    if (wait && e.args.subagent_type !== 'judge') return { kind: 'usage-stop', deny: `${report()} Give the work to somebody who is awake, or decide week.ahead anew if the human wants it finished now.` };
    if (e.args.subagent_type !== 'judge') { const why = await quiet('focus', () => behind()); if (why) return { kind: 'share-kept', deny: why }; }
    return null;
  }
  if (e.own || ['SendMessage', 'SubagentHandback'].includes(e.tool)) return null;
  if (alone) return { kind: 'usage-stop', deny: `${whyAlone(alone)} is used, so tier 1 carries on alone until the reset${alone.by === 'week' ? ` on ${showUntil(alone)}` : ''}. Finish cleanly in a report: what is done, what is open, where it is, and what comes next. You rest primed with everything you know and are called again after the reset.` };
  const most = budgetFor(e.role);
  if (!most) return null;
  const s = spent(e.transcript_path, e.agent_id), warn = value('budget.warn');
  if (s.used >= most) return { kind: 'budget', deny: `Your budget of ${short(most)} tokens is used up. Report now: DONE, PARTIAL, BLOCKED or UNKNOWN, what is finished, what is not, where it is, and what the next step would be.` };
  if (warn !== null && s.used >= most * warn && once(e.agent_id, 'warn')) e.notes.push(`${Math.round((s.used / most) * 100)}% of your budget is used. Finish the most important part and report before the rest runs out.`);
  return null;
}
export async function after(e) { if (e.tool.startsWith('mcp__') && /usage/i.test(e.tool)) await quiet('usage', () => readAnswer(e.result, 'the app')); return null; }
export function limit(e) { fromLimitMessage(e.last_assistant_message || e.error_details || ''); return null; }
