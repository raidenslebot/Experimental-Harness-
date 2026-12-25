// Whose step a command belongs to. A shell only knows the conversation it runs in, not which mind of it is asking. So the
// event before the step, which does know, leaves a pass for exactly these words, and the command takes it along when it
// starts. Whatever runs inside a conversation without one came out of a script or of words that a shell put together itself:
// it may look and note, but it decides nothing for tier 1.
import fs from 'node:fs';
import path from 'node:path';
import { seat } from '../core/seats.mjs';
import { readJson, sha, STATE, writeJson } from '../core/util.mjs';
import { isOff } from '../off.mjs';
import { calls } from '../prove/shell.mjs';
import { known } from './open.mjs';

const DIR = path.join(STATE, 'passes'), folder = (session) => path.join(DIR, String(session).replace(/[^\w-]/g, '_')), words = (args) => sha(JSON.stringify(args));
// The words behind h.mjs in every call of it that this line holds, without where its output goes. The 2 of 2>&1 looks like one
// more word, so both readings count.
const asked = (line) => calls(line).filter((c) => c.name === 'node' && /(?:^|[\\/])h\.mjs$/.test(c.args[0] || '')).flatMap(({ args }) => {
  const end = args.findIndex((a) => /^[<>]/.test(a)), own = args.slice(1, end < 0 ? undefined : end);
  return end > 0 && /^\d$/.test(own.at(-1) || '') ? [own.slice(0, -1), own] : [own];
});
export function leave(i) {
  if (i.hook_event_name === 'SessionStart' && i.source !== 'compact') { fs.rmSync(folder(i.session_id), { recursive: true, force: true }); return; }
  if (i.hook_event_name !== 'PreToolUse' || !i.tool_use_id || !i.session_id) return;
  const who = { id: i.agent_id || '', role: i.agent_type || '', session: i.session_id, transcript: i.transcript_path || '', cwd: i.cwd || '' }, input = typeof i.tool_input === 'string' ? JSON.parse(i.tool_input) : i.tool_input || {}, put = (name) => writeJson(path.join(folder(i.session_id), name), who);
  if (i.tool_name === 'mcp__h__h') put(`step.${sha(i.tool_use_id)}`);
  else if (/^(?:Bash|PowerShell|Monitor)$/.test(i.tool_name)) asked(input.command || '').forEach((args, n) => put(`${words(args)}.${sha(`${i.tool_use_id} ${n}`)}`));
}
// Each pass is good for one start. When several fit, the one of a mind goes before the one of tier 1.
function redeem(files) {
  const all = files.map((file) => ({ file, who: readJson(file, null) })).filter((x) => x.who).sort((a, b) => !!b.who.id - !!a.who.id);
  for (const { file, who } of all) try { fs.unlinkSync(file); return who; } catch { /* somebody else was faster */ }
  return null;
}
const within = (dir, fits) => { try { return fs.readdirSync(dir).filter(fits).map((f) => path.join(dir, f)); } catch { return []; } };
// Who runs this command. Nobody known: it came from outside, such as the human's own terminal.
export function asker(argv, env = process.env) {
  const session = env.HARNESS_SEAT ? seat(env.HARNESS_SEAT)?.session || 'nobody' : env.CLAUDECODE ? env.CLAUDE_CODE_SESSION_ID || '' : '';
  if (!env.HARNESS_SEAT && (!session || isOff() || !known(session))) return {};
  return redeem(within(folder(session), (f) => f.startsWith(`${words(argv)}.`))) || { session, unsure: true };
}
// The same for a call through the tool, where the event before it went to another process than the call itself.
export const asking = (use) => (isOff() ? {} : redeem(within(DIR, () => true).flatMap((d) => within(d, (f) => f === `step.${sha(use)}`))) || { unsure: true });
