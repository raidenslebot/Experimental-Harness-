// Everything the app reads is written from here: settings, roles, skills, the orders of tier 1, the running process and the
// mods. Nobody edits those by hand, so a new version, a new value or a new project never leaves old pieces behind.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, human } from '../core/config.mjs';
import { APP, CODE, isInside, read, readJson, readSure, ROOT, sha, STATE, write, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { lines } from '../human/voice.mjs';
import { isOff } from '../off.mjs';
import { LOOKS } from '../run/blind.mjs';
import { anyOpen, arrive } from '../run/open.mjs';

export const SETTINGS = path.join(APP, 'settings.json');
// Written by h light off: the light mode is then taken out of the app and not written again until h light on.
export const LIGHT_OFF = path.join(STATE, 'light.off');
const DONE = path.join(STATE, 'generated.json'), SOURCE = path.join(CODE, 'host');
const FIELDS = ['session_id', 'transcript_path', 'cwd', 'hook_event_name', 'tool_name', 'tool_use_id', 'agent_id', 'agent_type', 'permission_mode', 'source', 'reason', 'last_assistant_message', 'stop_hook_active', 'prompt_id', 'agent_transcript_path', 'error', 'error_details', 'is_interrupt', 'trigger', 'tool_input', 'tool_response', 'background_tasks'];
const through = { type: 'mcp_tool', server: 'h', tool: 'event', input: Object.fromEntries(FIELDS.map((f) => [f, `\${${f}}`])), timeout: 60 };
// At its start and with the human's message a conversation gets an answer even where the running process isn't there yet. The
// app starts it in whatever folder tier 1 stands in just then, so the path is whole; and no shell has to start in between.
const fresh = { type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.harness/h.mjs', 'hook'], timeout: 60 };
// Heard even while the harness is off: "harness on", "harness off" and "harness working" in the human's message.
const switches = { type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.harness/off.mjs', 'said'], timeout: 70 };
// The app lets a step pass when the running process is gone. So whatever could change something, end somebody's work or start
// somebody is looked at by a process of its own, and its failure is a refusal (run/blind.mjs).
const guarded = (usual) => [{ matcher: LOOKS, hooks: [usual] }, { matcher: `^(?!(?:${LOOKS})$).*`, hooks: [{ ...fresh, onFailure: 'block' }] }];
// Beside the steps that start or call somebody: the process of a mind that DeepSeek answers, for as long as it works. And beside
// tier 1 while it rests: whoever brings their reports, and wakes it. Both hold nothing up and end at once where nobody is there.
const WEEK = 604800, beside = (what, more) => ({ ...fresh, args: [fresh.args[0], what], async: true, ...more, timeout: WEEK });
const EVENTS = { SessionStart: fresh, UserPromptSubmit: fresh, PreToolUse: through, PostToolUse: through, PostToolUseFailure: through, SubagentStart: through, SubagentStop: through, Stop: through, Interrupt: through, StopFailure: through, PreCompact: through };
// Also the ones a project adds through its project.json: whatever runs from .harness is written anew each time.
export const isOurs = (h) => /\.harness[\\/]|harness[\\/]+(?:hook|h)\.mjs|"server":"h"/.test(JSON.stringify(h));

const merge = (a, b) => { if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b.filter((x) => !a.some((y) => JSON.stringify(y) === JSON.stringify(x)))]; if (a && b && typeof a === 'object' && typeof b === 'object') { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = k in o ? merge(o[k], v) : v; return o; } return a === undefined ? b : a; };
export function settings() {
  const c = config(), open = anyOpen(), s = {
    outputStyle: 'harness', enableAllProjectMcpServers: true, enabledMcpjsonServers: ['h'],
    permissions: { allow: ['mcp__h__h'], ...(c.off.length ? { deny: c.off } : {}) },
    attribution: { commit: '', pr: '' }, idleCompaction: false, cleanupPeriodDays: 3650,
    env: { CLAUDE_CODE_FORK_SUBAGENT: '1', CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: '3' },
    hooks: Object.fromEntries(Object.entries(EVENTS).map(([e, h]) => { const usual = open ? fresh : h; return [e, e === 'PreToolUse' ? guarded(usual) : [{ hooks: [usual] }]]; })),
  };
  s.hooks.UserPromptSubmit.push({ hooks: [switches] });
  s.hooks.PreToolUse.push({ matcher: '^(?:Agent|SendMessage)$', hooks: [beside('seat')] });
  s.hooks.Stop.push({ hooks: [beside('letters', { asyncRewake: true })] });
  const main = value('compact.main'), idle = value('compact.idle'), chars = value('shell.chars');
  // Condensed while it is still warm: after an hour the whole conversation would have to be taken in again.
  if (idle) { s.idleCompaction = true; s.env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS = String(idle); }
  if (main !== null) {
    s.autoCompactEnabled = true; s.autoCompactWindow = main;
    // An entry per seat in the person's own settings would win over the plain key, so the same ones get one here.
    const user = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), {});
    for (const m of Object.keys(user.modelSettings || {})) if (user.modelSettings[m]?.autoCompactWindow) s.modelSettings = { ...s.modelSettings, [m]: { autoCompactWindow: main } };
  }
  if (chars !== null) s.bashOutputMaxChars = chars;
  return merge(c.settings || {}, s);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// What a has and b doesn't have, down to single entries of a list; undefined when nothing is left.
export function without(a, b) {
  if (Array.isArray(a)) { const out = Array.isArray(b) ? a.filter((x) => !b.some((y) => same(x, y))) : a; return out.length ? out : undefined; }
  if (a && typeof a === 'object') { const out = {}; for (const [k, v] of Object.entries(a)) { const d = without(v, b?.[k]); if (d !== undefined) out[k] = d; } return Object.keys(out).length ? out : undefined; }
  return same(a, b) ? undefined : a;
}
// These are always the harness's, because it can't lead without them.
const LEADS = ['autoCompactEnabled', 'autoCompactWindow', 'idleCompaction', 'bashOutputMaxChars', 'outputStyle'];
const noHooks = (s) => { const { hooks, ...rest } = s; return rest; };
// The project's own settings alone: what the harness added last time is taken out first, so nothing old is left behind.
export const ownSettings = (there, added = {}) => { const base = without(noHooks(there), added) || {}; for (const k of LEADS) delete base[k]; return base; };
export function mergeSettings(there, ours, added = {}) {
  const base = ownSettings(there, added), out = merge(base, noHooks(ours)), hooks = {};
  for (const [event, groups] of Object.entries(there.hooks || {})) { const keep = groups.map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length); if (keep.length) hooks[event] = keep; }
  for (const [event, groups] of Object.entries(ours.hooks || {})) hooks[event] = [...(hooks[event] || []), ...groups];
  out.hooks = hooks; return out;
}
// A role as tier 1 decided it: who sits there, how hard they think, when their memory is condensed, how long it stays warm.
export function role(name, text) {
  const set = (t, key, v) => { if (v === null || v === undefined || v === '') return t; const re = new RegExp(`^${key}:.*$`, 'm'); return re.test(t) ? t.replace(re, `${key}: ${v}`) : t.replace(/^---\r?\n/, (x) => `${x}${key}: ${v}\n`); };
  let t = text;
  t = set(t, 'model', value(`seat.${name}`)); t = set(t, 'effort', value(`effort.${name}`)); t = set(t, 'autoCompactWindow', value(`compact.${name}`));
  const ttl = value(`cache.${name}`); if (ttl) t = set(t, 'experimental', `{ cacheTtl: ${ttl} }`);
  return t;
}
// What the mod inside the app needs to know: it can read files there, but not run the harness's code.
export const forTheForce = () => ({ tools: Object.fromEntries(files(path.join(SOURCE, 'tools')).map((f) => [path.basename(f, '.md'), read(path.join(SOURCE, 'tools', f)).trim().replaceAll('the human', human())])), later: config().later, budget: Object.fromEntries(['worker', 'scout', 'manager', 'artist', 'dreamer'].map((r) => [r, value(`budget.${r}`)]).filter(([, v]) => v)), skill: value('skills.line'), steps: value('voice.steps'), lines: lines().filter((l) => l.for.includes('human')).map((l) => l.text) });
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(dir, path.join(f.parentPath, f.name))) : []);
export function wanted() {
  const out = new Map(), c = config();
  for (const f of files(path.join(SOURCE, 'roles'))) out.set(`agents/${f}`, role(path.basename(f, '.md'), read(path.join(SOURCE, 'roles', f))));
  for (const f of files(path.join(SOURCE, 'skills'))) out.set(`skills/${f.replaceAll('\\', '/')}`, read(path.join(SOURCE, 'skills', f)));
  for (const mod of ['force', 'panel', ...(fs.existsSync(LIGHT_OFF) ? [] : ['light'])]) for (const f of files(path.join(SOURCE, mod))) { const text = read(path.join(SOURCE, mod, f)); out.set(`skills/harness-${mod}/${f.replaceAll('\\', '/')}`, mod === 'force' ? text.replace('const SET = {} ', () => `const SET = ${JSON.stringify(forTheForce())} `) : text); }
  const own = c.orders.main ? `\n## Here\n${c.orders.main}\n` : '';
  out.set('output-styles/harness.md', `${read(path.join(SOURCE, 'style.md')).trimEnd().replace(/(?<=[.!?]\s)\{human\}/g, () => human().replace(/^./u, (x) => x.toUpperCase())).replaceAll('{human}', () => human())}\n${own}`);
  return out;
}
export function generate({ onlyIfChanged } = {}) {
  if (isOff()) return 'The harness is switched off, so nothing was written for the app. The human switches it on again: node .harness/off.mjs on';
  if (!fs.existsSync(DONE)) arrive();
  if (!fs.existsSync(LIGHT_OFF)) fs.mkdirSync(path.join(STATE, 'light', 'letters'), { recursive: true });
  const want = wanted(), ours = settings(), last = readSure(DONE, { files: {}, settings: {} }), mark = sha(JSON.stringify([...want]) + JSON.stringify(ours));
  if (onlyIfChanged && last.mark === mark && fs.existsSync(SETTINGS)) return '';
  const changed = [], left = [], kept = [];
  for (const [f, text] of want) {
    const to = path.join(APP, f), there = read(to);
    if (there === text) continue;
    // A file of the same name that the project made itself is not ours to overwrite.
    if (there !== null && !(f in last.files) && !/harness/i.test(f)) { left.push(f); continue; }
    // One of ours that somebody changed by hand is replaced, but what they wrote is kept.
    if (there !== null && f in last.files && sha(there) !== last.files[f]) { write(path.join(STATE, 'changed', f), there); kept.push(f); }
    write(to, text); changed.push(f);
  }
  for (const f of Object.keys(last.files)) if (!want.has(f) && isInside(path.join(APP, f), APP)) { fs.rmSync(path.join(APP, f), { force: true }); try { fs.rmdirSync(path.dirname(path.join(APP, f))); } catch { /* others live there */ } }
  const there = readJson(SETTINGS, {}), own = ownSettings(there, last.settings);
  writeJson(SETTINGS, mergeSettings(there, ours, last.settings));
  const mcp = path.join(ROOT, '.mcp.json'), m = readJson(mcp, {});
  writeJson(mcp, { ...m, mcpServers: { ...m.mcpServers, h: { type: 'stdio', command: 'node', args: ['.harness/h.mjs', 'serve'], alwaysLoad: true } } });
  writeJson(DONE, { mark, files: Object.fromEntries([...want].filter(([f]) => !left.includes(f)).map(([f, t]) => [f, sha(t)])), left, settings: without(noHooks(ours), own) || {} });
  return [`Written for the app: settings, ${want.size - left.length} files${changed.length ? ` (${changed.length} new or changed)` : ''}. New minds use them at once, this conversation from its next start.`,
    left.length ? `Left alone, because the project has its own: ${left.join(', ')}. Rename one of the two, or the harness lacks that part.` : '',
    kept.length ? `Changed by hand and written again: ${kept.join(', ')}. The change is kept in ${path.relative(ROOT, path.join(STATE, 'changed')).replaceAll('\\', '/')}; it belongs into .harness/host/.` : ''].filter(Boolean).join(' ');
}
export const leftAlone = () => readSure(DONE, {}).left || [];
