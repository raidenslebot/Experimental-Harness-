// Claude at effort max is for the design phase only: node effort.mjs [--watch] [--dry]
// A helper on Claude at max goes on at high once it writes source files, or when its cost jumps. Its work never stops, and
// its cache stays. Whoever leads can set max again for a new design; the count then begins anew.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { open } from './spend.mjs';

export const LIMITS = { sources: 2, minutes: 10, inMinutes: 1, total: 2 };
const SOURCE = /\.(?:[cm]?[jt]sx?|wgsl|css|toml|cs|py|xml|svg|html)$/i;
const LOG = path.join(os.homedir(), '.config', 'opencode', 'harness-effort.jsonl');
const since = () => { const m = new Map(); try { for (const l of fs.readFileSync(LOG, 'utf8').split('\n')) if (l) { const e = JSON.parse(l); m.set(e.id, e.at); } } catch { /* nobody was switched yet */ } return m; };

export function judge({ sources, recent, total }, limits = LIMITS) {
  if (sources >= limits.sources) return `the design is done: ${sources} source files written`;
  if (recent >= limits.inMinutes) return `$${recent.toFixed(2)} in ${limits.minutes} minutes`;
  if (total >= limits.total) return `$${total.toFixed(2)} at max`;
  return '';
}
export function atMax(db, from = new Map(), now = Date.now()) {
  const out = [];
  for (const s of db.prepare('select id, title, model, parent_id from session_v2 where time_updated > ?').all(now - 36e5)) {
    let m = {}; try { m = JSON.parse(s.model || '{}'); } catch { /* unknown model */ }
    // The conversation the human talks to keeps the effort they gave it.
    if (!s.parent_id || m.providerID !== 'anthropic' || m.variant !== 'max') continue;
    const start = from.get(s.id) || 0; let total = 0, recent = 0, steps = 0; const files = new Set();
    for (const x of db.prepare("select time_created t, data from session_message where session_id = ? and type = 'assistant' and time_created >= ?").all(s.id, start)) { const c = Number(JSON.parse(x.data).cost) || 0; total += c; steps += 1; if (x.t > now - LIMITS.minutes * 6e4) recent += c; }
    for (const x of db.prepare("select data from session_part where session_id = ? and type = 'tool' and time_created >= ?").all(s.id, start)) { const d = JSON.parse(x.data), f = d.state?.input?.path; if (['write', 'edit'].includes(d.name) && f && SOURCE.test(f)) files.add(f); }
    out.push({ id: s.id, title: s.title, model: m, total, recent, steps, sources: files.size });
  }
  return out;
}
function program() {
  const root = path.join(process.env.APPDATA || '', 'rune-opencode.stable', 'cli');
  try { return fs.readdirSync(root).map((d) => path.join(root, d, 'opencode-cli.exe')).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || 'opencode'; } catch { return 'opencode'; }
}
export function lower(x, why) {
  const r = spawnSync(program(), ['api', 'post', `/api/session/${x.id}/model`, '--data', JSON.stringify({ model: { ...x.model, variant: 'high' } })], { encoding: 'utf8', windowsHide: true });
  if (r.status) return `could not switch ${x.title}: ${(r.stderr || r.stdout).slice(0, 200)}`;
  fs.appendFileSync(LOG, `${JSON.stringify({ at: Date.now(), id: x.id, title: x.title, from: 'max', to: 'high', why, total: x.total })}\n`);
  return `${x.title}: max -> high, ${why}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const db = open(), stay = process.argv.includes('--watch'), dry = process.argv.includes('--dry');
  do {
    try {
      for (const x of atMax(db, since())) { const why = judge(x); if (dry) console.log(`${x.title}: $${x.total.toFixed(2)} in ${x.steps} steps, $${x.recent.toFixed(2)} in ${LIMITS.minutes} minutes, ${x.sources} source files -> ${why || 'stays at max'}`); else if (why) console.log(new Date().toLocaleTimeString('en-GB'), lower(x, why)); }
    } catch (e) { console.log(new Date().toLocaleTimeString('en-GB'), e?.message || e); }
    if (stay) await pause(20000);
  } while (stay);
}
