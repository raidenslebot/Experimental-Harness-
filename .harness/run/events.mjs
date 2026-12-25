// What happens at which moment. Each event passes its systems in this order: the first refusal or question wins, notes add
// up. A mistake in here is logged and shown once, and the event goes on, except in the force, which then refuses.
import { count } from '../lead/meter.mjs';
import { within } from '../core/call.mjs';
import { now } from '../core/util.mjs';
import { adapters } from '../know/index.mjs';
import { asked, isOff } from '../off.mjs';
import { isGuest, welcome } from '../lead/leader.mjs';
import { acts, unchecked } from './blind.mjs';
import { answer, understand } from './host.mjs';
import { logError, once } from './memo.mjs';
import { met } from './open.mjs';

const ORDER = {
  SessionStart: ['human.start', 'minds.start', 'work.start', 'seats.news'],
  UserPromptSubmit: ['seats.said', 'pause.said', 'takeover.said', 'human.said', 'eyes.said', 'minds.said', 'pace.said', 'seats.news'],
  PreToolUse: ['human.first', 'force.before', 'eyes.before', 'pace.before', 'minds.before', 'reads.before', 'work.before', 'minds.first', 'programs.before', 'pulse.before'],
  PostToolUse: ['minds.after', 'work.after', 'human.after', 'pace.after', 'seats.news'],
  PostToolUseFailure: ['minds.failed', 'work.failed'],
  SubagentStart: ['minds.born'],
  SubagentStop: ['minds.genuine', 'eyes.judged', 'human.judged', 'seats.below', 'minds.report'],
  Stop: ['takeover.stop', 'human.stop', 'work.stop', 'force.stop', 'answer.check', 'human.answered'],
  Interrupt: ['human.interrupt', 'pause.interrupt', 'seats.interrupt'],
  StopFailure: ['pace.limit', 'minds.cutOff'],
  PreCompact: ['human.condense', 'minds.condense', 'work.condense'],
  // The same moments in the process of a mind that DeepSeek answers (core/seats.mjs).
  SeatStart: ['minds.seated'],
  SeatFailed: ['minds.stumbled'],
};
const loaded = new Map();
// The project's own part in an event comes after the harness's, by the same rules.
const OWN = { SessionStart: 'start', UserPromptSubmit: 'said', PreToolUse: 'before', PostToolUse: 'after', Stop: 'stop' };
const system = async (name) => { if (!loaded.has(name)) loaded.set(name, await import(`./systems/${name}.mjs`)); return loaded.get(name); };

// The steps that keep damage away. When one of them fails, whatever could change something waits; looking around goes on, and
// so do the harness's own commands, which say what is wrong and mend it.
const PACING = /^(?:human|pace|pause|minds|reads|programs|seats|pulse)\./,guards = (step, e) => !PACING.test(step) || (step === 'minds.before' && e.tool === 'Agent');
// What was stopped, asked or sent back, by whom and why, written down where it happens: the panel and h improve read it.
const line = (t) => String(t || '').split('\n').find((l) => l.trim())?.slice(0, 300) || '';
const evidence = (e, step, r) => ({ by: step, event: e.name, session: e.session_id, who: e.agent_id || 'tier 1', role: e.role || 'tier 1', tool: e.tool, on: line(e.args.file_path || e.args.command || e.args.q || e.args.to || e.args.description || e.args.task_id || ''), why: line(r.deny || r.block || r.ask) });
export async function handle(input) {
  const e = understand(input);
  // "plain" minds run without the harness, so that both ways can be compared in one conversation.
  if (e.role === 'plain' || process.env.HARNESS_OFF || isOff() || !ORDER[e.name]) return null;
  // Every condensing is counted, for the mind that had it: h stats and h doctor read the count (lead/condensing.mjs).
  if (e.name === 'PreCompact') count('condensed', { mind: e.main ? 'tier 1' : e.agent_id, s: e.session_id });
  // Beside the conversation that leads, only the guards look at what a conversation does.
  const guest = isGuest(e); if (guest && e.name !== 'PreToolUse') return welcome(e);
  // The switches answer for themselves; there is nothing in them to record or to review.
  if (e.name === 'UserPromptSubmit' && asked(e.prompt)) return null;
  return within(e.caller, async () => {
    // Before anything else: how this conversation can be reached from now on.
    if (e.main && /^(?:SessionStart|UserPromptSubmit)$/.test(e.name)) try { if (met(e)) (await import('../grow/host.mjs')).generate(); } catch (error) { logError(error, 'open conversations'); }
    let result = null, system_ = '';
    // What a program reads never reaches the mind, so nothing has to be kept short there.
    const steps = ORDER[e.name].filter((s) => (!guest || !PACING.test(s)) && !(e.program && s === 'reads.before')).map((s) => { const [file, fn] = s.split('.'); return { step: s, file, run: async () => (await system(file))[fn](e) }; });
    if (OWN[e.name]) try { for (const a of await adapters()) if (a.events?.[OWN[e.name]]) steps.push({ step: `${a.name}.${OWN[e.name]}`, file: a.name, run: () => a.events[OWN[e.name]](e) }); } catch (error) { logError(error, `${e.name} adapters`); if (!e.own && acts(e)) return answer(e, { deny: unchecked('the adapters', error) }); }
    for (const { step, file, run } of steps) {
      try {
        const r = await run();
        if (!r) continue;
        if (r.note) e.notes.push(r.note);
        if (r.system) system_ = system_ ? `${system_}\n${r.system}` : r.system;
        if (r.deny || r.block) { count(r.kind || 'denied', evidence(e, step, r)); result = r; break; }
        if (r.ask && !result?.ask) { count('asked', evidence(e, step, r)); result = { ...result, ...r }; }
        if (r.input || r.output) result = { ...result, ...r };
        if (r.end) break;
      } catch (error) {
        logError(error, `${e.name} ${step}`);
        if (e.name === 'PreToolUse' && (file === 'force' || (guards(step, e) && !e.own && acts(e)))) { result = { deny: unchecked(step, error) }; break; }
        // Nothing can be logged then, so this is the only place where the human learns of it: once an hour.
        if (/^(?:ENOSPC|EDQUOT)$/.test(error?.code)) { if (once(e.session_id || 'none', `disk full ${now().slice(0, 13)}`, true)) system_ = 'This disk is full, so the harness can write nothing down: no message, no review, no attempt. It reads your messages from the chat\'s own record once there is room again.'; } else if (once(e.session_id || 'none', `error ${step} ${String(error?.message || error)}`, true)) system_ = `The harness hit an error in ${step} and let this pass unchecked: ${error?.message || error}. Details: h doctor`;
      }
    }
    // Nobody had anything against it: the mind starts, or hears the message, in its own process, and the app's step ends here.
    if (e.elsewhere && !result?.deny) try { result = result?.ask ? { deny: `The human has to allow this first: ${result.ask}` } : { deny: await e.elsewhere(), done: true }; } catch (error) { logError(error, `${e.name} elsewhere`); result = { deny: `Nobody could be started on DeepSeek: ${error?.message || error}` }; }
    // What was given out for a step that does not run after all comes back.
    if (result?.deny && !result.done) for (const undo of e.undo) try { undo(); } catch (error) { logError(error, `${e.name} undo`); }
    return answer(e, system_ ? { ...result, system: [system_, result?.system].filter((x, i, a) => x && a.indexOf(x) === i).join('\n') } : result);
  });
}
