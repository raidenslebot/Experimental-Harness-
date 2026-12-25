// The standstill of the work. A project names one number once in project.json, "pulse": { "name", "target", and either
// "command" (a shell line whose output is the number, or one line per thing counted) or "files" (a glob, counted in the
// project, or in what git tracks when "committed" is true) }. The number is read every few minutes in a process of its own,
// so that no step waits for it. When it has not moved for more than 30 minutes while minds are at work, tier 1 is told at
// its next step: the number, since when, what has ended and nobody picked up, and the open requests that nobody at work
// serves. Said once per standstill, and again only after something changed or 30 minutes later. Nothing is blocked here.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from '../core/config.mjs';
import { events } from '../core/transcript.mjs';
import { agentFile, textOf } from '../core/transcript.mjs';
import { globRe, plural, readJson, readLines, ROOT, STATE, writeJson } from '../core/util.mjs';
import { known } from './minds.mjs';
import { openAsks } from '../human/score.mjs';

export const MIN = 6e4, EVERY = 3 * MIN, STILL = 30 * MIN, AGAIN = 30 * MIN, COUNT_TIMEOUT = 5000, WALK_LIMIT = 200000;
export const STATE_FILE = path.join(STATE, 'pulse.json'), SAMPLE_FILE = path.join(STATE, 'pulse-sample.json');
const SELF = fileURLToPath(import.meta.url);

// The setting as the project wrote it, or null when no number is named (then nothing is read or said).
export function pulseSetting(c = config().pulse) {
  if (!c || typeof c !== 'object' || typeof c.name !== 'string' || !c.name.trim()) return null;
  const s = { name: c.name.trim(), target: Number.isFinite(Number(c.target)) ? Number(c.target) : null };
  if (typeof c.command === 'string' && c.command.trim()) s.command = c.command.trim();
  else if (typeof c.files === 'string' && c.files.trim()) { s.files = c.files.trim(); s.committed = c.committed === true; } else return null;
  return s;
}

// One reading of the number. A command prints the number, or one line per thing counted; a failing or slow command reads as
// nothing (null), so that it can never say that the work stands still.
export function countOf(s, root = ROOT, timeout = COUNT_TIMEOUT) {
  if (s.command) {
    const r = spawnSync(s.command, { shell: true, cwd: root, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 2 ** 22 });
    if (r.error || r.status !== 0) return null;
    const out = String(r.stdout || '').trim();
    if (/^\d+$/.test(out)) return Number(out);
    return out.split(/\r?\n/).filter((l) => l.trim()).length;
  }
  if (s.committed) {
    const r = spawnSync('git', ['ls-files', '--', s.files], { cwd: root, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 2 ** 26 });
    if (r.error || r.status !== 0) return null;
    return r.stdout.split(/\r?\n/).filter((l) => l.trim()).length;
  }
  return walkCount(root, s.files);
}
// The files under the project whose path (from the root, with slashes) matches the glob. Bounded, so that a huge tree is cut short.
function walkCount(root, glob) {
  const re = globRe(glob), stack = [root]; let n = 0, seen = 0;
  while (stack.length && seen < WALK_LIMIT) {
    const dir = stack.pop(); let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (++seen > WALK_LIMIT) break;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') stack.push(full); } else if (re.test(path.relative(root, full).split(path.sep).join('/'))) n += 1;
    }
  }
  return n;
}

