// Whose step a command belongs to. A shell only knows the conversation it runs in, not which mind of it is asking. So the
// event before the step, which does know, leaves a pass for exactly these words, and the command takes it along when it
// starts. Whatever runs inside a conversation without one came out of a script or of words that a shell put together itself:
// it may look and note, but it decides nothing for tier 1.
import fs from 'node:fs';
import path from 'node:path';
import { seat } from '../core/seats.mjs';
import { agentMeta, follow } from '../core/transcript.mjs';
import { readJson, readLines, ROOT, sha, STATE, writeJson } from '../core/util.mjs';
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
// Conversations the SessionStart hook has written down. The newest line of a session names its record.
const conversations = () => { const all = new Map(); for (const r of readLines(path.join(STATE, 'transcripts.jsonl'))) if (r.session && r.dir) all.set(r.session, r); return [...all.values()]; };
const ofSession = (session) => { const r = conversations().find((x) => x.session === session); return r ? path.join(r.dir, `${r.session}.jsonl`) : ''; };
// The step is in the record of exactly one running conversation, of tier 1 or of one mind.
function recorded(use) {
  if (!use) return null;
  const hits = [];
  for (const r of conversations()) {
    const transcript = path.join(r.dir, `${r.session}.jsonl`);
    if (follow(transcript).byCall.has(use)) hits.push({ id: '', role: '', session: r.session, transcript, cwd: ROOT });
    const dir = path.join(transcript.replace(/\.jsonl$/, ''), 'subagents'); let files = []; try { files = fs.readdirSync(dir); } catch { /* nobody yet */ }
    for (const f of files) { const id = /^agent-(.+)\.jsonl$/.exec(f)?.[1]; if (id && follow(path.join(dir, f)).byCall.has(use)) hits.push({ id, role: agentMeta(transcript, id)?.agentType || '', session: r.session, transcript, cwd: ROOT }); }
  }
  return hits.length === 1 ? hits[0] : null;
}
// The same for a call through the tool, where the event before it went to another process than the call itself.
// After a condensing or a restart that event may be gone: then the hooks' record of the running conversation still names who asked.
export function asking(use, had = {}) {
  if (had.transcript) return had;
  if (!isOff() && use) {
    const pass = redeem(within(DIR, () => true).flatMap((d) => within(d, (f) => f === `step.${sha(use)}`)));
    if (pass?.transcript) return pass;
    const found = recorded(use); if (found) return found;
    if (pass) had = { ...had, ...pass };
  }
  const session = had.session || '', transcript = session ? ofSession(session) : '';
  return transcript ? { id: had.id || '', role: had.role || '', session, transcript, cwd: had.cwd || '' } : {};
}
