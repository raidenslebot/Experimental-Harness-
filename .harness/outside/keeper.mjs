// Keeps minds at work outside the conversation that leads them. One process owns every mind as a process of its own, so
// neither a stop nor the end of the leading conversation reaches them. What does reach them, always and at once, is the
// off switch: `keeper.mjs off <folder>`, which needs neither the leading conversation nor a keeper that still answers.
//
//   node keeper.mjs run  <folder>                     start it (any other command starts it too, if nobody switched it off)
//   node keeper.mjs hand <folder> <name> "<text>"     give work; --role <role> when the name is new, --effort <level>
//   node keeper.mjs effort <folder> <name> <level>    how hard one works from its next message on; what it knows stays warm
//   node keeper.mjs list <folder>                     who there is, what they do, what waits and why
//   node keeper.mjs look <folder>                     the same and more as JSON, for a display; starts nothing and needs nobody to answer
//   node keeper.mjs news <folder> [--wait <seconds>]  reports nobody has read yet; with --wait it ends as soon as one comes
//   node keeper.mjs stop <folder> <name>              end one mind; it stays whole and works again when it is handed work
//   node keeper.mjs off  <folder>                     end everything; nothing starts again until `on`
//   node keeper.mjs on   <folder>
//
// <folder> holds config.json, whose every number and choice comes from outside: see WHAT below.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export class Trouble extends Error {}
const WINDOWS = process.platform === 'win32';
const WHAT = {
  program: ['string', 'full path of the claude program itself, not of a .cmd or .ps1 beside it'],
  project: ['string', 'folder the minds work in'],
  permission: ['string', 'permission mode: auto, acceptEdits, dontAsk, manual or plan'],
  roles: ['object', 'role -> list of further arguments for the program, such as ["--agent", "worker"]'],
  effort: ['object', 'role -> level it starts with: low, medium, high, xhigh or max'],
  ceiling: ['string', 'file in this folder with {"effort": "<level>"}, the level the leading conversation works at; nobody works above it'],
  most: ['number', 'how many minds may work at the same time'],
  memory: ['number', 'megabytes of memory that must stay free before one more is started'],
  rest: ['number', 'minutes a primed mind keeps its process before it goes to disk, whole; 0 keeps it'],
  tries: ['number', 'how often a mind that crashed is started again before somebody has to look'],
  pause: ['number', 'seconds before the first new start after a crash; it doubles each time'],
  grace: ['number', 'seconds a mind gets to end by itself when it is stopped'],
  back: ['boolean', 'whether the keeper starts itself again when it breaks; without it the next command does'],
  trail: ['number', 'how many of its last steps each mind shows to whoever watches'],
  letter: ['number', 'largest message in kilobytes'],
};
export const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const lower = (a, b) => (LEVELS.indexOf(a) <= LEVELS.indexOf(b) ? a : b);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeWhole(file, text, mode = 0o600) { // never half a file, also when the power goes
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`; const h = fs.openSync(tmp, 'w', mode);
  try { fs.writeSync(h, text); fs.fsyncSync(h); } finally { fs.closeSync(h); }
  for (let i = 0; ; i++) try { fs.renameSync(tmp, file); return; } catch (e) { if (i > 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
}
const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// When a process began. A number alone can belong to somebody else after a while; number and beginning together can't.
export function began(pid) {
  try {
    if (WINDOWS) return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToFileTimeUtc()`], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    if (process.platform === 'linux') { const s = fs.readFileSync(`/proc/${Number(pid)}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); return f[0] === 'Z' ? null : f[19]; }
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(Number(pid))], { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
}
const same = (p) => Boolean(p?.pid && p.began && alive(p.pid) && began(p.pid) === p.began);
// Ends processes with everything they started, and nobody else. On Windows a child keeps the number of its parent after the parent
// is gone, and Windows gives numbers out again. So a process counts as a child only if it began after its parent, every one is held
// by its handle while its beginning is compared, and only then ended. `taskkill /T` checks none of that.
export const WINDOWS_END = `$ErrorActionPreference = 'Stop'
$all = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, CreationDate | Where-Object { $_.CreationDate })
$list = New-Object System.Collections.ArrayList
foreach ($one in ($env:KEEPER_END -split ' ')) {
  $id, $began = $one -split ':'
  try { $p = Get-Process -Id ([int]$id); $null = $p.Handle; if ($p.StartTime.ToFileTimeUtc() -ne [long]$began) { continue } } catch { continue }
  $null = $list.Add(@{ id = [int]$id; at = $p.StartTime; held = $p })
}
for ($i = 0; $i -lt $list.Count; $i++) {
  foreach ($c in $all) {
    if ([int]$c.ParentProcessId -ne $list[$i].id -or $c.CreationDate -lt $list[$i].at.AddMilliseconds(-1) -or @($list | Where-Object { $_.id -eq [int]$c.ProcessId }).Count) { continue }
    try { $p = Get-Process -Id ([int]$c.ProcessId); $null = $p.Handle; if ([math]::Abs(($p.StartTime - $c.CreationDate).TotalMilliseconds) -gt 1) { continue } } catch { continue }
    $null = $list.Add(@{ id = [int]$c.ProcessId; at = $p.StartTime; held = $p })
  }
}
foreach ($x in $list) { try { $x.held.Kill() } catch { } }`;
export function endTrees(list) {
  const sure = list.filter(same); if (!sure.length) return;
  if (!WINDOWS) { for (const { pid } of sure) for (const p of [-pid, pid]) try { process.kill(p, 'SIGKILL'); } catch { /* already gone */ } return; }
  try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_END], { env: { ...process.env, KEEPER_END: sure.map((p) => `${p.pid}:${p.began}`).join(' ') }, windowsHide: true, stdio: 'ignore', timeout: 20000 }); } catch { /* the check below decides */ }
  for (const p of sure) if (same(p)) try { process.kill(p.pid, 'SIGKILL'); } catch { /* already gone */ }
}

export function configOf(dir) {
  const file = path.join(dir, 'config.json'), c = readJson(file, null);
  if (!c) throw new Trouble(`${file} is missing or not valid JSON. It decides: ${Object.entries(WHAT).map(([k, [t, w]]) => `${k} (${t}): ${w}`).join('; ')}.`);
  const bad = Object.entries(WHAT).filter(([k, [t]]) => typeof c[k] !== t || c[k] === null || (t === 'number' && !(c[k] >= 0))).map(([k, [t, w]]) => `${k} (${t}): ${w}`);
  if (bad.length) throw new Trouble(`${file} leaves undecided: ${bad.join('; ')}.`);
  const all = [c.permission, ...Object.values(c.roles).flat()].join(' ');
  if (/bypassPermissions|dangerously-skip-permissions/i.test(all)) throw new Trouble('A mind outside the conversation never works without permission checks. Choose auto, acceptEdits, dontAsk, manual or plan.');
  if (/(^| )--(effort|settings)\b/.test(all) || c.env?.CLAUDE_CODE_EFFORT_LEVEL) throw new Trouble('The level belongs into effort, not into the arguments, the settings or the surroundings of a role: there it would escape the ceiling.');
  const odd = Object.keys(c.roles).filter((k) => !LEVELS.includes(c.effort[k])); if (odd.length) throw new Trouble(`${file}: effort says nothing valid for ${odd.join(', ')}. Levels: ${LEVELS.join(', ')}.`);
  if (!path.isAbsolute(c.program) || /\.(cmd|bat|ps1)$/i.test(c.program)) throw new Trouble(`program: ${WHAT.program[1]}.`);
  return c;
}

const cut = (t) => { const x = String(t).replace(/\s+/g, ' ').trim(); return x.length > 200 ? `${x.slice(0, 199)}…` : x; };
const stepText = (b) => cut(`${b.name}: ${b.input?.description || b.input?.file_path || b.input?.command || b.input?.pattern || b.input?.url || b.input?.query || ''}`).replace(/:$/, '');

// ---------------------------------------------------------------------------------------------- the process that stays
class Keeper {
  constructor(dir) {
    this.dir = dir; this.config = configOf(dir); this.live = new Map(); this.waiting = new Set(); this.timers = new Set();
    this.minds = readJson(this.at('minds.json'), {}); this.read = readJson(this.at('read.json'), { upTo: 0 }).upTo;
    this.mail = fs.existsSync(this.at('mail.jsonl')) ? fs.readFileSync(this.at('mail.jsonl'), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];
  }
  at(f) { return path.join(this.dir, f); }
  off() { return readJson(this.at('off.json'), null) || (fs.existsSync(this.at('off.json')) ? { why: 'the off switch' } : null); }
  save() { writeWhole(this.at('minds.json'), JSON.stringify(this.minds, null, 1)); }
  settle() { try { this.config = configOf(this.dir); this.wrong = ''; } catch (e) { this.wrong = e.message; } return this.config; }
  tell(name, what, text, more = {}) {
    const m = { n: (this.mail.at(-1)?.n || 0) + 1, at: new Date().toISOString(), name, what, text, ...more };
    this.mail.push(m); fs.appendFileSync(this.at('mail.jsonl'), `${JSON.stringify(m)}\n`, { mode: 0o600 });
    for (const w of [...this.waiting]) w();
  }
  later(ms, f) { const t = setTimeout(() => { this.timers.delete(t); f(); }, ms); this.timers.add(t); return t; }

  // Why nobody may start working right now, or ''.
  held() {
    if (this.off()) return 'switched off';
    const c = this.settle(); if (this.wrong) return this.wrong;
    const busy = Object.values(this.minds).filter((m) => m.state === 'working').length;
    if (busy >= c.most) return `${busy} are at work, and most is ${c.most}`;
    if (c.pace) { // written by whoever watches the usage limit: { "run": how many may work, "why": "...", "until": ms or null }
      const p = readJson(path.resolve(this.dir, c.pace), null);
      if (typeof p?.run !== 'number') return `the pace file ${c.pace} can't be read`;
      if (!(p.until && Date.now() >= p.until) && busy >= p.run) return `the pace allows ${p.run}: ${p.why || 'no reason given'}`;
    }
    return '';
  }
  // An unreadable ceiling counts as the lowest one: working too modestly can be put right, working above the leader can't.
  ceiling() { const e = readJson(path.resolve(this.dir, this.config.ceiling), null)?.effort; return LEVELS.includes(e) ? e : LEVELS[0]; }
  level(m) { return lower(m.effort || this.config.effort[m.role], this.ceiling()); }
  // Everything said before stays as it is, so the warm part stays warm. It counts from the next message on; whoever works
  // above a ceiling that has just come down gets one at once.
  tune(m, l) {
    const top = this.ceiling(), to = this.level(m); if (l.level === to && l.top === top) return;
    const above = LEVELS.indexOf(l.level) > LEVELS.indexOf(top); l.level = to; l.top = top; m.level = to;
    l.child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: crypto.randomUUID(), request: { subtype: 'apply_flag_settings', settings: { effortLevel: to, maxEffortLevel: top } } })}\n`);
    if (above && m.state === 'working') { l.nudge = crypto.randomUUID(); l.child.stdin.write(`${JSON.stringify({ type: 'user', uuid: l.nudge, message: { role: 'user', content: 'Go on.' } })}\n`); }
    this.save();
  }
  effort(name, level) {
    const m = this.minds[name]; if (!m) throw new Trouble(`Nobody is called ${name}.`);
    if (!LEVELS.includes(level)) throw new Trouble(`Levels: ${LEVELS.join(', ')}.`);
    m.effort = level; const l = this.live.get(name); if (l) this.tune(m, l); this.save(); const is = this.level(m);
    return `${name} works at ${is} from the next message on${is === level ? '' : `, not at ${level}, because the leader works at ${this.ceiling()}`}.`;
  }
  hand(name, text, role, effort) {
    if (!/^[\p{L}][\p{L}\d .'’-]{0,79}$/u.test(name || '')) throw new Trouble('A name starts with a letter and has letters, digits, spaces, dots, dashes or apostrophes.');
    if (!text?.trim()) throw new Trouble('Say what the work is.');
    const off = this.off(); if (off) throw new Trouble(`Everything is switched off since ${off.at || 'a while'}. Only the human's word turns it on again: on.`);
    const c = this.settle(); if (this.wrong) throw new Trouble(this.wrong);
    if (effort !== undefined && !LEVELS.includes(effort)) throw new Trouble(`Levels: ${LEVELS.join(', ')}.`);
    let m = this.minds[name];
    if (!m) { if (!c.roles[role]) throw new Trouble(`${name} is new here. Give a role: ${Object.keys(c.roles).join(', ')}.`); m = this.minds[name] = { role, id: crypto.randomUUID(), born: false, state: 'banked', jobs: [], uses: 0 }; }
    else if (role && role !== m.role) throw new Trouble(`${name} is a ${m.role}. A role stays, because the cache and the character hang on it.`);
    if (['stopped', 'down', 'cut'].includes(m.state)) { this.goOn(m); m.state = 'banked'; }
    m.jobs.push({ id: crypto.randomUUID(), text, at: Date.now(), sent: false }); m.uses += 1; m.crashes = 0; m.task = cut(text); if (effort) m.effort = effort;
    this.save(); this.pump();
    return `${name} ${m.state === 'working' ? 'has it' : `gets it as soon as possible (${m.why || 'starting'})`}`;
  }
  // Gives waiting work to whoever may have it. Somebody already at work gets it at the next step, without a new start.
  pump() {
    for (const [name, m] of Object.entries(this.minds)) {
      if (!m.jobs.some((j) => !j.sent) || ['stopped', 'down', 'cut', 'orphan', 'waiting'].includes(m.state)) continue;
      if (this.off()) return;
      if (m.state !== 'working') {
        let why = this.held(); if (!why && !this.live.has(name) && os.freemem() / 2 ** 20 < this.config.memory) why = `less than ${this.config.memory} MB of memory is free`;
        if (why !== (m.why || '')) { m.why = why; this.save(); } if (why) continue;
      }
      try { this.send(name, m); } catch (e) { m.state = 'down'; this.save(); this.tell(name, 'down', `Could not start: ${e.message}`); }
    }
  }
  send(name, m) {
    const l = this.live.get(name) || this.start(name, m); this.tune(m, l);
    for (const j of m.jobs) if (!j.sent) { l.child.stdin.write(`${JSON.stringify({ type: 'user', uuid: j.id, message: { role: 'user', content: j.text } })}\n`); j.sent = true; }
    clearTimeout(l.rest); m.state = 'working'; m.why = ''; m.since = Date.now(); this.save();
  }
  start(name, m) {
    const c = this.config, level = this.level(m), top = this.ceiling(), args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages', '--permission-mode', c.permission, '--permission-prompts', 'none', '--effort', level, '--settings', JSON.stringify({ maxEffortLevel: top }), ...(m.born ? ['--resume', m.id] : ['--session-id', m.id]), ...c.roles[m.role]];
    // The leading app hands its own sign-in and settings down to what it starts. A mind uses the ones of this machine.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
    const child = spawn(c.program, args, { cwd: c.project, env: { ...env, ...c.env, HARNESS_MIND: name, HARNESS_ROLE: m.role }, detached: !WINDOWS, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const l = { child, err: '', level, top }; m.level = level; this.live.set(name, l); m.pid = child.pid; m.began = child.pid ? began(child.pid) : null;
    child.stdin.on('error', () => {}); child.stderr.on('data', (d) => { l.err = (l.err + d).slice(-2000); });
    let rest = ''; child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const line = rest.slice(0, i); rest = rest.slice(i + 1); let e; try { e = JSON.parse(line); } catch { continue; } this.heard(name, m, l, e); } });
    child.on('error', (e) => { l.err += e.message; this.gone(name, m, l, e.code); }); child.on('close', (code, sig) => this.gone(name, m, l, sig || code));
    return l;
  }
  heard(name, m, l, e) {
    if (this.live.get(name) !== l) return;
    if (e.type === 'assistant' && !m.born) { m.born = true; this.save(); }
    if (e.type === 'assistant' && !e.parent_tool_use_id) {
      const u = e.message?.usage; if (u) m.size = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      const steps = (e.message?.content || []).flatMap((b) => (b.type === 'tool_use' ? [{ at: Date.now(), text: stepText(b) }] : b.type === 'text' && b.text.trim() ? [{ at: Date.now(), text: cut(b.text) }] : []));
      if (steps.length) { m.steps = this.config.trail ? [...(m.steps || []), ...steps].slice(-this.config.trail) : []; this.save(); }
    }
    if (e.type === 'user' && e.isReplay && e.uuid === l.nudge) l.nudged = true;
    if (e.type === 'user' && e.isReplay) { const j = m.jobs.find((x) => x.id === e.uuid); if (j && !j.taken) { j.taken = true; m.born = true; if (m.state !== 'working') m.state = 'working'; this.save(); } }
    if (e.type === 'rate_limit_event') writeWhole(this.at('limits.json'), JSON.stringify({ at: Date.now(), ...e.rate_limit_info }));
    if (e.type === 'system' && e.subtype === 'background_tasks_changed') { l.helpers = (e.tasks || []).filter((t) => t.task_type === 'local_agent').length; m.helpers = l.helpers; this.save(); }
    if (e.type !== 'result') return;
    // A mind that waits for helpers of its own ends its turn and gets a new one when they answer. Its report is the last of these turns.
    const u = e.usage || {}, sum = l.sum ||= { fresh: 0, written: 0, read: 0, out: 0, turns: 0, denied: [] };
    sum.fresh += u.input_tokens || 0; sum.written += u.cache_creation_input_tokens || 0; sum.read += u.cache_read_input_tokens || 0; sum.out += u.output_tokens || 0; sum.turns += e.num_turns || 0; sum.denied.push(...(e.permission_denials || []).map((p) => p.tool_name));
    if (l.helpers && !e.is_error) { m.spent = this.spend(m, l, e); m.last = Date.now(); this.save(); return; }
    l.sum = null;
    // Work that arrived during this turn is part of it; work the program has not taken yet brings a turn of its own.
    const done = m.jobs.filter((j) => j.taken); m.jobs = m.jobs.filter((j) => !j.taken); m.crashes = 0;
    m.state = m.jobs.some((j) => j.sent) ? 'working' : 'primed'; m.last = Date.now();
    m.spent = this.spend(m, l, e); this.save();
    const only = l.nudged && !done.length; l.nudged = false; if (only || (!done.length && !e.is_error && !String(e.result ?? '').trim())) { this.pump(); return; } // an answer to nothing but "Go on."
    this.tell(name, e.is_error ? 'failed' : 'report', String(e.result ?? e.errors?.join('\n') ?? ''), { role: m.role, jobs: done.map((j) => j.id), turns: sum.turns, ...(sum.denied.length ? { denied: sum.denied } : {}), usage: { fresh: sum.fresh, written: sum.written, read: sum.read, out: sum.out }, cost: e.total_cost_usd });
    if (m.state === 'primed' && this.config.rest) l.rest = setTimeout(() => { if (m.state === 'primed') this.end(name, 'banked'); }, this.config.rest * 6e4);
    this.pump();
  }
  // The program counts its cost over the whole conversation, also after a normal end. After a crash it can start from zero;
  // then its first total is smaller than what is already known, and is added to it.
  spend(m, l, e) {
    const was = m.spent || { cost: 0, fresh: 0, written: 0, read: 0, out: 0 }, u = e.usage || {}, total = e.total_cost_usd || 0; l.before ??= total < was.cost ? was.cost : 0;
    return { cost: l.before + total, fresh: was.fresh + (u.input_tokens || 0), written: was.written + (u.cache_creation_input_tokens || 0), read: was.read + (u.cache_read_input_tokens || 0), out: was.out + (u.output_tokens || 0) };
  }
  gone(name, m, l, how) {
    if (this.live.get(name) !== l) return;
    this.live.delete(name); clearTimeout(l.rest); clearTimeout(l.kill); m.pid = m.began = null; m.helpers = 0;
    if (l.ending) { m.state = l.ending; this.save(); this.pump(); return; }
    if (m.state === 'primed') { m.state = 'banked'; this.save(); this.pump(); return; }
    m.crashes = (m.crashes || 0) + 1;
    if (this.off()) { m.state = 'stopped'; this.save(); return; }
    if (m.crashes > this.config.tries) { m.state = 'down'; this.save(); this.tell(name, 'down', `Crashed ${m.crashes} times, last with ${how}. ${l.err.trim()}`.trim()); this.pump(); return; }
    m.state = 'waiting'; this.goOn(m); this.save();
    this.later(this.config.pause * 1000 * 2 ** (m.crashes - 1), () => { if (m.state === 'waiting') { m.state = 'banked'; this.save(); this.pump(); } });
  }
  // What was in hand when a mind broke off goes back to the front, said in a way that prevents doing it twice.
  goOn(m) {
    const cut = m.jobs.filter((j) => j.sent), rest = m.jobs.filter((j) => !j.sent); if (!cut.length) return;
    const words = cut.map((j) => j.first || j.text), known = cut.every((j) => j.taken) && m.born;
    m.jobs = [{ id: crypto.randomUUID(), at: cut[0].at, sent: false, first: words.join('\n\n'), text: known ? `Your process ended in the middle of this work and has just been started again; you still know everything up to there. Look at what is already done, then finish what is missing and report. The work was:\n${words.join('\n\n')}` : words.join('\n\n') }, ...rest];
  }
  end(name, state) {
    const l = this.live.get(name), m = this.minds[name];
    if (!l) { if (m) { if (m.state === 'orphan') endTrees([m]); m.state = state; m.pid = m.began = null; this.save(); } return; }
    l.ending = state; const it = { pid: m.pid, began: m.began }; if (state === 'stopped') { endTrees([it]); return; }
    l.child.stdin.end(); l.kill = setTimeout(() => endTrees([it]), this.config.grace * 1000);
  }
  stop(name) {
    const m = this.minds[name]; if (!m) throw new Trouble(`Nobody is called ${name}. There are: ${Object.keys(this.minds).join(', ') || 'none'}.`);
    const open = m.jobs.length; m.jobs = []; this.end(name, 'stopped');
    return `${name} is stopped${open ? `, ${open} piece${open === 1 ? '' : 's'} of work dropped` : ''}. Everything ${name} knows is kept.`;
  }
  // A keeper that starts finds what the last one left: minds may still run without anybody listening, or were cut off.
  recover() {
    const boot = Math.round(Date.now() / 1000 - os.uptime()), was = readJson(this.at('boot.json'), null)?.boot, fresh = was !== undefined && Math.abs(boot - was) > 120;
    writeWhole(this.at('boot.json'), JSON.stringify({ boot }));
    for (const [name, m] of Object.entries(this.minds)) {
      if (['banked', 'stopped', 'down', 'cut'].includes(m.state)) continue;
      const busy = m.jobs.some((j) => j.sent);
      if (!fresh && m.pid && same(m)) { m.state = 'orphan'; this.awaitOrphan(name, m, busy); continue; }
      m.pid = m.began = null;
      if (busy && fresh) { this.goOn(m); m.state = 'cut'; this.tell(name, 'cut', 'The computer was off in the middle of this work. Hand it anything, and it goes on from there.'); } else { if (busy) this.goOn(m); m.state = 'banked'; }
    }
    this.save();
  }
  // Two processes must never write one conversation, so the old one ends before the mind is called again.
  async awaitOrphan(name, m, busy) {
    const until = Date.now() + this.config.grace * 1000;
    while (m.state === 'orphan' && same(m) && Date.now() < until) await nap(200);
    if (m.state !== 'orphan') return;
    endTrees([m]);
    m.pid = m.began = null; if (busy) this.goOn(m); m.state = 'banked'; this.save(); this.pump();
  }
  list() {
    const now = Date.now(), ago = (t) => { const s = Math.round((now - t) / 1000); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; }, off = this.off();
    return { off: off || null, wrong: this.wrong || '', unread: this.mail.filter((x) => x.n > this.read).length, minds: Object.entries(this.minds).map(([name, m]) => ({ name, role: m.role, effort: m.level, state: m.state, for: m.state === 'working' ? ago(m.since) : m.last ? ago(m.last) : '', open: m.jobs.length, ...(m.why ? { why: m.why } : {}), ...(m.crashes ? { crashes: m.crashes } : {}), uses: m.uses, id: m.id, pid: m.pid || null })) };
  }
  async news(seconds, signal) {
    const fresh = () => this.mail.filter((x) => x.n > this.read);
    if (!fresh().length && seconds > 0) await new Promise((done) => { const end = () => { clearTimeout(t); this.waiting.delete(end); done(); }, t = setTimeout(end, seconds * 1000); this.waiting.add(end); signal.addEventListener('abort', end); });
    if (signal.aborted) return []; // nobody is there to read it, so it stays unread
    const all = fresh(); if (all.length) { this.read = all.at(-1).n; writeWhole(this.at('read.json'), JSON.stringify({ upTo: this.read })); }
    return all;
  }
  async quit() { for (const t of this.timers) clearTimeout(t); for (const [n] of [...this.live]) this.end(n, 'stopped'); for (let i = 0; i < 100 && this.live.size; i++) await nap(50); }
}

