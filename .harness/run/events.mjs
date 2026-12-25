// What happens at which moment. Each event passes its systems in this order: the first refusal or question wins, notes add
// up. A mistake in here is logged and shown once, and the event goes on, except in the force, which then refuses.
import { count } from '../lead/meter.mjs';
import { within } from '../core/call.mjs';
import { answer, understand } from './host.mjs';
import { logError, once } from './memo.mjs';

const ORDER = {
  SessionStart: ['human.start', 'minds.start', 'work.start'],
  UserPromptSubmit: ['takeover.said', 'human.said', 'minds.said', 'power.said'],
  PreToolUse: ['human.first', 'force.before', 'power.before', 'minds.before', 'reads.before', 'work.before', 'minds.first'],
  PostToolUse: ['work.after', 'human.after', 'power.after'],
  PostToolUseFailure: ['work.failed'],
  SubagentStart: ['minds.born'],
  SubagentStop: ['human.judged', 'minds.report'],
  Stop: ['takeover.stop', 'human.stop', 'work.stop', 'force.stop', 'human.answered'],
  Interrupt: ['human.interrupt'],
  StopFailure: ['power.limit'],
  PreCompact: ['minds.condense', 'work.condense'],
};
const loaded = new Map();
const system = async (name) => { if (!loaded.has(name)) loaded.set(name, await import(`./systems/${name}.mjs`)); return loaded.get(name); };

export async function handle(input) {
  const e = understand(input);
  // "plain" minds run without the harness, so that both ways can be compared in one conversation.
  if (e.role === 'plain' || process.env.HARNESS_OFF || !ORDER[e.name]) return null;
  return within(e.caller, async () => {
    let result = null, system_ = '';
    for (const step of ORDER[e.name]) {
      const [file, fn] = step.split('.');
      try {
        const r = await (await system(file))[fn](e);
        if (!r) continue;
        if (r.note) e.notes.push(r.note);
        if (r.system) system_ = system_ ? `${system_}\n${r.system}` : r.system;
        if (r.deny || r.block) { count(r.kind || 'denied'); result = r; break; }
        if (r.ask && !result?.ask) { count('asked'); result = { ...result, ...r }; }
        if (r.input || r.output) result = { ...result, ...r };
        if (r.end) break;
      } catch (error) {
        logError(error, `${e.name} ${step}`);
        if (file === 'force' && e.name === 'PreToolUse') { result = { deny: `The guard over living minds failed (${error?.message || error}), so this step does not run. h doctor says what is wrong.` }; break; }
        if (once(e.session_id || 'none', `error ${step} ${String(error?.message || error)}`)) system_ = `The harness hit an error in ${step} and let this pass unchecked: ${error?.message || error}. Details: h doctor`;
      }
    }
    return answer(e, system_ ? { ...result, system: [system_, result?.system].filter((x, i, a) => x && a.indexOf(x) === i).join('\n') } : result);
  });
}
