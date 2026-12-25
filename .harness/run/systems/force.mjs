// The force. No mind that is at work can be ended, replaced or emptied by another one, tier 1 included. The most anyone can
// do is hold it: it finishes its step, reports, and rests primed with everything it knows. Only the human ends it for good,
// after saying so as often as they ordered. Their own stop button always works, and what it cut off goes on only when they say so.
import path from 'node:path';
import { readJson, STATE } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import { calls } from '../../prove/shell.mjs';
import { address, byId, named, resting, stateOf, working } from '../../lead/bank.mjs';
import { everyone } from '../../lead/places.mjs';
import { times } from '../memo.mjs';

export const finished = () => readJson(path.join(STATE, 'done.json'), {}).ok === true;
const NOT = String.raw`(?:do\s?n[o']?t|do not|never|not|without|nobody|instead of|no need to)\s+(?:\w+\s+){0,2}$`;
const END = /(^|[.!?\n;:,(]\s*|\b(?:please|now|must|should|to|and|you|then|just|can|will|have)\s+)(stop|halt|abort|cease|quit|cancel|end|wrap(?:\s+\w+)?\s+up|stand\s+down|shut\s*down|discontinue|terminate|drop|pause)(?=\s*(?:$|[.!,;:)\n])|\s+(?:now|here|there|immediately|at once|work(?:ing)?|your|this|the work|the task|the invention|the research|what you|everything|all|it|that|right away|after|before|and|so|to save|these|those|them|yourself|yourselves)\b)/gi;
// The same verbs before a determiner (the, my, his, her, its, their, every, each): "stop the search" is no order, "stop the worker" is.
// It counts only when the rest of its sentence names a mind, or the work itself.
const END_DET = /(^|[.!?\n;:,(]\s*|\b(?:please|now|must|should|to|and|you|then|just|can|will|have)\s+)(stop|halt|abort|cease|quit|cancel|end|wrap(?:\s+\w+)?\s+up|stand\s+down|shut\s*down|discontinue|terminate|drop|pause)(?=\s+(?:the|my|his|her|its|their|every|each)\b)/gi;
// An order to end, not a word about ending: "stop now and hand over", but not "don't stop" and not "stop the server".
// The word "end" between commas in the innermost ( ) [ ] or { } that holds three or more items, each at most four words and
// none of them saying you, your, please, now, then or report, names a field: no order. Stop, halt, drop and the rest always count.
// "(when you are done, stop)", "(finish up, report, end)" and "Rowan, stop, and report." are still refused.
function listed(t, at, word) {
  if (word.toLowerCase() !== 'end') return false;
  const before = t.slice(0, at), after = t.slice(at + word.length);
  if (!/,\s*$/.test(before) || !/^\s*(?:,(?!\s*(?:and|or|then|now|please|so|just|do|go|hand|report|write)\b)|[\]})])/i.test(after)) return false;
  // The innermost bracket around the word, and what it holds up to its closing bracket.
  let depth = 0, open = -1;
  for (let i = before.length - 1; i >= 0 && open < 0; i--) {
    if (']})'.includes(before[i])) depth++;
    else if ('[{('.includes(before[i])) { if (depth === 0) open = i; else depth--; }
  }
  if (open < 0) return false;
  let level = 0, close = -1;
  for (let i = open + 1; i < t.length && close < 0; i++) {
    if ('[{('.includes(t[i])) level++;
    else if (']})'.includes(t[i])) { if (level === 0) close = i; else level--; }
  }
  if (close < 0) return false;
  const items = t.slice(open + 1, close).split(',').map((x) => x.trim());
  return items.length >= 3 && items.every((x) => x && x.split(/\s+/).length <= 4 && !/\b(?:you|your|please|now|then|report)\b/i.test(x));
}
// The thing ended is a program, process or job of an outside engine, not a mind: nothing in the rest of the order names
// a mind (you, your, yourself, a mind, an agent, a worker, a manager). Those orders are refused, whatever else they name.
const OUTER = /\b(?:programs?|processes|process|jobs?|scripts?|servers?|apps?|services?|builds?|timers?|containers?|tasks? running)\b/i, MIND = /\b(?:you|your|yourself|yourselves|minds?|agents?|workers?|managers?|tier\s*\d|slots?|people|persons?)\b/i;
function outer(rest) {
  const tail = String(rest).split(/[.!?\n;]/)[0];
  return OUTER.test(tail) && !MIND.test(tail);
}
const WORKW = /\b(?:work|task|research|invention|game|everything)\b/i;
function mindWork(rest) {
  const tail = String(rest).split(/[.!?\n;]/)[0];
  return MIND.test(tail) || WORKW.test(tail);
}
// A bare stop word that starts its sentence and is followed only by a comma or semicolon and one word, then the end: "end, done." or "drop;" is a list, not an order.
// Only the words judge of a message from above or of an unknown sender (strict) keeps every case.
function listItem(t, m) {
  const rest = t.slice(m.index + m[0].length), sentence = t.slice(0, m.index + m[1].length).split(/[.!?\n;:]/).pop();
  return /^\s*$/.test(sentence) && /^\s*(?:;|,\s*[\w-]+(?:[.!?;]|\s*(?:\n|$)))/.test(rest);
}
// Which way a message goes, from the harness's own records (never from the text): above (tier 1, or the mind that started the receiver),
// up (the receiver is tier 1, or the one that started the sender), level (neither started the other) or unknown.
export function direction(e, to, id) {
  const tier1 = /^(?:main|tier 1)$/i.test(String(to ?? '').trim()), rec = (x) => (x ? everyone().get(x) : undefined);
  if (e.main) return tier1 || !rec(id) ? 'unknown' : 'above';
  const me = rec(e.agent_id);
  if (!e.agent_id || !me) return 'unknown';
  if (tier1) return 'up';
  const him = rec(id);
  if (!him || id === e.agent_id) return 'unknown';
  if (him.parent === e.agent_id) return 'above';
  if (me.parent === id) return 'up';
  return 'level';
}
// The protocol type counts only as the type of a real protocol message: a JSON object with that type, never a quoted word.
export function protocol(message, type) {
  let o = message;
  if (typeof message === 'string') { try { o = JSON.parse(message); } catch { return false; } }
  return !!o && typeof o === 'object' && o.type === type;
}
export function endsWork(text, strict = false) {
  const t = String(text || '');
  for (const [re, det] of [[END, false], [END_DET, true]]) for (const m of t.matchAll(re)) { if (listed(t, m.index + m[1].length, m[2])) continue; if (!strict && listItem(t, m)) continue; if (outer(t.slice(m.index + m[0].length))) continue; if (det && !mindWork(t.slice(m.index + m[0].length))) continue; const before = t.slice(0, m.index + m[1].length); if (!new RegExp(NOT, 'i').test(before) && !/^\s+(?:the|this|that)\s+(?:server|process|service|build|timer|script|container|loop|program|app|animation|music|sound)\b/i.test(t.slice(m.index + m[0].length - (m[0].match(/\s+(?:this|the \w+|that)$/i)?.[0].length || 0)))) return true; }
  return false;
}
const WHY = 'What it knows and its warm start would be gone, and the next one would pay for both again.';
// Ends the app or a process other minds live in, by name: taskkill /im node.exe, Get-Process claude | Stop-Process, and the like.
const KILLERS = /^(?:taskkill|stop-process|spps|pkill|killall|kill)$/, LIFE = /\b(?:claude|node|electron)\b/i;
// A harness command may carry a command inside its quoted text (a program given as text), which the parser above does not split: there the text itself counts.
const KILL_TEXT = /\b(?:taskkill|Stop-Process|pkill|killall|kill)\b[^|;&\n]*\b(?:claude|node|electron)\b/i;
function kills(command) {
  const list = calls(command);
  return list.some((c, i) => {
    if (KILLERS.test(c.name)) return c.args.some((a) => LIFE.test(a)) || (!c.args.some((a) => /^\d+$/.test(a)) && list.slice(0, i).concat(list.slice(i + 1)).some((x) => /^(?:get-process|gps|ps|pgrep|pidof|tasklist|where-object|where|\?|grep|get-ciminstance)$/.test(x.name) && x.args.some((a) => LIFE.test(a))));
    if (/^\.kill$/.test(c.name)) return list.slice(0, i).some((x) => x.args.some((a) => LIFE.test(a)));
    if (c.name === 'xargs') return c.args.some((a) => KILLERS.test(a)) && list.slice(0, i).some((x) => x.args.some((a) => LIFE.test(a)));
    return c.name === 'wmic' && LIFE.test(c.args.join(' ')) && /\b(?:delete|terminate)\b/i.test(c.args.join(' '));
  });
}
export function before(e) {
  const a = e.args;
  if (e.tool === 'TaskStop' || e.tool === 'KillAgent') {
    const id = String(a.task_id || a.agent_id || a.id || ''), m = [...named().values()].find((x) => x.id === id || x.name.toLowerCase() === id.toLowerCase());
    if ((m || working().has(id)) && !finished()) return { kind: 'force', deny: `${m?.name || id} is not ended by anyone here. ${WHY} To hold it: h rest ${m?.name || id} "<why>". It finishes the step it is in, reports, and stays primed. Only the human ends work for good, after saying ${value('done.times')} times that everybody is done.` };
  }
  if (e.tool === 'SendMessage') {
    const to = address(a.to), id = to.to, text = typeof a.message === 'string' ? a.message : JSON.stringify(a.message || '');
    if (protocol(a.message, 'shutdown_request') && !finished()) return { kind: 'force', deny: `Nobody shuts another mind down. h rest ${a.to} "<why>" holds it after this step.` };
    const way = direction(e, a.to, id);
    if (working().has(id) && (way === 'above' || way === 'unknown') && endsWork(text, way === 'unknown') && !finished()) return { kind: 'force', deny: `This message would end work that is under way, and that is nobody's to decide, tier 1 included. ${WHY} If tokens are short, start less that is new (h values set, slots.*) and let this one finish. If the direction is wrong, send the right direction. To hold it after this step: h rest ${a.to} "<why>"` };
  }
  if (e.tool === 'Agent') {
    const name = /^([^:]{2,40}):/.exec(a.description || '')?.[1], m = name && named().get(name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    if (m?.state === 'awake') return { kind: 'force', deny: `${m.name} is awake already (${stateOf(m)}). A second one under that name would replace the first and lose what it knows. Go on with SendMessage to "${m.name}".` };
  }
  if (/(?:archive|delete|interrupt|stop|kill|clear)_(?:session|agent|thread|task)|stop_remote_control/i.test(e.tool) && !finished()) return { kind: 'force', deny: `${e.tool} ends a conversation that may still hold work. Only the human does that, by their own hand.` };
  if (e.command && (e.own ? KILL_TEXT.test(e.command) : kills(e.command))) return { kind: 'force', deny: 'This would end the app or the processes other minds live in. Stop only what you started yourself, by its own process number.' };
  // Whoever was asked to rest finishes the step and reports.
  if (!e.main && !e.own && !['SendMessage', 'SubagentHandback'].includes(e.tool)) { const r = resting(), hold = r[e.agent_id] || r.all; if (hold) return { kind: 'rest', deny: `Bring this to a clean end now: ${hold.why} Report what is finished, what is open, where it is and what you would do next. You stay primed with everything you know and go on from exactly here when you are called.` }; }
  return null;
}
// Tier 1 may end its turn while others work; they go on and their reports wake it. It only hears once who is still at it.
export function stop(e) {
  if (e.main && e.stop_hook_active !== true && e.stop_hook_active !== 'true') { const n = [...working(e.session_id).values()]; if (n.length && times(e.session_id, `left ${n.map((x) => x.id).sort().join()}`) === 1) return { system: `${n.length} at work while tier 1 rests: ${n.map((x) => byId(x.id)?.name || x.role).join(', ')}. Their reports wake it.` }; }
  return null;
}
