// What a conversation was doing, written by the harness itself at the end of every turn, so that a cut-off loses nothing.
import path from 'node:path';
import { agentFile, follow } from '../core/transcript.mjs';
import { cost, now, readJson, rel, STATE, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { byId, working } from './bank.mjs';

const FILE = path.join(STATE, 'journal.json');
export function write(e) {
  const f = follow(e.transcript_path || ''), edits = [...new Set(f.calls.filter((c) => /^(?:Edit|Write)$/.test(c.name) && c.ok).map((c) => rel(c.input.file_path || '')))], ran = f.calls.filter((c) => /^(?:Bash|PowerShell)$/.test(c.name)).slice(-5).map((c) => ({ cmd: String(c.input.command || '').split('\n')[0], ok: c.ok }));
  writeJson(FILE, { at: now(), session: e.session_id, said: String(e.last_assistant_message || ''), edits: edits.slice(-20), ran, busy: [...working(e.session_id).values()].map((a) => { const t = follow(agentFile(a.transcript || '', a.id)); return { who: byId(a.id)?.name || a.role, task: String(t.prompt || '').split('\n')[0] }; }) });
}
export function shown() {
  const j = readJson(FILE, null), most = value('answer.size');
  if (!j || most === null) return '';
  const rows = [`Last turn (${j.at}): ${j.said}`, j.edits.length ? `Files changed in that conversation: ${j.edits.join(', ')}` : '', j.ran.length ? `Last commands: ${j.ran.map((r) => `${r.cmd}${r.ok === false ? ' (failed)' : ''}`).join(' | ')}` : '', j.busy.length ? `At work then: ${j.busy.map((b) => `${b.who} (${b.task})`).join('; ')}` : ''].filter(Boolean);
  let used = 0; const out = [];
  for (const r of rows) { const left = most - used; if (left <= 0) break; const t = cost(r) > left ? `${r.slice(0, left * 3)} [INCOMPLETE]` : r; used += cost(t); out.push(t); }
  return out.join('\n');
}
