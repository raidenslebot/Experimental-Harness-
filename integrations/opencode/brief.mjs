// What /fixme starts with: the measured situation of this project, gathered by a program instead of by paid steps.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { open, spent } from './spend.mjs';

const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const git = (cwd, ...args) => { try { return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const cut = (s, n) => { const t = String(s ?? '').trim(); return t.length <= n ? t : `${t.slice(0, Math.ceil(n * 0.6))} [...] ${t.slice(-Math.floor(n * 0.35))}`; };
const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB');
const same = (a, b) => path.resolve(a || '.').toLowerCase() === path.resolve(b).toLowerCase();

export function brief(root, db = open(), now = Date.now()) {
  const out = [`# Measured at ${new Date(now).toLocaleString('sv-SE')} in ${root}`], home = path.join(root, '.harness');
  if (fs.existsSync(path.join(home, 'project.json'))) {
    let p = {}; try { p = JSON.parse(read(path.join(home, 'project.json'))); } catch { /* shown as unknown */ }
    const live = read(path.join(home, 'state', 'live', 'current')).trim(), ahead = live && git(root, 'rev-list', '--count', `${live}..HEAD`, '--', '.harness');
    out.push(`Project: ${p.name || 'unknown'}. Harness: ${p.harness || 'unknown'}. Parent: ${p.agnostic === true ? 'this is it' : p.agnostic || 'none'}.`);
    out.push(live ? `The harness answers from published version ${live}; ${ahead || 0} later commits are not live.` : 'The harness answers from its working files; nothing is published.');
    const state = read(path.join(home, 'ledger', 'NOW.md')); if (state) out.push(`## NOW.md, its beginning\n${cut(state, 1800)}`);
  } else out.push('This folder has no harness.');
  const changed = git(root, 'status', '--short').split('\n').filter(Boolean).length;
  out.push(`## Git\n${changed} changed paths not committed. Last commits:\n${git(root, 'log', '-5', '--date=format:%d %b %H:%M', '--pretty=%h %ad %s')}`);

  const sessions = db.prepare('select id, parent_id, title, agent, directory, cost, time_busy, time_idle, time_updated from session_v2 order by time_updated desc limit 200').all().filter((s) => same(s.directory, root));
  const ids = new Set(sessions.map((s) => s.id)), top = new Set(sessions.filter((s) => !s.parent_id).map((s) => s.id));
  out.push(`## Conversations here, newest first\n${sessions.slice(0, 10).map((s) => `${s.id} ${s.parent_id ? 'child ' : ''}${s.agent} "${s.title}" $${Number(s.cost || 0).toFixed(2)} ${(s.time_busy || 0) > (s.time_idle || 0) ? 'WORKING' : 'idle'}, last ${clock(s.time_updated)}`).join('\n') || 'none'}`);
  const said = db.prepare("select session_id, time_created, data from session_message where type = 'user' order by time_created desc limit 200").all().filter((m) => top.has(m.session_id)).slice(0, 14).reverse();
  out.push(`## What the human said last, word for word\n${said.map((m) => `[${clock(m.time_created)}] ${cut(JSON.parse(m.data).text, 900)}`).join('\n') || 'nothing recorded here'}`);
  const failed = db.prepare("select session_id, time_created, data from session_part where type = 'tool' and time_created >= ? order by time_created desc").all(now - 6 * 36e5).filter((r) => ids.has(r.session_id)).map((r) => ({ at: r.time_created, d: JSON.parse(r.data) })).filter((r) => r.d.state?.status === 'error');
  out.push(`## Failed tool calls, last 6 hours: ${failed.length}\n${failed.slice(0, 6).map((f) => `[${clock(f.at)}] ${f.d.name}: ${cut(JSON.stringify(f.d.state.error ?? f.d.state.content ?? ''), 220)}`).join('\n')}`);
  const s = spent(db, now - 864e5);
  out.push(`## Spent in OpenCode, last 24 hours: $${s.total.toFixed(2)}\n${s.models.map((m) => `${m.key} $${m.cost.toFixed(2)} in ${m.steps} steps`).join('\n')}`);
  return out.join('\n\n');
}

// Started through a linked folder, the path given and the real one differ.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try { console.log(brief(process.argv[2] || process.cwd())); } catch (e) { console.log(`The situation could not be gathered: ${e?.message || e}. Gather it yourself.`); }
}
