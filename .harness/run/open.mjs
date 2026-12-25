// A conversation that was already open when the harness came has no running process to ask: the app reads .mcp.json only at
// its start. Hooks it does pick up while it runs. So as long as such a conversation is at work, every event goes through a
// command, which any conversation can start; once the last of them was opened again, the running process answers alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJson, ROOT, STATE, writeJson } from '../core/util.mjs';

const FILE = path.join(STATE, 'open.json'), DAY = 864e5;
const load = () => ({ served: {}, open: {}, ...readJson(FILE, {}) });
// A moment ahead of the clock was noted while the clock was wrong. It counts by its distance, or it would hold for years.
const within = (t, ms) => Math.abs(Date.now() - t) < ms;
const recent = (l) => Object.fromEntries(Object.entries(l).filter(([, t]) => within(t, 30 * DAY)));
// Silent for a day: it is probably closed. If it speaks again, it is back at once, because its messages always arrive.
export const anyOpen = () => Object.values(load().open).some((t) => within(t, DAY));
// Whether this conversation began under the harness, so that everything the harness brings along is there for it.
export const served = (id) => !!load().served[id];
// Whether the harness ever heard of it.
export const known = (id) => { const s = load(); return !!(s.served[id] || s.open[id]); };
// The app needs a moment to pick up new hooks, and in that moment nothing is guarded. So where conversations were held before
// the harness, commands come first, and the first message finds everybody at their post.
export function arrive() {
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects', path.resolve(ROOT).replace(/[^A-Za-z0-9]/g, '-'));
  let some = false; try { some = fs.readdirSync(dir).some((f) => f.endsWith('.jsonl')); } catch { /* nobody was here */ }
  if (some) { const s = load(); s.open['before the harness'] = Date.now(); writeJson(FILE, s); }
}
export function met(e) {
  const id = e.session_id, s = load(), was = anyOpen(); if (!id) return false;
  if (e.name === 'SessionStart') {
    if (/^(?:startup|resume)$/.test(e.source || '')) { s.served[id] = Date.now(); delete s.open[id]; }
    // After /clear the same process goes on under a new name.
    else if (!s.served[id] && !s.open[id]) (was ? s.open : s.served)[id] = Date.now();
    else return false;
  } else if (s.served[id]) return false; else { s.open[id] = Date.now(); delete s.open['before the harness']; }
  writeJson(FILE, { served: recent(s.served), open: recent(s.open) });
  return was !== anyOpen();
}
