// What happens to an event that nobody could look at, because the harness itself failed or took too long. Whatever could
// change something is refused then, or a fault in the harness would open every door it guards. Looking around and the
// harness's own commands, which say what is wrong and mend it, go on. This file needs nothing else, so that it still works then.
const LOOKS = /^(?:Read|Grep|Glob|LS|NotebookRead|WebFetch|WebSearch|Skill|ToolSearch|Todo\w+|Task(?:Get|List|Create|Update|Output)|AskUserQuestion|\w*PlanMode|mcp__h__h)$/;
const OWN = /^\s*node(?:\.exe)?\s+(?:"[^"$`]*[\\/]?\.harness[\\/]h\.mjs"|'?[^\s"';&|<>`$]*\.harness[\\/]h\.mjs'?)(?:\s[^;&|<>`$\n]*)?$/;
const input = (i) => { const v = i.tool_input; if (typeof v !== 'string') return v || {}; try { return JSON.parse(v) || {}; } catch { return {}; } };
// Whether this step could change something. i: the event as the app sends it.
export const acts = (i) => i.hook_event_name === 'PreToolUse' && !LOOKS.test(i.tool_name || '') && !OWN.test(String(input(i).command || ''));
export const unchecked = (what, error) => `This could not be checked, because ${what} failed: ${String(error?.message || error).split('\n')[0]}. So it does not run. Find out why (node .harness/h.mjs doctor), mend it, and try again. Reading goes on as usual. Only the human switches the harness off, by writing "harness off" in the chat.`;
// The answer to such an event, in the app's words.
export const blind = (i, error) => (acts(i) ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: unchecked('the harness', error) } } : {});