const span = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 120 ? `${m} min` : `${Math.round(m / 60)} h`; };
const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 3)}...` : t);
const iso = (ms) => `${new Date(ms).toISOString().slice(0, 16)}Z`;
const idsIn = (t) => new Set(String(t || '').match(/\bA-[0-9a-z]+\b/g) || []);

// What has ended since the number last moved and nobody has started again under the same name.
export function ended(rows, since) {
  return rows.filter((a) => a.stopped && a.stopped >= since && !(a.name && rows.some((x) => x.name === a.name && x.started > a.stopped)));
}
// The open requests that no live mind names (in its task or its brief), oldest first. A request carries no weight of its own in
// the record, so age is the only order here.
export function unserved(rows, requests) {
  const served = new Set();
  for (const r of rows) if (!r.stopped) for (const id of idsIn(`${r.task || ""} ${r.text || ""}`)) served.add(id);
  return requests.filter((a) => !served.has(a.id)).sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
}

// The judgement, apart from the clock and the reading: st is what was kept before, sample the newest reading (or null).
// minds() and requests() are called only when the number has stood still long enough. Returns the text to say (or '') and
// the state to keep.
export function judge(now, st, { setting, sample = null, minds = () => [], requests = () => [] }) {
  if (!setting) return { text: '', st };
  const s = { ...st };
  if (sample && typeof sample.at === 'number' && sample.at > (s.sampledAt || 0)) {
    if (typeof sample.value === 'number' && sample.value !== s.value) { s.value = sample.value; s.since = sample.at; }
    s.sampledAt = sample.at;
  }
  if (s.value === undefined || !(now - s.since > STILL)) return { text: '', st: s };
  const rows = minds(), working = rows.filter((r) => !r.stopped);
  if (!working.length) return { text: '', st: s };
  const done = ended(rows, s.since), open = unserved(rows, requests());
  const key = JSON.stringify([s.value, s.since, done.map((d) => d.id), open.map((a) => a.id)]);
  if (s.said && s.said.key === key && now - s.said.at < AGAIN) return { text: '', st: s };
  s.said = { key, at: now };
  const target = setting.target === null ? '' : `, target ${setting.target}`;
  const lines = [
    `Standstill: "${setting.name}" has been at ${s.value}${target} since ${iso(s.since)}, for ${span(now - s.since)}, while ${plural(working.length, 'mind')} at work.`,
    `Finished and unused: ${done.map((d) => `${d.role} ${d.name || d.id}${d.status ? ` (${d.status})` : ''}`).join('; ') || 'nothing'}.`,
    `Open requests with nobody at work: ${open.slice(0, 3).map((a) => `${a.id} ${clip(String(a.text || ''), 90)} (open ${span(now - Date.parse(a.at))})`).join('; ') || 'none'}.`,
  ];
  return { text: lines.join('\n'), st: s };
}

// The minds of the latest session, each with its name and the text that names what it serves (task and brief).
const briefs = new Map();
function briefOf(a) {
  if (briefs.has(a.id)) return briefs.get(a.id);
  let text = '';
  try { for (const e of events(agentFile(a.transcript, a.id))) { const m = e.message || e; if (m.role === 'user' && m.content !== undefined) { text = textOf(m.content); break; } } } catch { /* no record: nothing is served by it */ }
  briefs.set(a.id, text);
  return text;
}
export function mindsNow() {
  const latest = readLines(path.join(STATE, 'transcripts.jsonl')).at(-1)?.session;
  return known(latest).map((a) => ({ ...a, stopped: a.stopped || 0, text: `${a.task || ''} ${a.transcript ? briefOf(a) : ''}` }));
}

// Starts the reading in a process of its own, which is not waited for: a step never holds it up.
export function sampleNow() {
  const s = pulseSetting(); if (!s) return;
  writeJson(SAMPLE_FILE, { at: Date.now(), value: countOf(s) });
}
function spawnSampler() {
  try { spawn(process.execPath, [SELF, 'sample'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch { /* the next step tries again */ }
}

// Called at every step of the work. Only tier 1's steps (main) may get the text; the reading goes on for every mind.
export function pulseNote(now = Date.now(), { main = false } = {}) {
  const setting = pulseSetting(); if (!setting) return '';
  const st = readJson(STATE_FILE, {}) || {}, sample = readJson(SAMPLE_FILE, null);
  let out = { text: '', st };
  if (main) out = judge(now, st, { setting, sample, minds: mindsNow, requests: () => openAsks() });
  const next = { ...out.st };
  if (now - (next.spawnedAt || 0) >= EVERY && now - (next.sampledAt || 0) >= EVERY) { spawnSampler(); next.spawnedAt = now; }
  if (JSON.stringify(next) !== JSON.stringify(st)) writeJson(STATE_FILE, next);
  return out.text;
}

if (process.argv[2] === 'sample' && process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF)) sampleNow();
