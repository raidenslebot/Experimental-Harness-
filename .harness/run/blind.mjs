// What happens to an event that nobody could look at, because the harness itself failed or took too long. Whatever could
// change something is refused then, or a fault in the harness would open every door it guards. Looking around and the
// harness's own commands, which say what is wrong and mend it, go on, and nothing ever holds up the human. This file needs
// nothing else, so that it still works then.
// Tools that only look, keep a list or hand something over. All others could change something, also ones nobody knows yet.
export const LOOKS = 'Read|Grep|Glob|LS|LSP|NotebookRead|WebFetch|WebSearch|Skill|ToolSearch|TodoRead|TodoWrite|TaskGet|TaskList|TaskCreate|TaskUpdate|TaskOutput|BashOutput|ListMcpResourcesTool|ReadMcpResourceTool|AskUserQuestion|EnterPlanMode|ExitPlanMode|SubagentHandback|mcp__h__h';
const looks = new RegExp(`^(?:${LOOKS})$`), OWN = /^\s*node(?:\.exe)?\s+(?:"[^"$`]*[\\/]?\.harness[\\/]h\.mjs"|'?[^\s"';&|<>`$]*\.harness[\\/]h\.mjs'?)(?:\s[^;&|<>`$\n]*)?$/;
const input = (i) => { const v = i.tool_input; if (typeof v !== 'string') return v || {}; try { return JSON.parse(v) || {}; } catch { return {}; } };
// PowerShell runs what stands in brackets, also behind a program's name.
const own = (c) => OWN.test(c) && !/[()]/.test(c.replace(/'[^']*'|"[^"]*"/g, ''));
// Whether this step could change something. i: the event as the app sends it.
export const acts = (i) => i.hook_event_name === 'PreToolUse' && !looks.test(i.tool_name || '') && !own(String(input(i).command || ''));
const first = (error) => String(error?.message || error).split('\n')[0];
export const unchecked = (what, error) => `This could not be checked, because ${what} failed: ${first(error)}. So it does not run. Find out why (node .harness/h.mjs doctor), mend it, and try again. Reading goes on as usual. Only the human switches the harness off, by writing "harness off" in the chat.`;
// The answer to such an event, in the app's words.
export function blind(i, error) {
  if (acts(i)) return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: unchecked('the harness', error) } };
  return i.hook_event_name === 'UserPromptSubmit' ? { systemMessage: `The harness failed: ${first(error)}. Your message goes through, but nothing that could change something runs here until it works again. To go on without it, write: harness off` } : {};
}
