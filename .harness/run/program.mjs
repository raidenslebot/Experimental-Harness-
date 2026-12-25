// One program instead of many steps. Every single step makes a mind take in all it holds once more, and what a step brings
// back stays with it for good. A program takes the steps by itself, outside the mind, and only what it returns goes in.
// Each command, edit and read in it passes the same guards and is recorded in the same way as a step of its own.
import { fork, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caller, within } from '../core/call.mjs';
import { config } from '../core/config.mjs';
import { abs, APP, cost, globRe, isInside, now, plural, Problem, read, readJson, rel, ROOT, sha, slash, STATE, write, writeJson } from '../core/util.mjs';
import { need } from '../core/values.mjs';
import { trim } from '../know/trim.mjs';
import { count } from '../lead/meter.mjs';
import { calls } from '../prove/shell.mjs';
import { tell } from '../prove/reach.mjs';
import { ask, askAll } from './reader.mjs';

const WINDOWS = process.platform === 'win32', DO = path.join(STATE, 'do'), KNOWN = path.join(STATE, 'known'), plain = (t) => String(t).replace(/\s+/g, ' ').trim();

// Who started a program from a shell. The shell doesn't say, but the event before it does, and it holds the whole command.
export function ticket(e) {
  if (!e.shell || !/h\.mjs["']?\s+do\b/.test(e.command)) return;
  fs.mkdirSync(path.join(DO, 'open'), { recursive: true });
  writeJson(path.join(DO, 'open', `${sha(`${e.tool_use_id}${Date.now()}`)}.json`), { at: Date.now(), command: plain(e.command), mode: e.permission_mode || '', who: { id: e.agent_id || '', role: e.role || '', session: e.session_id || '', transcript: e.transcript_path || '', cwd: e.cwd || '' } });
}
function claim(code) {
  const dir = path.join(DO, 'open'), text = plain(code); let list = [];
  try { list = fs.readdirSync(dir); } catch { /* none */ }
  const all = list.map((f) => ({ f: path.join(dir, f), ...readJson(path.join(dir, f), {}) })).sort((a, b) => a.at - b.at);
  for (const t of all) if (t.command?.includes(text)) { try { fs.rmSync(t.f); return t; } catch { /* somebody else's */ } } else if (Date.now() - t.at > 864e5) fs.rmSync(t.f, { force: true });
  return null;
}

// Rules the human gave the app itself. The app checks them for a step it takes, so a step inside a program asks them here.
// Whatever they might mean stays a step of its own, where the app decides.
function appRule(tool, input) {
  const files = [path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), path.join(APP, 'settings.json'), path.join(APP, 'settings.local.json')];
  const command = input.command, said = command ? [command, ...calls(command).map((c) => [c.name, ...c.args].join(' '))] : [slash(abs(input.file_path || input.path || '.')), rel(input.file_path || input.path || '.')];
  for (const f of files) for (const kind of ['deny', 'ask']) for (const r of [].concat(readJson(f, {})?.permissions?.[kind] || [])) {
    const m = /^([\w*]+)(?:\((.*)\))?$/s.exec(r); if (!m || !globRe(m[1]).test(tool === 'Write' ? 'Edit' : tool) && !globRe(m[1]).test(tool)) continue;
    const what = m[2]; if (!what || what === '*') return r;
    const re = command ? new RegExp(`^${what.replace(/:\*$/, '*').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\s?\*/g, '.*')}$`, 's') : globRe(what.replace(/^\.\//, '').replace(/^~/, slash(os.homedir())).replace(/^\/\//, '/'));
    if (said.some((s) => re.test(s) || (!command && re.test(path.posix.basename(s))))) return r;
  }
  return null;
}

// Real files for a pattern, a folder or a name, without what the project leaves out of its index.
export function filesFor(glob) {
  const g = slash(glob), magic = g.search(/[*?{]/), fixed = magic < 0 ? g : g.slice(0, magic).replace(/[^/]*$/, ''), top = abs(fixed || '.');
  let s; try { s = fs.statSync(top); } catch { return []; }
  if (s.isFile()) return [rel(top)];
  const re = magic < 0 ? null : globRe(slash(abs(g))), inside = isInside(top, ROOT), skip = inside ? config().index.exclude.map(globRe) : [/(?:^|\/)(?:\.git|node_modules)\//], out = [], go = (dir) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const f = path.join(dir, d.name), r = rel(f);
      if (skip.some((x) => x.test(d.isDirectory() ? `${r}/x` : r))) continue;
      if (d.isDirectory()) go(f); else if (d.isFile() && (!re || re.test(slash(f)))) out.push(r);
    }
  };
  go(top); return out;
}
const lines = (t) => t.split(/\r?\n/);
function search({ source, flags, text }, glob, around) {
  const re = source !== undefined ? new RegExp(source, flags.replace(/[gy]/g, '')) : null, hits = [];
  for (const f of filesFor(glob)) {
    const t = read(abs(f)); if (t === null || t.slice(0, 2000).includes('\0')) continue;
    if (re ? !new RegExp(re.source, re.flags.includes('m') ? re.flags : `${re.flags}m`).test(t) : !t.includes(text)) continue;
    const all = lines(t); all.forEach((l, i) => { if (re ? re.test(l) : l.includes(text)) hits.push({ file: f, line: i + 1, text: around ? all.slice(Math.max(0, i - around), i + around + 1).join('\n') : l }); });
  }
  return hits;
}
const content = (globs) => sha(globs.flatMap(filesFor).map((f) => `${f} ${sha(read(abs(f)) ?? '', 24)}`).join('\n'), 24);
// Whether everything a finding rests on is still the way it was.
const still = (d) => (d.file ? sha(read(abs(d.file)) ?? '', 24) : d.list ? sha(filesFor(d.list).join('\n'), 24) : d.all ? content(d.all) : d.search ? sha(JSON.stringify(search(...d.search)), 24) : '') === d.is;

const bash = () => { if (!WINDOWS) return 'bash'; const own = process.env.CLAUDE_CODE_GIT_BASH_PATH, usual = [own, ...['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map((k) => process.env[k] && path.join(process.env[k], ...(k === 'LOCALAPPDATA' ? ['Programs'] : []), 'Git', 'bin', 'bash.exe'))]; return usual.find((f) => f && fs.existsSync(f)) || null; };
const going = new Set(); process.on('exit', () => { for (const c of going) try { c.kill(); } catch { /* gone */ } });
function shell(command, { cwd, minutes, powershell }) {
  if (cwd) tell(abs(cwd)); // a folder taken into use: another harness reaching into it is named first
  const own = bash(), ps = powershell || !own, program = ps ? (WINDOWS ? 'powershell.exe' : 'pwsh') : own;
  return new Promise((done) => {
    const c = spawn(program, ps ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command], { cwd: cwd ? abs(cwd) : ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), out = [], err = []; let late = false;
    going.add(c); const timer = minutes && setTimeout(() => { late = true; c.kill(); }, minutes * 6e4);
    c.stdout.on('data', (d) => out.push(d)); c.stderr.on('data', (d) => err.push(d));
    const end = (code, why = '') => { going.delete(c); clearTimeout(timer); done({ ok: code === 0, code, out: Buffer.concat(out).toString('utf8'), err: [Buffer.concat(err).toString('utf8'), why, late ? `Stopped after ${plural(minutes, 'minute')}.` : ''].filter(Boolean).join('\n') }); };
    c.on('error', (e) => end(-1, e.message)); c.on('close', (code) => end(code ?? -1));
  });
}

export async function program(code, { as, budget } = {}) {
  if (!code.trim()) throw new Problem('Give the program as the text. h help do says what it can use.');
  const { handle } = await import('./events.mjs'), mine = claim(code), who = mine?.who || caller();
  // From the tool, or when nobody can say who asks, a program looks and thinks; whatever changes something starts in a shell, where the app sees it too.
  const looks = caller().look || (!mine && Boolean(process.env.CLAUDE_CODE_SESSION_ID)), notes = new Set(), changed = [], me = String(as || who.id || who.session || 'human').replace(/[^\w-]/g, '_'), store = path.join(DO, `${me}.json`);
  let steps = 0, seen = 0;
  const event = (name, tool, tool_input, more) => handle({ session_id: who.session, transcript_path: who.transcript, cwd: who.cwd || ROOT, permission_mode: mine?.mode || '', ...(who.id ? { agent_id: who.id } : {}), ...(who.role ? { agent_type: who.role } : {}), hook_event_name: name, tool_name: tool, tool_input, tool_use_id: `do-${process.pid}-${steps}`, program: true, ...more });
  // One step: asked about before, done, and told afterwards, like every step outside a program.
  async function step(tool, input, act) {
    steps += 1;
    const rule = appRule(tool, input); if (rule) throw new Problem(`The app's own rule ${rule} covers this. Take it as a step of its own, outside the program.`);
    const h = (await event('PreToolUse', tool, input))?.hookSpecificOutput || {};
    if (h.permissionDecision === 'deny') throw new Problem(h.permissionDecisionReason);
    if (h.permissionDecision === 'ask') throw new Problem(`${h.permissionDecisionReason} Take it as a step of its own, outside the program, so that it can be asked.`);
    const { value, response, error } = await act(h.updatedInput || input), after = await event(error ? 'PostToolUseFailure' : 'PostToolUse', tool, h.updatedInput || input, error ? { error } : { tool_response: response });
    for (const n of [h.additionalContext, after?.hookSpecificOutput?.additionalContext]) if (n) notes.add(n);
    return value;
  }
  const acts = () => { if (looks) throw new Problem('A program started this way only looks. To run commands or change files, start it in a shell, as a command of its own: node .harness/h.mjs do, with the program as a quoted heredoc.'); };
  const change = (tool, input, made) => step(tool, input, (i) => {
    const f = abs(i.file_path), originalFile = read(f), { text, structuredPatch } = made(originalFile, i);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    write(f, text);
    changed.push(rel(f));
    return { value: rel(f), response: { filePath: f, originalFile, structuredPatch } };
  });
  const can = {
    read: async (file, from, to) => {
      const t = await step('Read', { file_path: abs(file) }, async (i) => { const r = read(i.file_path); if (r === null) throw new Problem(`${rel(i.file_path)} does not exist or can't be read. Look paths up: files("**/part*")`); return { value: r, response: { type: 'text', file: { filePath: i.file_path } } }; });
      seen += cost(t); return { value: from ? lines(t).slice(from - 1, to ?? undefined).join('\n') : t, looked: [{ file: rel(file), is: sha(t, 24) }] };
    },
    files: async (glob) => { const l = filesFor(glob); return { value: l, looked: [{ list: glob, is: sha(l.join('\n'), 24) }] }; },
    grep: async (what, glob, around) => { const l = await step('Grep', { pattern: what.source ?? what.text, path: glob }, async () => ({ value: search(what, glob, around), response: {} })); seen += cost(l.map((x) => x.text).join('\n')); return { value: l, looked: [{ search: [what, glob, around], is: sha(JSON.stringify(l), 24) }] }; },
    sh: async (command, o) => {
      acts(); const r = await step(o.powershell ? 'PowerShell' : 'Bash', { command }, async (i) => { const x = await shell(i.command, o); return { value: x, response: { stdout: x.out, stderr: x.err, interrupted: false, isImage: false }, error: x.ok ? '' : `Exit code ${x.code}\n${x.err || x.out}` }; });
      seen += cost(r.out) + cost(r.err); return { value: r, looked: [{ ran: command }] };
    },
    edit: async (file, old, text, o) => { acts(); return { value: await change('Edit', { file_path: abs(file), old_string: old, new_string: text, replace_all: Boolean(o.all) }, (t, i) => {
      if (t === null) throw new Problem(`${rel(i.file_path)} does not exist. A new file: write(file, text)`);
      const crlf = t.includes('\r\n'), fit = (x) => (crlf ? x.replace(/\r?\n/g, '\r\n') : x);
      const a = fit(i.old_string), replacement = fit(i.new_string), parts = a ? t.split(a) : [t], n = parts.length - 1;
      if (!n) throw new Problem(`${rel(i.file_path)} does not contain that text. Nothing was changed there.`);
      if (n > 1 && !i.replace_all) throw new Problem(`${rel(i.file_path)} contains that text ${n} times. Give more of it, or { all: true }. Nothing was changed there.`);
      const oldLines = lines(a).length, newLines = lines(replacement).length;
      let oldStart = 1, newStart = 1;
      const structuredPatch = parts.slice(0, -1).map((part) => {
        const intervening = lines(part).length - 1;
        oldStart += intervening;
        newStart += intervening;
        const hunk = { oldStart, oldLines, newStart, newLines };
        oldStart += oldLines - 1;
        newStart += newLines - 1;
        return hunk;
      });
      return { text: parts.join(replacement), structuredPatch };
    }) }; },
    write: async (file, text) => { acts(); return { value: await change('Write', { file_path: abs(file), content: text }, (_, i) => ({ text: i.content })) }; },
    h: async (line, text) => { const { lines: run } = await import('./commands.mjs'); if (/^\s*(?:h\s+)?do\b/.test(line)) throw new Problem('A program does not start another one.'); const r = await run(line, text, { ...who, look: true }); steps += 1; seen += cost(r.text); if (!r.ok) throw new Problem(r.text); return { value: r.text, looked: [{ ran: `h ${line}` }] }; },
    ask: async (question, text, o) => { steps += 1; return { value: await ask(question, text, o) }; },
    askAll: async (question, globs, o) => {
      const files = [], looked = []; for (const g of globs) { const l = filesFor(g); looked.push({ list: g, is: sha(l.join('\n'), 24) }); for (const f of l) if (!files.some((x) => x.file === f)) { const r = await can.read(f); if (!r.value.slice(0, 2000).includes('\0')) files.push({ file: f, text: r.value }); looked.push(...r.looked); } }
      if (!files.length) throw new Problem(`No file matches ${globs.join(', ')}.`);
      const r = await askAll(question, files, o); if (r.dropped) notes.add(`${plural(r.dropped, 'finding')} of a reader dropped: the words don't stand in the file.`); return { value: r.found, looked };
    },
    depends: async (globs) => ({ value: true, looked: [{ all: globs, is: content(globs) }] }),
    recall: async (key) => { const k = readJson(path.join(KNOWN, `${sha(JSON.stringify(key), 24)}.json`)); if (!k || !k.looked.every((d) => d.ran || still(d))) return { value: { hit: false } }; count('known'); return { value: { hit: true, value: k.value, looked: k.looked } }; },
    // What a command prints can change without any file changing, so such a finding is only kept when the program says what it depends on.
    store: async (key, looked, value) => {
      if (looked.some((d) => d.ran) && !looked.some((d) => d.all)) { notes.add(`"${key[0]}" is not kept, because it ran a command. Say inside it which files that depends on: await depends("src/**")`); return {}; }
      fs.mkdirSync(KNOWN, { recursive: true }); writeJson(path.join(KNOWN, `${sha(JSON.stringify(key), 24)}.json`), { name: key[0], at: now(), by: me, looked: [...new Map(looked.map((d) => [JSON.stringify(d), d])).values()], value }); return {};
    },
  };
  const cell = path.join(import.meta.dirname, 'cell.mjs'), done = await new Promise((end) => {
    const c = fork(cell, [], { execArgv: ['--permission', `--allow-fs-read=${cell}`], serialization: 'advanced', silent: true, env: { SystemRoot: process.env.SystemRoot || '', NODE_NO_WARNINGS: '1' } }); let err = '';
    going.add(c); c.stderr.on('data', (d) => { err += d; });
    c.on('message', async (m) => {
      if (m.ready) return c.send({ code, keep: readJson(store, {}) });
      if (m.end) return end(m.end);
      let r; try { r = await within(who, () => can[m.what](...m.args)); } catch (e) { r = { error: e instanceof Problem ? e.message : `${m.what} failed: ${e?.message || e}` }; }
      if (c.connected) c.send({ id: m.id, ...r });
    });
    c.on('exit', (n) => { going.delete(c); end({ error: `The program ended with ${n}: ${err.trim().slice(0, 500)}`, printed: [] }); });
  });
  if (done.keep && done.keep !== '{}') { fs.mkdirSync(DO, { recursive: true }); write(store, done.keep); }
  const out = [...(done.printed || []), done.value || ''].filter(Boolean).join('\n'), back = trim(out, { max: need('answer.size', budget), command: 'cat' }) || out;
  count('do', { steps, saved: Math.max(0, seen - cost(back)) });
  const said = [back, changed.length && (done.error || !back) ? `Changed: ${[...new Set(changed)].join(', ')}` : '', ...notes, done.error && `${done.error}\n${plural(steps, 'step was', 'steps were')} done before that${changed.length ? '' : ', nothing was changed'}. What stands in keep is still there.`].filter(Boolean).join('\n');
  if (done.error) throw new Problem(said);
  return said || `Done, ${plural(steps, 'step')}. The program returned nothing.`;
}

export const ABOUT = `The program is JavaScript, given as the text. Top level await works, so do loops, conditions and Promise.all. Nothing but these exists in it:
await files("src/**/*.cs")            paths
await read(file, from, to)            text; the lines are optional
await grep(/regex/ or "text", glob, around)   [{ file, line, text }]
await h("uses Name")                  any command of h
await ask(question, text, { shape })  { answer, quotes, proven }: somebody else reads the text and answers; use it for long texts, and never return them
await askAll(question, glob, { each })          [{ file, line, quote, what }]: the same for many files at once. They find places, they don't judge: narrow questions find more, and each place still needs your look
await known(name, async (x) => {...}, x)      worked out once for everybody, and again only when a file it read has changed
await sh(command, { cwd, minutes, powershell })   { ok, code, out, err }
await edit(file, old, new, { all }), await write(file, text)
keep.x = ...                          stays for your next program; --as <name> shares it with whoever goes on
print(...), return ...                all that comes back to you
Return conclusions with file:line. What you must judge yourself comes back whole, once, without what lies around it. A result of nothing needs its proof: also return how many were looked at and what was left out. sh, edit and write need a shell: node .harness/h.mjs do, with the program as a quoted heredoc (PowerShell: @' ... '@ | node .harness/h.mjs do). Through the tool h a program looks, asks and remembers.`;