function serve(dir) {
  const lock = path.join(dir, 'keeper.lock'), me = { pid: process.pid, began: began(process.pid) };
  for (let i = 0; ; i++) try { fs.writeFileSync(lock, JSON.stringify(me), { flag: 'wx', mode: 0o600 }); break; } catch (e) { if (e.code !== 'EEXIST') throw e; if (same(readJson(lock, null)) || i > 3) return process.exit(3); fs.rmSync(lock, { force: true }); }
  if (fs.existsSync(path.join(dir, 'off.json'))) { fs.rmSync(lock, { force: true }); return process.exit(4); }
  closeFolder(dir);
  const k = new Keeper(dir), key = crypto.randomBytes(32).toString('hex'), want = Buffer.from(`Bearer ${key}`); let port = 0;
  const actions = { hand: (a) => k.hand(a.name, a.text, a.role, a.effort), effort: (a) => k.effort(a.name, a.level), list: () => k.list(), news: (a, s) => k.news(Number(a.wait) || 0, s), stop: (a) => k.stop(a.name), ping: () => 'here' };
  const server = http.createServer((q, r) => {
    const say = (code, o) => { if (r.destroyed) return; r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    // Web pages can reach local ports too. They send an Origin or a foreign Host, and none of them knows the key.
    const got = Buffer.from(String(q.headers.authorization || ''));
    if (q.method !== 'POST' || q.headers.origin !== undefined || q.headers.host !== `127.0.0.1:${port}` || got.length !== want.length || !crypto.timingSafeEqual(got, want)) { q.resume(); return say(403, { error: 'no' }); }
    const parts = []; let size = 0, big = false; const gone = new AbortController(); r.on('close', () => { if (!r.writableEnded) gone.abort(); });
    q.on('data', (d) => { size += d.length; if (size > k.config.letter * 1024) big = true; else parts.push(d); });
    q.on('end', async () => { try { if (big) throw new Trouble(`The message is larger than ${k.config.letter} KB. Put the text into a file and name the file.`); const a = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'), f = Object.hasOwn(actions, a.do) ? actions[a.do] : null; if (!f) throw new Trouble('Unknown action.'); say(200, { ok: await f(a, gone.signal) }); } catch (e) { say(e instanceof Trouble ? 400 : 500, { error: e.message }); } });
    return undefined;
  });
  server.requestTimeout = 0;
  server.listen(0, '127.0.0.1', () => { port = server.address().port; writeWhole(path.join(dir, 'door.json'), JSON.stringify({ port, key, ...me })); k.recover(); k.pump(); });
  // Looks again because the pace, the memory and the switch change without telling anybody.
  const beat = setInterval(async () => { if (k.off()) { clearInterval(beat); await k.quit(); fs.rmSync(path.join(dir, 'door.json'), { force: true }); fs.rmSync(lock, { force: true }); process.exit(4); } k.pump(); if (!k.wrong) for (const [n, l] of k.live) if (!l.ending) k.tune(k.minds[n], l); }, 1000);
  return undefined;
}
// Starts the keeper again if it breaks. Ends when it was switched off, or when another one is already there.
function guard(dir) {
  let quick = 0;
  const go = () => { const t = Date.now(), c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', dir], { stdio: ['ignore', 'ignore', fs.openSync(path.join(dir, 'keeper.log'), 'a', 0o600)], windowsHide: true }); c.on('exit', (code) => { if (code === 3 || code === 4 || !configOf(dir).back) process.exit(0); quick = Date.now() - t < 1e4 ? quick + 1 : 0; if (quick > 5) process.exit(1); setTimeout(go, 200 * 2 ** quick); }); };
  go();
}

// ---------------------------------------------------------------------------------------------------- everybody else
function post(door, body, signal) {
  return new Promise((ok, no) => { const text = JSON.stringify(body), q = http.request({ host: '127.0.0.1', port: door.port, method: 'POST', signal, headers: { authorization: `Bearer ${door.key}`, 'content-length': Buffer.byteLength(text) } }, (r) => { let b = ''; r.setEncoding('utf8'); r.on('data', (d) => { b += d; }); r.on('end', () => { let o; try { o = JSON.parse(b); } catch { return no(new Error('The keeper broke off.')); } return o.error ? no(new Trouble(o.error)) : ok(o.ok); }); }); q.on('error', no); q.end(text); });
}
export async function call(dir, body, { start = true, signal } = {}) {
  let first = true;
  for (let i = 0; i < 100; i++) {
    const door = readJson(path.join(dir, 'door.json'), null);
    if (door) try { return await post(door, body, signal); } catch (e) { if (!['ECONNREFUSED', 'ECONNRESET'].includes(e.code) && !(e instanceof Trouble && e.message === 'no')) throw e; }
    const off = fs.existsSync(path.join(dir, 'off.json'));
    if (off) throw new Trouble('Everything is switched off. Only the human\'s word turns it on again: on.');
    if (first) { configOf(dir); if (!start) return null; first = false; run(dir); }
    await nap(100);
  }
  throw new Trouble(`The keeper does not start. ${(fs.existsSync(path.join(dir, 'keeper.log')) ? fs.readFileSync(path.join(dir, 'keeper.log'), 'utf8') : '').slice(-800)}`);
}
// Windows ends a whole family tree at once and may tie a program's children to its own end. So there the system itself is
// asked to start the keeper: it then belongs to nobody's family, and gets the plain surroundings of the user.
export function run(dir) {
  const args = [fileURLToPath(import.meta.url), 'guard', dir];
  if (!WINDOWS) { spawn(process.execPath, args, { cwd: dir, detached: true, stdio: 'ignore' }).unref(); return; }
  const script = "$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:KEEPER_LINE; CurrentDirectory = $env:KEEPER_DIR; ProcessStartupInformation = $s }; if ($r.ReturnValue -ne 0) { [Console]::Error.WriteLine('Windows refused with code ' + $r.ReturnValue); exit 1 }";
  try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, KEEPER_LINE: [process.execPath, ...args].map((x) => `"${x}"`).join(' '), KEEPER_DIR: dir }, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { throw new Trouble(`The keeper could not be started. ${String(e.stderr || e.message).trim()}`); }
}
// The key in this folder opens the door, so on Windows only this user and the system may read it. Elsewhere the file modes do that.
function closeFolder(dir) {
  if (!WINDOWS) return;
  const me = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).match(/S-1-[\d-]+/)[0];
  execFileSync('icacls.exe', [dir, '/inheritance:r', '/grant:r', `*${me}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'], { windowsHide: true, stdio: 'ignore' });
}
// The switch asks nobody. It marks the folder first, so nothing can start again, and then ends what runs.
export async function off(dir, why = 'the off switch') {
  writeWhole(path.join(dir, 'off.json'), JSON.stringify({ at: new Date().toISOString(), why }));
  const ended = new Set(), sweep = () => { const on = Object.entries(readJson(path.join(dir, 'minds.json'), {})).filter(([, m]) => same(m)); endTrees(on.map(([, m]) => m)); for (const [name] of on) ended.add(name); };
  sweep(); const lock = path.join(dir, 'keeper.lock');
  for (let i = 0; i < 30 && fs.existsSync(lock) && same(readJson(lock, null)); i++) await nap(100);
  const k = readJson(lock, null); if (same(k)) { endTrees([k]); fs.rmSync(lock, { force: true }); }
  sweep();
  const file = path.join(dir, 'minds.json'), all = readJson(file, {}); for (const m of Object.values(all)) if (m.state !== 'banked') Object.assign(m, { state: m.jobs.length ? 'stopped' : 'banked', pid: null, began: null });
  if (Object.keys(all).length) writeWhole(file, JSON.stringify(all, null, 1));
  fs.rmSync(path.join(dir, 'door.json'), { force: true });
  return `Everything is off${ended.size ? `: ${[...ended].join(', ')}` : ''}. Nothing starts again until it is turned on. Nobody lost what they know.`;
}
// Everything a display needs, read from the files alone. It is right also when the keeper is off, broken or hanging.
export function look(dir) {
  const f = (n, d) => readJson(path.join(dir, n), d), off = f('off.json', null) || (fs.existsSync(path.join(dir, 'off.json')) ? {} : null), k = f('keeper.lock', null), upTo = f('read.json', { upTo: 0 }).upTo;
  let c = {}, wrong = ''; try { c = configOf(dir); } catch (e) { wrong = e.message; }
  let mail = []; try { mail = fs.readFileSync(path.join(dir, 'mail.jsonl'), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { /* no reports yet */ }
  const minds = Object.entries(f('minds.json', {})).map(([name, m]) => ({ name, role: m.role, state: ['working', 'primed', 'orphan'].includes(m.state) && !(m.pid && alive(m.pid)) ? 'broken off' : m.state, task: m.task || null, step: m.steps?.at(-1) || null, steps: m.steps || [], since: m.since || null, last: m.last || null, open: m.jobs.length, why: m.why || null, crashes: m.crashes || 0, uses: m.uses, size: m.size || null, effort: m.level || null, wanted: m.effort || null, spent: m.spent || null, report: mail.findLast((x) => x.name === name)?.text ?? null, pid: m.pid || null, id: m.id }));
  return { at: Date.now(), on: !off, offSince: off?.at || null, keeper: Boolean(k?.pid && alive(k.pid)), wrong, ceiling: readJson(path.resolve(dir, c.ceiling || '.none'), null)?.effort ?? null, most: c.most ?? null, pace: c.pace ? f(c.pace, null) : null, limits: f('limits.json', null), unread: mail.filter((x) => x.n > upTo).length, minds };
}
export function on(dir) { fs.rmSync(path.join(dir, 'off.json'), { force: true }); return 'On. Minds that were stopped wait until they are handed work.'; }
export const show = (l) => [l.off ? 'Switched off.' : '', l.wrong, ...l.minds.map((m) => `${m.name} (${m.role}${m.effort ? `, ${m.effort}` : ''}): ${m.state}${m.for ? ` ${m.for}` : ''}${m.open ? `, ${m.open} open` : ''}${m.why ? `, waits: ${m.why}` : ''}${m.crashes ? `, crashed ${m.crashes} times` : ''}`), l.unread ? `${l.unread} unread` : ''].filter(Boolean).join('\n') || 'Nobody yet.';

async function main([what, folder, ...rest]) {
  const dir = folder && path.resolve(folder), flag = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest.splice(i, 2)[1]; };
  if (!dir || !fs.existsSync(dir)) throw new Trouble('Write: node keeper.mjs run|hand|effort|list|look|news|stop|off|on <folder> ...');
  if (what === 'serve') return serve(dir);
  if (what === 'guard') return guard(dir);
  if (what === 'off') return console.log(await off(dir));
  if (what === 'on') return console.log(on(dir));
  if (what === 'look') return console.log(JSON.stringify(look(dir)));
  if (what === 'run') return console.log((await call(dir, { do: 'ping' })) && 'The keeper runs.');
  if (what === 'hand') { const role = flag('role'), effort = flag('effort'); return console.log(await call(dir, { do: 'hand', name: rest[0], text: rest[1], role, effort })); }
  if (what === 'effort') return console.log(await call(dir, { do: 'effort', name: rest[0], level: rest[1] }));
  if (what === 'stop') return console.log(await call(dir, { do: 'stop', name: rest[0] }));
  if (what === 'list') return console.log(show(await call(dir, { do: 'list' })));
  if (what === 'news') { const all = await call(dir, { do: 'news', wait: flag('wait') }); return console.log(all.map((m) => `[${m.name}, ${m.what}]\n${m.text}${m.denied ? `\nNot permitted: ${m.denied.join(', ')}` : ''}`).join('\n\n') || 'Nothing new.'); }
  throw new Trouble('Unknown command.');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e instanceof Trouble ? e.message : e.stack); process.exitCode = 1; });
