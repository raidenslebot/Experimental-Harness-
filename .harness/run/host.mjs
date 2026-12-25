// The only place that knows how the app writes down an event and how it wants to be answered.
import path from 'node:path';
import { seated } from '../core/seats.mjs';
import { rel, sha, STATE, write } from '../core/util.mjs';
import { isHarnessCommand } from '../prove/guard.mjs';

// The roles the app brings along itself, and what it takes when none is named.
export const APPS = /^(?:|general-purpose|claude|Explore|Plan|statusline-setup|output-style-setup|claude-code-guide)$/;
const CAP = 10000; // The app cuts what a hook adds to a conversation at 10,000 characters.
export const fit = (t) => { if (t.length <= CAP) return t; const f = path.join(STATE, 'long', `${sha(t)}.txt`); write(f, t); const end = `\n(It goes on in ${rel(f)})`; return t.slice(0, CAP - end.length) + end; };
const parsed = (v) => { if (typeof v !== 'string' || !/^\s*[[{"]/.test(v)) return v; try { return JSON.parse(v); } catch { return v; } };

// The command a tool would run. Other servers bring shells of their own, and what those run counts just as much.
const commandIn = (a) => { const v = ['command', 'cmd', 'script', 'shell_command', 'commandLine'].map((k) => a?.[k]).find((x) => typeof x === 'string' || Array.isArray(x)); return Array.isArray(v) ? v.map((x) => (/^[\w./:\\=-]+$/.test(x) ? x : `'${String(x).replaceAll("'", "'\\''")}'`)).join(' ') : v || ''; };
// An event in the harness's own words, whether it came through a pipe or through the running process.
export function understand(input) {
  const i = seated(input);
  const args = parsed(i.tool_input) || {}, tool = i.tool_name || '';
  const shell = /^(?:Bash|PowerShell|Monitor)$/.test(tool), command = tool === 'mcp__h__h' ? '' : commandIn(args), own = tool === 'mcp__h__h' || (shell && isHarnessCommand(command, { stdin: !i.agent_id }));
  return { ...i, name: i.hook_event_name, event: i.app_event || i.hook_event_name, tool, args: typeof args === 'object' ? args : {}, result: parsed(i.tool_response), shell, command, own, who: i.agent_id || i.session_id, main: !i.agent_id, role: i.agent_type || '', interrupted: i.is_interrupt === true || i.is_interrupt === 'true', notes: [], undo: [],
    caller: { id: i.agent_id || '', role: i.agent_type || '', session: i.session_id || '', transcript: i.transcript_path || '', cwd: i.cwd || '' } };
}
// What the systems decided, in the app's words.
export function answer(e, r) {
  const text = fit(e.notes.filter(Boolean).join('\n')), out = {}, about = { hookEventName: e.event };
  if (r?.system) out.systemMessage = fit(r.system);
  if (r?.block) return { ...out, decision: 'block', reason: fit(r.block) };
  if (e.name === 'PreCompact') return text || null;
  if (r?.deny) Object.assign(about, { permissionDecision: 'deny', permissionDecisionReason: fit(r.deny) });
  else if (r?.ask) Object.assign(about, { permissionDecision: 'ask', permissionDecisionReason: r.ask });
  else if (r?.input) Object.assign(about, { permissionDecision: 'allow', updatedInput: r.input });
  if (r?.output) about.updatedToolOutput = r.output;
  if (text && !r?.deny) about.additionalContext = text;
  if (Object.keys(about).length > 1) out.hookSpecificOutput = about;
  return Object.keys(out).length ? out : null;
}
