// Everything the app reads is written from here: settings, roles, skills, the orders of tier 1, the running process and the
// mods. Nobody edits those by hand, so a new version, a new value or a new project never leaves old pieces behind.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, human } from '../core/config.mjs';
import { APP, CODE, isInside, read, readJson, ROOT, sha, STATE, write, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';

export const SETTINGS = path.join(APP, 'settings.json');
const DONE = path.join(STATE, 'generated.json'), SOURCE = path.join(CODE, 'host');
const FIELDS = ['session_id', 'transcript_path', 'cwd', 'hook_event_name', 'tool_name', 'tool_use_id', 'agent_id', 'agent_type', 'permission_mode', 'source', 'reason', 'last_assistant_message', 'stop_hook_active', 'prompt_id', 'agent_transcript_path', 'error', 'error_details', 'is_interrupt', 'trigger', 'tool_input', 'tool_response'];
const through = { type: 'mcp_tool', server: 'h', tool: 'event', input: Object.fromEntries(FIELDS.map((f) => [f, `\${${f}}`])), timeout: 60 };
// At its start and with the human's message a conversation gets an answer even where the running process isn't there yet.
const fresh = { type: 'command', command: 'node .harness/h.mjs hook', timeout: 60 };
const EVENTS = { SessionStart: fresh, UserPromptSubmit: fresh, PreToolUse: through, PostToolUse: through, PostToolUseFailure: through, SubagentStart: through, SubagentStop: through, Stop: through, Interrupt: through, StopFailure: through, PreCompact: through };
export const isOurs = (h) => /harness[\\/]+(?:hook\.mjs|h\.mjs)|"server":"h"/.test(JSON.stringify(h));

const merge = (a, b) => { if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b.filter((x) => !a.some((y) => JSON.stringify(y) === JSON.stringify(x)))]; if (a && b && typeof a === 'object' && typeof b === 'object') { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = k in o ? merge(o[k], v) : v; return o; } return a === undefined ? b : a; };
export function settings() {
  const c = config(), s = {
    outputStyle: 'harness', enableAllProjectMcpServers: true, enabledMcpjsonServers: ['h'],
    permissions: { allow: ['mcp__h__h'], ...(c.off.length ? { deny: c.off } : {}) },
    attribution: { commit: '', pr: '' }, idleCompaction: false, cleanupPeriodDays: 3650,
    env: { CLAUDE_CODE_FORK_SUBAGENT: '1', CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: '3' },
    hooks: Object.fromEntries(Object.entries(EVENTS).map(([e, h]) => [e, [{ hooks: [h] }]])),
  };
  const main = value('compact.main'), chars = value('shell.chars');
  if (main !== null) {
    s.autoCompactWindow = main;
    // An entry per seat in the person's own settings would win over the plain key, so the same ones get one here.
    const user = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), {});
    for (const m of Object.keys(user.modelSettings || {})) if (user.modelSettings[m]?.autoCompactWindow) s.modelSettings = { ...s.modelSettings, [m]: { autoCompactWindow: main } };
  }
  if (chars !== null) s.bashOutputMaxChars = chars;
  return merge(c.settings || {}, s);
}
// What the project set itself stays; what the harness wrote last time is taken out first, so nothing old is left behind.
export function mergeSettings(own, ours, before = {}) {
  const base = structuredClone(own);
  for (const [k, v] of Object.entries(before)) if (k !== 'hooks' && JSON.stringify(base[k]) === JSON.stringify(v)) delete base[k];
  for (const k of ['autoCompactWindow', 'bashOutputMaxChars', 'outputStyle']) if (k in ours) delete base[k];
  const out = merge({ ...base, hooks: undefined }, { ...ours, hooks: undefined }), hooks = {};
  for (const [event, groups] of Object.entries(own.hooks || {})) { const keep = groups.map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length); if (keep.length) hooks[event] = keep; }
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
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(dir, path.join(f.parentPath, f.name))) : []);
export function wanted() {
  const out = new Map(), c = config();
  for (const f of files(path.join(SOURCE, 'roles'))) out.set(`agents/${f}`, role(path.basename(f, '.md'), read(path.join(SOURCE, 'roles', f))));
  for (const f of files(path.join(SOURCE, 'skills'))) out.set(`skills/${f.replaceAll('\\', '/')}`, read(path.join(SOURCE, 'skills', f)));
  for (const mod of ['force', 'panel']) for (const f of files(path.join(SOURCE, mod))) out.set(`skills/harness-${mod}/${f.replaceAll('\\', '/')}`, read(path.join(SOURCE, mod, f)));
  const own = c.orders.main ? `\n## Here\n${c.orders.main}\n` : '';
  out.set('output-styles/harness.md', `${read(path.join(SOURCE, 'style.md')).trimEnd().replaceAll('{human}', human())}\n${own}`);
  return out;
}
export function generate({ onlyIfChanged } = {}) {
  const want = wanted(), ours = settings(), last = readJson(DONE, { files: {}, settings: {} }), mark = sha(JSON.stringify([...want]) + JSON.stringify(ours));
  if (onlyIfChanged && last.mark === mark && fs.existsSync(SETTINGS)) return '';
  const changed = [], left = [];
  for (const [f, text] of want) {
    const to = path.join(APP, f), there = read(to);
    if (there === text) continue;
    // A file of the same name that the project made itself is not ours to overwrite.
    if (there !== null && !(f in last.files) && !/harness/i.test(f) && !process.env.HARNESS_FORCE) { left.push(f); continue; }
    write(to, text); changed.push(f);
  }
  for (const f of Object.keys(last.files)) if (!want.has(f) && isInside(path.join(APP, f), APP)) fs.rmSync(path.join(APP, f), { force: true });
  writeJson(SETTINGS, mergeSettings(readJson(SETTINGS, {}), ours, last.settings));
  const mcp = path.join(ROOT, '.mcp.json'), m = readJson(mcp, {});
  writeJson(mcp, { ...m, mcpServers: { ...m.mcpServers, h: { type: 'stdio', command: 'node', args: ['.harness/h.mjs', 'serve'], alwaysLoad: true } } });
  writeJson(DONE, { mark, files: Object.fromEntries([...want].filter(([f]) => !left.includes(f)).map(([f, t]) => [f, sha(t)])), settings: { ...ours, hooks: undefined } });
  return `Written for the app: settings, ${want.size - left.length} files${changed.length ? ` (${changed.length} new or changed)` : ''}. New minds use them at once, this conversation from its next start.${left.length ? ` Left alone, because the project has its own: ${left.join(', ')}` : ''}`;
}
