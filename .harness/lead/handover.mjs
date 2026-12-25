// What a mind was asked and what it did, out of the app's own record alone. It gives back what a summary left out after a
// condensing, and it is there when nobody could write a summary: after a crash in the middle of a step.
import fs from 'node:fs';
import path from 'node:path';
import { agentFile, agentMeta, follow } from '../core/transcript.mjs';
import { cost, plural, Problem, rel } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { byId, mind, named, working } from './bank.mjs';

const EDITS = /^(?:Edit|Write|NotebookEdit)$/, SHELL = /^(?:Bash|PowerShell)$/, HURTS = /error|exception|fail|cannot|not found|denied|panic|assert/i;
const target = (c) => { const i = c.input || {}, f = i.file_path || i.notebook_path; return f ? rel(f) : String(i.command || i.q || i.query || i.url || i.pattern || i.description || i.to || '').trim(); };
const one = (t, width) => { const l = String(t || '').trim().split('\n')[0].trim(); return l.length > width ? `${l.slice(0, width)}...` : l; };
// Written by another mind, not by those above: a letter, or a report that somebody handed in. Its gist is its first line with content.
const LETTER = /<agent-message from="([^"]+)"|^(?:Report of|Message from) "([^"]+)"/, SUMMARY = /^(?:<[^>]*\/>\s*)?(?:The summarized conversation|This session is being continued)/;
const FRAME = /^(?:<\/?[a-z][^>]*>|This agent read |\[Subagent hand-back\]|Another Claude session|That "other Claude session"|(?:Report of|Message from) ")/;
const gist = (t) => { const l = t.split('\n').map((x) => x.trim()).filter((x) => x && !FRAME.test(x)); return l.find((x) => /^\W*(?:DONE|PARTIAL|BLOCKED|UNKNOWN)\b/.test(x)) || l[0] || ''; };
const clock = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '');

export function sheet(file, { budget } = {}) {
  const f = follow(file), width = value('answer.line') ?? 200, most = budget ?? value('answer.size') ?? Infinity;
  if (!f.prompt) return '';
  // The task and what was said later come whole, whatever they cost: that is what must not be lost.
  const out = [`The task, word for word:\n${f.prompt.trim()}`];
  // What those above them said comes whole. The reports of their own people and the letters of others come as one line each: what they
  // brought went into the work already, and whole they would fill the memory again and bring on the next condensing at once.
  const orders = new Map(), letters = [];
  for (const m of f.heard) { const t = m.text.trim(), by = LETTER.exec(t); if (SUMMARY.test(t)) continue; if (by) letters.push(`${clock(m.at)} ${by[1] || by[2]}: ${one(gist(t), width)}`); else { orders.delete(t); orders.set(t, m.at); } }
  if (orders.size) out.push(`Said to them since, word for word:\n${[...orders].map(([t, at]) => `- ${clock(at)}: ${t}`).join('\n')}`);
  const changed = new Map(), ran = new Map(), read = new Map();
  for (const c of f.calls) {
    if (EDITS.test(c.name) && c.ok) changed.set(target(c), (changed.get(target(c)) || 0) + 1);
    else if (SHELL.test(c.name) && c.ok !== null) { const k = target(c); ran.delete(k); ran.set(k, c); }
    else if (c.name === 'Read' && c.ok) { const k = target(c); read.delete(k); read.set(k, c.input.offset ? ` from line ${c.input.offset}` : ''); }
  }
  let left = most;
  const list = (title, rows, sep = '\n- ') => { const shown = []; for (const r of rows) { const n = cost(r) + 1; if (n > left) break; left -= n; shown.push(r); } if (shown.length) out.push(`${title}${sep === '\n- ' ? '\n- ' : ' '}${shown.join(sep)}${shown.length < rows.length ? `${sep}and ${rows.length - shown.length} more before` : ''}`); };
  // A step without an answer: nobody can say whether it still went through.
  const open = f.calls.filter((c) => c.ok === null);
  list('Reports and letters they had, the newest first (h recall me "<words>" finds the whole text):', letters.reverse());
  list('Under way when the record ends, so look whether it went through:', open.map((c) => `${c.name} ${one(target(c), width)}`));
  list(`Changed (${plural(changed.size, 'file')}):`, [...changed].reverse().map(([p, n]) => (n > 1 ? `${p} (${n} times)` : p)), ', ');
  const last = [...ran.values()].reverse(), bad = last.filter((c) => !c.ok);
  list('Failed the last time it ran:', bad.map((c) => { const lines = c.result.split('\n').map((l) => l.trim()).filter((l) => l && !/^Exit code \d+$/.test(l)); return `${one(target(c), width)}: ${one(lines.find((l) => HURTS.test(l)) || lines.at(-1) || 'no output', width)}`; }));
  list('Ran and passed, the newest first:', last.filter((c) => c.ok).map((c) => one(target(c), width)));
  list('Read, the newest first:', [...read].reverse().map(([p, from]) => `${p}${from}`), ', ');
  if (f.said) list('Their last words:', [one(f.said.replace(/\s*\n\s*/g, ' '), Math.max(width, 200) * 4)]);
  return out.join('\n');
}
// For whoever goes on in somebody's place, or wants to know how far they came.
export function handover(who, by) {
  if (!who) throw new Problem('Write: h handover <Name or id>');
  const m = [...named().values()].find((x) => x.name.toLowerCase() === String(who).toLowerCase()), id = m ? mind(who).id : who, at = m?.transcript || working().get(id)?.transcript || by.transcript;
  const file = at ? agentFile(at, id) : '';
  if (!file || !fs.existsSync(file)) throw new Problem(`There is no record of "${who}" in this conversation. h minds --all shows who worked here.`);
  return `${m?.name || id}: ${plural(follow(file).steps.size, 'step')}, the last at ${clock(follow(file).last?.at)}.\n${sheet(file)}`;
}
export function interruptedWork(a, transcript) {
  const from = a.transcript || transcript, meta = agentMeta(from, a.id), f = follow(agentFile(from, a.id));
  if (meta?.stoppedByUser || !f.steps.size) return '';
  const open = f.calls.filter((c) => c.ok === null), task = a.task || meta?.description || '';
  const inFlight = open.map((c) => c.name + ' ' + one(target(c), 80)).join(' and ');
  return '- ' + (byId(a.id)?.name || a.id) + ' (' + a.role + (task ? ', "' + task + '"' : '') + '): ' + plural(f.steps.size, 'step') + ', the last at ' + clock(f.last?.at) + (inFlight ? ', in the middle of ' + inFlight : '');
}
