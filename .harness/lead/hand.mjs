// Tier 1 opens engines in state/hand.json. The book and job rooms live under state/hand.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { caller } from '../core/call.mjs';
import { send } from '../core/seats.mjs';
import { agentFile, agentMeta, follow } from '../core/transcript.mjs';
import { alive, appendLine, isInside, LEDGER, Problem, readJson, readLines, ROOT, sha, STATE, withLock, write } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { checkText, native, references } from '../prove/check.mjs';
import { adapters, detach, grokConfig, runEngine } from '../run/hand.mjs';
import { key as deepseekKey } from './deepseek.mjs';
import { noteAgent, stopped } from './minds.mjs';
import { count } from './meter.mjs';

const STORE = path.join(STATE, 'hand'), BOOK = path.join(STORE, 'book.jsonl'), CONFIG = path.join(STATE, 'hand.json');
const JOB = /^hand-[a-f0-9]{12}$/, WORD = /^[a-z0-9][\w.-]{0,63}$/i, MIN = 60000;
const usage = 'hand <engine|auto> --brief <file> --in <folder> --kind <kind> [--name --model --effort --read --minutes] | hand more <job> "<correction>" | hand list [kind] | hand judge <job> kept|mended|thrown "<why>"';
const busy = (j) => j.status === 'queued' || j.status === 'running';
const book = (row) => appendLine(BOOK, row);
const transactions = (fn) => withLock('hand-book', () => fn(history()));
const turnDir = (j) => path.join(STORE, j.id, String(j.turn));
const roomOf = (j) => path.join(STORE, j.id, 'room');
const line = (s) => String(s).replace(/\s+/g, ' ').trim();
const total = (x) => (x?.input || 0) + (x?.output || 0);
const worths = ['kept', 'mended', 'thrown'];
const percent = (n) => `${n.toFixed(1)}%`;

function history() {
  const jobs = new Map(), runs = [], allocations = new Map();
  for (const row of readLines(BOOK)) {
    const was = jobs.get(row.id);
    if (row.event === 'run') { runs.push(row); continue; }
    if (row.event === 'allocation') { allocations.set(runKey(row), row.used); continue; }
    if (row.event === 'judge') { if (was) jobs.set(row.id, { ...was, judgment: row.worth }); continue; }
    jobs.set(row.id, { ...was, ...row });
  }
  return { jobs, runs, allocations };
}
const runKey = (r) => JSON.stringify([r.id, r.turn, r.engine, r.model || '']);
function bookRun(row, { runs, allocations }) {
  book(row);
  const provider = [...runs.filter((r) => r.engine === row.engine), row];
  for (const [r, used] of shares(provider)) {
    if (!Object.keys(used).length || JSON.stringify(used) === JSON.stringify(allocations.get(runKey(r)))) continue;
    book({ event: 'allocation', id: r.id, turn: r.turn, engine: r.engine, model: r.model, used });
  }
}

function setup() {
  const local = readJson(CONFIG, null);
  if (fs.existsSync(CONFIG) && (!local || typeof local !== 'object' || Array.isArray(local))) throw new Problem('The local hand configuration cannot be read.');
  const config = local || {};
  const list = config.engines || [], words = config.privateWords || [];
  if (!Array.isArray(list) || !Array.isArray(words) || words.some((w) => typeof w !== 'string' || !w.trim())) throw new Problem('Hand needs an engine list and a list of private words.');
  const keys = new Set(), engines = [];
  for (const e of list) {
    if (!e || !['codex', 'grok', 'claude', 'deepseek'].includes(e.engine) || (e.model !== undefined && !WORD.test(e.model))) throw new Problem('Hand has an invalid engine entry.');
    const id = engineId(e);
    if (keys.has(id)) throw new Problem('Hand has a duplicate engine entry.');
    keys.add(id);
    if (adapters[e.engine].args && e.open && (!path.isAbsolute(e.file || '') || !path.isAbsolute(e.home || '') || !Number.isInteger(e.slots) || e.slots < 1
      || (e.args !== undefined && (!Array.isArray(e.args) || e.args.some((x) => typeof x !== 'string')))
      || (e.engine === 'grok' && (!Array.isArray(e.plugins) || e.plugins.some((x) => typeof x !== 'string')))
      || (e.effort !== undefined && !WORD.test(e.effort)))) throw new Problem(`Tier 1 needs to complete the ${e.engine} configuration.`);
    if (e.cost !== undefined && (typeof e.cost !== 'number' || e.cost < 0 || !Number.isFinite(e.cost))) throw new Problem('Hand engine costs must be nonnegative numbers.');
    engines.push({ ...e, args: e.args || [] });
  }
  for (const model of ['haiku', 'sonnet']) if (!keys.has(`claude/${model}`)) engines.push({ engine: 'claude', model, open: true });
  if (!engines.some((e) => e.engine === 'deepseek')) engines.push({ engine: 'deepseek', open: false });
  return { engines, words };
}
function engineId(e) { return e.model ? `${e.engine}/${e.model}` : e.engine; }
const stat = (p) => fs.statSync(p, { throwIfNoEntry: false });
const regular = (p) => stat(p)?.isFile();
const privatePath = /(?:^|[^\w.])\.harness[\\/](?:ledger|state)(?=[\\/\s"'\x60.,;:)]|$)/i;
const tests = [
  [privatePath, 'harness ledger or state'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/i, 'mail address'],
  [/-----BEGIN (?:[A-Z ]* )?PRIVATE KEY-----|\b(?:sk|xai|key|gh[porsu]|github_pat|xox[baprs])[-_][\w-]{12,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/i, 'key or token'],
  [/\b(?:bearer\s+[^\s"'\x60,;]{8,}|[\w-]*(?:secret|token|api[-_ ]?key|access[-_ ]?key|password|passwd)["']?\s*[:=]\s*["']?[^\s"'\x60,;]{4,})/i, 'key or token'],
  [/\b(?:login|user(?:name|[-_]id)?|account(?:[-_]name)?)["']?\s*[:=]\s*["']?[\w.\\/-]+|\b(?:https?|ssh|ftp):\/\/[^/@\s]+@|(?:^|[\\/])(?:Users|home)[\\/][\w.-]+/i, 'login'],
  [/\b[A-Z][A-Z0-9_-]+\\[a-z][\w-]*(?=\s|$)/, 'login'],
];
function privateKind(text, words) {
  const hit = tests.find(([pattern]) => pattern.test(text));
  if (hit) return hit[1];
  const lower = text.toLowerCase();
  return words.some((word) => lower.includes(word.toLowerCase())) ? 'configured private word' : '';
}
function forbid(label, kind) { throw new Problem(`Hand sent nothing. ${label} contains ${kind}.`); }
function gate(text, label, words) {
  const kind = privateKind(text, words);
  if (kind) forbid(label, kind);
}
function privateFile(file) {
  return privatePath.test(file) || [LEDGER, STATE].some((dir) => isInside(file, dir) || (fs.existsSync(dir) && isInside(file, fs.realpathSync(dir))));
}
function checkedFile(file, label, words) {
  if (privateFile(file) || privateFile(fs.realpathSync(file))) forbid(label, 'harness ledger or state');
  const bytes = fs.readFileSync(file);
  let text;
  try {
    const utf16 = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    text = new TextDecoder(utf16, { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error();
  } catch { forbid(label, 'data that cannot be inspected as text'); }
  gate(text, label, words);
  return { text, bytes };
}

function named(text, folder, words, previous = []) {
  const candidates = new Set();
  for (const r of references(text)) {
    candidates.add(r.raw);
    const p = native(r.raw);
    if (p && !/^[\\/]{2}/.test(p) && !path.isAbsolute(p) && !stat(path.resolve(folder, p)) && stat(path.resolve(ROOT, p))) {
      candidates.add(path.resolve(ROOT, p));
    }
  }
  for (const m of text.matchAll(/`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|[^\s`"'<>|,;()[\]{}]+/g)) {
    candidates.add((m[1] || m[2] || m[3] || m[0]).replace(/[.,!?]+$/, '').replace(/:\d+(?:-\d+)?$/, ''));
  }
  for (const m of text.matchAll(/\]\(<?([^>\r\n)]+)>?\)/g)) {
    try { candidates.add(decodeURIComponent(m[1])); } catch { candidates.add(m[1]); }
  }
  const files = new Map();
  const add = (file) => {
    const relative = path.relative(folder, file), label = privateKind(relative, words) ? 'a named file' : relative;
    gate(relative, label, words);
    if (!isInside(file, folder) || !isInside(fs.realpathSync(file), folder)) forbid(label, 'a path outside the task folder');
    if (privateFile(file) || privateFile(fs.realpathSync(file)) || /(^|[\\/])(?:\.git|\.grok)(?:[\\/]|$)/i.test(relative)) forbid(label, 'a private record or engine configuration path');
    if (files.has(relative)) return;
    const info = fs.lstatSync(file);
    if (info.isSymbolicLink()) forbid(label, 'a symbolic link');
    if (info.isDirectory()) {
      for (const entry of fs.readdirSync(file)) add(path.join(file, entry));
    } else if (info.isFile()) {
      files.set(relative, checkedFile(file, label, words).bytes);
    } else forbid(label, 'a file type that cannot be inspected');
  };
  for (const relative of previous) {
    const file = path.resolve(folder, relative);
    if (!stat(file)) throw new Problem('Hand sent nothing. A previously named file is missing.');
    add(file);
  }
  for (const raw of candidates) {
    if (!raw || raw.length > 4096 || /[<>|\0]/.test(raw) || /^\w+:\/\//.test(raw)) continue;
    if (/^[\\/]{2}[^\\/]/.test(raw)) forbid('a named file', 'a network or device path');
    const p = native(raw);
    if (!p) continue;
    if (/[*?]/.test(p)) {
      if (!/[\\/]/.test(p) || path.isAbsolute(p) || p.split(/[\\/]/).includes('..')) continue;
      for (const match of fs.globSync(p.replaceAll('\\', '/'), { cwd: folder })) add(path.resolve(folder, match));
    } else {
      const full = path.resolve(folder, p);
      if (full !== folder && stat(full)) add(full);
    }
  }
  return files;
}

async function inspect(text, label, folder, words, previous = []) {
  gate(text, label, words);
  const files = named(text, folder, words, previous);
  const bad = await checkText(text, { cwd: folder, names: false, hedges: false });
  if (bad.length) throw new Problem(`Hand brief check failed.\n- ${bad.join('\n- ')}`);
  return files;
}

function argument(o, key, rule) {
  if (o[key] === undefined) return '';
  if (typeof o[key] !== 'string' || !o[key].trim() || (rule && !rule.test(o[key]))) throw new Problem(`Hand needs a valid --${key}.`);
  return o[key];
}
function lookup(jobs, id) {
  const exact = jobs.get(id);
  if (exact) return exact;
  const matches = [...jobs.values()].filter((j) => j.name === id);
  if (matches.length !== 1) throw new Problem(matches.length ? 'Several hand jobs have that name. Use the job ID.' : 'That hand job is unknown.');
  return matches[0];
}
function allowed(j, who) {
  if (who.id && (j.parent !== who.id || j.session !== who.session)) throw new Problem('Only the starter or tier 1 may change this hand job.');
}
const note = (j) => ({ agent_id: j.id, agent_type: 'worker', session_id: j.session, transcript_path: j.transcript });
const record = (j) => j.transcript ? agentFile(j.transcript, j.id) : path.join(STORE, j.id, 'record.jsonl');

async function launch(j) {
  try { await detach(j.id); } catch {
    complete(j, { status: 'failed', why: 'detached hand runner could not start' });
    throw new Problem(`${j.id} failed. The detached runner could not start.`);
  }
  return `${j.id} (${j.name}) queued. Its report will arrive by letter.`;
}

async function start(e, o, who) {
  const { engines, words } = setup();
  const brief = argument(o, 'brief'), input = argument(o, 'in'), kind = argument(o, 'kind', WORD);
  if (!brief || !input || !kind || (e !== 'auto' && !engines.some((x) => x.engine === e))) throw new Problem(`Write h ${usage}`);
  const base = who.cwd || ROOT, source = path.resolve(base, brief), folderPath = path.resolve(base, input);
  if ([source, folderPath].some((p) => /^[\\/]{2}/.test(p))) throw new Problem('Hand needs a local brief and task folder.');
  if (!regular(source) || !stat(folderPath)?.isDirectory()) throw new Problem('Hand needs an existing brief file and task folder.');
  const folder = fs.realpathSync(folderPath), label = path.basename(brief);
  gate(label, 'brief file name', words);
  if (privateFile(folder)) forbid('task folder', 'harness ledger or state');
  const { text } = checkedFile(source, label, words);
  if (!text.trim()) throw new Problem('Hand needs a brief with a task.');
  const files = await inspect(text, label, folder, words);
  const name = argument(o, 'name', WORD) || 'task', model = argument(o, 'model', WORD), effort = argument(o, 'effort', WORD);
  for (const v of [kind, name, model, effort]) gate(v, 'a hand option', words);
  const minutes = Number(argument(o, 'minutes', /^\d+(?:\.\d+)?$/) || 90);
  if (minutes <= 0 || minutes > 90 || (o.read !== true && o.read !== undefined)) throw new Problem('Hand takes --read and a time limit greater than 0 and at most 90 minutes.');
  if (e === 'grok' && !o.read) throw new Problem('Grok requires --read.');
  const j = { id: `hand-${randomUUID().replaceAll('-', '').slice(0, 12)}`, event: 'job', name, requested: e,
    folder, model, effort, kind, minutes, read: !!o.read, files: [...files.keys()], label, turn: 1, queued: Date.now(),
    status: 'queued', parent: who.id || '', session: who.session || '', transcript: who.transcript || '' };
  write(path.join(turnDir(j), 'prompt.md'), text);
  transactions(() => book(j));
  return launch(j);
}

async function more(o, who) {
  const [, id, ...correction] = o._, text = correction.join(' ').trim();
  if (!text) throw new Problem('Write h hand more <job> "<correction>".');
  const { words } = setup(), old = lookup(history().jobs, id);
  allowed(old, who);
  if (!JOB.test(old.id) || busy(old) || !old.resume) throw new Problem('This hand job has no idle outside session to resume.');
  const files = await inspect(text, 'correction', old.folder, words, old.files);
  const j = transactions(({ jobs }) => {
    const j = jobs.get(old.id);
    if (busy(j) || j.turn !== old.turn) throw new Problem('Resume a finished hand job.');
    const next = { ...j, event: 'queue', status: 'queued', judgment: null, why: '', pid: 0, turn: j.turn + 1, queued: Date.now(), files: [...files.keys()] };
    write(path.join(turnDir(next), 'prompt.md'), text);
    book(next);
    return next;
  });
  return launch(j);
}

function complete(j, result) {
  transactions(({ jobs }) => {
    const current = jobs.get(j.id);
    if (!current || !busy(current) || current.turn !== j.turn) return;
    const detail = result.why ? `failed (${result.why})` : 'done';
    if (j.session) send(j.parent, j.session, `Hand ${j.id} (${j.name}) ${detail}${result.engine ? ` on ${result.engine}` : ''}.${result.text ? `\n\n${result.text}` : ''}`);
    book({ id: j.id, event: 'end', pid: 0, attempt: null, ended: Date.now(), ...result, text: undefined });
  });
}

function mend(jobs) {
  for (const j of jobs.values()) {
    if (j.engine === 'claude' || !busy(j) || (j.pid ? alive(j.pid) : Date.now() - j.queued < MIN)) continue;
    complete(j, { status: 'failed', why: 'detached hand runner disappeared' });
  }
}

export function pending(session, parent = null) {
  const { jobs } = history();
  mend(jobs);
  return [...history().jobs.values()].filter((j) => JOB.test(j.id) && busy(j) && j.session === session && (parent === null || j.parent === parent));
}
function skip(j, e, why) {
  if (j.session) send('', j.session, `Hand ${j.id} skipped ${engineId(e)}. ${line(why)}.`);
}
function unavailable(e, j) {
  if (e.engine === 'deepseek' && !deepseekKey()) return 'no DeepSeek key is set';
  if (!e.open) return 'closed by tier 1';
  if (!adapters[e.engine].args) return 'starts through the native seat';
  if (e.engine === 'grok' && !j.read) return 'Grok requires --read';
  return '';
}
const windows = (balance, now = Date.now()) => Object.entries(balance).filter(([, r]) => r?.resets > now || r?.resets === null);
const fullLimit = (balance) => windows(balance).find(([, r]) => r.used >= 100)?.[0];
async function balance(e, room) {
  try { return (await adapters[e.engine].balance(e, room)) || {}; } catch { return {}; }
}

function reserve(j, e) {
  return transactions(({ jobs }) => {
    if (running(jobs, e.engine, j.id) >= e.slots) return 'all slots are full';
    book({ id: j.id, event: 'claim', attempt: { ...e, model: j.resume ? j.resume.engine.model : j.model || e.model } });
    return '';
  });
}
const running = (jobs, engine, except) => [...jobs.values()]
  .filter((j) => j.id !== except && busy(j) && j.attempt?.engine === engine && j.pid && alive(j.pid)).length;

async function choicesFor(j, engines, jobs, runs) {
  if (j.resume) return engines.filter((e) => engineId(e) === j.resume.configured);
  if (j.requested !== 'auto') {
    const matches = engines.filter((e) => e.engine === j.requested);
    return [matches.find((e) => e.model === j.model) || matches.find((e) => e.open) || matches[0]].filter(Boolean);
  }
  const live = {}, eligible = [];
  const outside = engines.filter((e) => adapters[e.engine].args);
  for (const e of outside) {
    const why = unavailable(e, j) || (running(jobs, e.engine, j.id) >= e.slots ? 'all slots are full' : '');
    if (why) skip(j, e, why);
    else eligible.push(e);
  }
  await Promise.all(eligible.map(async (e) => {
    const room = roomOf(j);
    if (e.engine === 'grok') grokConfig(room, e.plugins);
    live[e.engine] = await balance(e, room);
  }));
  return order(eligible, j.kind, jobs, runs, live).filter((e) => {
    const limit = fullLimit(live[e.engine]);
    if (limit) skip(j, e, `${limit} balance is exhausted`);
    return !limit;
  });
}

function reportRecord(j, e, prompt, result, ended) {
  const file = record(j), timestamp = new Date(ended).toISOString();
  const id = `${j.id}-${j.turn}-${e.engine}`, model = e.model || e.engine;
  const user = (content) => ({ timestamp, type: 'user', message: { role: 'user', content } });
  const assistant = (suffix, content, usage) => ({ timestamp, type: 'assistant', message: { id: id + suffix, model, role: 'assistant', content, usage } });
  const calls = (result.calls || []).flatMap((c, i) => {
    const tool = `${id}-tool-${i}`;
    return [assistant(`-${i}`, [{ type: 'tool_use', id: tool, name: c.name, input: c.input }]),
      user([{ type: 'tool_result', tool_use_id: tool, is_error: !c.ok, content: '' }])];
  });
  const step = assistant('', [{ type: 'text', text: result.text || result.why }], {
    input_tokens: Math.max(0, (result.input || 0) - (result.cached || 0)), cache_read_input_tokens: result.cached || 0, output_tokens: result.output || 0,
  });
  appendLine(file, user(prompt), ...calls, step);
}

async function attempt(j, e, prompt, files) {
  const room = roomOf(j), dir = turnDir(j);
  if (e.engine === 'grok') {
    grokConfig(room, e.plugins);
    for (const [relative, bytes] of files) write(path.join(room, relative), bytes);
  }
  const before = await balance(e, room), limit = fullLimit(before);
  if (limit) return { skipped: `${limit} balance is exhausted` };
  const start = Date.now(), promptFile = path.join(room, '.grok', 'task.md');
  const task = `${prompt}\n\nStart your report with DONE, PARTIAL, BLOCKED or UNKNOWN. Include the checks you ran and what remains unproven.\n`;
  if (e.engine === 'grok') write(promptFile, task);
  const sandbox = j.read ? 'read-only' : 'workspace-write';
  const report = path.join(dir, `${e.engine}-report.md`);
  let result;
  try {
    result = await runEngine(e, { room, folder: j.folder, promptFile, prompt: task, report, sandbox, session: j.resume?.session,
      model: e.model, effort: e.effort, minutes: j.minutes, events: path.join(dir, `${e.engine}-events.jsonl`) });
  } catch { result = { why: 'adapter could not run', text: '', calls: [] }; }
  const after = await balance(e, room), end = Date.now();
  if (result.text && !result.why) {
    const bad = await checkText(result.text, { cwd: e.engine === 'grok' ? room : j.folder, calls: result.calls, status: true });
    count('report-checked');
    if (bad.length) {
      count('report-unfixed');
      result.why = `report check failed (${bad.length} ${bad.length === 1 ? 'finding' : 'findings'})`;
      result.text += `\n\nReport check\n- ${bad.join('\n- ')}`;
    }
  }
  reportRecord(j, e, prompt, result, end);
  transactions((state) => bookRun({ id: j.id, event: 'run', turn: j.turn, engine: e.engine, model: e.model, kind: j.kind,
    start, end, before, after, input: result.input || 0, output: result.output || 0, cached: result.cached || 0, why: result.why }, state));
  return result;
}

export async function work(id) {
  if (!JOB.test(id || '')) return;
  const j = transactions(({ jobs }) => {
    const j = jobs.get(id);
    if (j?.status !== 'queued') return null;
    const owned = { ...j, event: 'owner', pid: process.pid, status: 'running' };
    book(owned);
    return owned;
  });
  if (!j) return;
  let result = { status: 'failed', why: 'no outside engine could take the task' };
  try {
    const { engines, words } = setup();
    const prompt = fs.readFileSync(path.join(turnDir(j), 'prompt.md'), 'utf8');
    const files = await inspect(prompt, j.turn === 1 ? j.label : 'correction', j.folder, words, j.files);
    const { jobs, runs } = history();
    const choices = await choicesFor(j, engines, jobs, runs);
    noteAgent('start', note(j), { task: j.kind, parent: j.parent, use: j.id });
    for (const config of choices) {
      const e = j.resume?.engine || { ...config, model: j.model && (j.requested !== 'auto' || config === choices[0]) ? j.model : config.model, effort: j.effort || config.effort };
      const why = unavailable(config, j) || reserve(j, config);
      if (why) {
        result = { status: 'failed', why, engine: e.engine };
        if (j.requested === 'auto' && !j.resume) skip(j, config, why);
        continue;
      }
      const run = await attempt(j, e, prompt, files).catch(() => ({ why: 'adapter could not finish' }));
      const whyFailed = run.skipped || run.why;
      result = { status: whyFailed ? 'failed' : 'done', why: whyFailed || '', engine: e.engine, model: e.model, text: run.text,
        ...(run.session && /^[\w-]{1,160}$/.test(run.session) ? { resume: { session: run.session, engine: e, configured: engineId(config) } } : {}) };
      if (!whyFailed || j.requested !== 'auto' || j.resume) break;
      skip(j, config, whyFailed);
      transactions(() => book({ id: j.id, event: 'release', attempt: null }));
    }
  } catch (error) {
    result.why = error instanceof Problem ? line(error.message) : 'hand runner could not finish';
  }
  try { stopped(note(j), result.status === 'done' ? 'DONE' : 'FAILED'); } finally { complete(j, result); }
}

// One provider can have several time windows and several models. Attribute each observed
// increase once, across the runs active in that interval, using their reported token totals.
export function shares(runs) {
  const result = new Map(), groups = new Map();
  for (const r of runs) {
    result.set(r, {});
    for (const [period, before] of Object.entries(r.before || {})) {
      const after = r.after?.[period];
      if (!before.resets || before.resets !== after?.resets || after.used < before.used) continue;
      const group = JSON.stringify([r.engine, period, before.resets]);
      if (!groups.has(group)) groups.set(group, { period, parts: [] });
      groups.get(group).parts.push({ r, before, after });
      result.get(r)[period] = 0;
    }
  }
  for (const { period, parts } of groups.values()) {
    const samples = parts.flatMap((p) => [{ at: p.r.start, used: p.before.used }, { at: p.r.end, used: p.after.used }])
      .sort((a, b) => a.at - b.at || a.used - b.used);
    let high = samples[0].used;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i], delta = b.used - high;
      if (delta <= 0) continue;
      high = b.used;
      const active = parts.filter((p) => p.r.start <= a.at && p.r.end >= b.at);
      const tokens = active.reduce((sum, p) => sum + total(p.r), 0);
      for (const { r } of active) {
        if (tokens) result.get(r)[period] += delta * total(r) / tokens;
        else if (active.length === 1) result.get(r)[period] += delta;
      }
    }
  }
  return result;
}

function latestBalance(engine, runs) {
  const entries = runs.filter((r) => r.engine === engine).flatMap((r) => [r.before, r.after]).filter(Boolean);
  const latest = {};
  for (const balance of entries) for (const [period, r] of Object.entries(balance)) if (!latest[period] || latest[period].at <= r.at) latest[period] = r;
  return latest;
}
const matching = (r, e) => r.engine === e.engine && (!e.model || r.model === e.model);
const cost = (e) => e.cost ?? (e.model === 'haiku' ? 1 : e.model === 'sonnet' ? 2 : 1);
const average = (rows, fn) => rows.reduce((sum, row) => sum + fn(row), 0) / rows.length;
const judgment = (run, jobs) => {
  const j = jobs.get(run.id);
  return run.why ? 'thrown' : j?.turn === run.turn ? j.judgment : undefined;
};
function quality(e, kind, jobs, runs) {
  const judged = runs.filter((r) => r.kind === kind && matching(r, e)).map((r) => judgment(r, jobs)).filter(Boolean);
  return { n: judged.length, score: judged.length ? average(judged, (w) => w === 'kept' ? 1 : w === 'mended' ? 0.5 : 0) : 0 };
}
function soonest(balance) {
  return windows(balance).map(([, r]) => r).filter((r) => r.resets && r.used < 100)
    .sort((a, b) => a.resets - b.resets || a.used - b.used)[0];
}
function order(engines, kind, jobs, runs, live = {}) {
  const facts = engines.map((e) => {
    const balance = live[e.engine] || latestBalance(e.engine, runs);
    const last = runs.findLast((r) => matching(r, e));
    const n = running(jobs, e.engine);
    return { e, q: quality(e, kind, jobs, runs), soon: soonest(balance),
      unavailable: !e.open || !!fullLimit(balance) || n >= e.slots,
      failing: !!last?.why && Date.now() - last.end < 5 * MIN };
  });
  return facts.sort((a, b) => Number(a.unavailable) - Number(b.unavailable) || Number(a.failing) - Number(b.failing)
    || (a.soon?.resets ?? Infinity) - (b.soon?.resets ?? Infinity)
    || (a.soon?.used ?? 100) - (b.soon?.used ?? 100)
    || (a.q.n >= 3 && b.q.n >= 3 ? b.q.score - a.q.score : 0)
    || cost(a.e) - cost(b.e)).map(({ e }) => e);
}

function utilization(period, r, engine, runs, now) {
  if (!r.resets) return 'reset and pace unknown';
  const current = runs.filter((x) => x.engine === engine).flatMap((x) => [x.before?.[period], x.after?.[period]])
    .filter((x) => x?.resets === r.resets && x.at < r.at && x.at >= now - 30 * MIN).sort((a, b) => a.at - b.at)[0];
  const pace = current ? Math.max(0, (r.used - current.used) / (r.at - current.at)) : null;
  const left = 100 - r.used, expires = new Date(r.resets).toISOString();
  return `resets ${expires}, ${pace === null ? 'pace unknown' : `${percent(Math.max(0, left - pace * Math.max(0, r.resets - now)))} projected unused at reset`}`;
}

async function list(kind) {
  const { engines } = setup(), state = history();
  mend(state.jobs);
  const { jobs, runs } = history(), allocation = shares(runs), now = Date.now();
  const probe = path.join(STORE, 'usage-room'), live = {};
  await Promise.all(engines.filter((e, i) => e.open && engines.findIndex((x) => x.engine === e.engine && x.open) === i)
    .map(async (e) => {
      if (e.engine === 'grok') grokConfig(probe, e.plugins);
      live[e.engine] = await balance(e, probe);
    }));
  const kinds = kind ? [kind] : runs.length ? [...new Set(runs.map((r) => r.kind))] : ['other'];
  const outside = engines.filter((e) => e.open && adapters[e.engine].args);
  const ranked = (k) => order(outside, k, jobs, runs, live).filter((e) => !fullLimit(live[e.engine] || {}));
  const selectable = engines.filter((e) => e.open && (adapters[e.engine].args || e.engine === 'claude'));
  const advice = selectable.flatMap((e) => fullLimit(live[e.engine] || {}) ? [] :
    windows(live[e.engine] || {}).filter(([, r]) => r.resets && r.used < 100).map(([p, r]) => ({ e, p, r })))
    .sort((a, b) => a.r.resets - b.r.resets || a.r.used - b.r.used)[0];
  const alternatives = selectable.filter((e) => e !== advice?.e && e.engine !== advice?.e.engine);
  const dear = kinds.flatMap((k) => alternatives.filter((e) => quality(e, k, jobs, runs).score > 0)
    .map((e) => ({ k, e }))).sort((a, b) => cost(b.e) - cost(a.e))[0];
  const out = [advice ? `Advice. Use ${engineId(advice.e)} first (${percent(100 - advice.r.used)} left in its ${advice.p} window, which resets soonest)${dear ? ` for ${dear.k}, which would otherwise use ${engineId(dear.e)}` : ' for work with the dearest alternative'}.`
    : 'Advice. Compare the cheapest eligible engines on a small task while balance readings are unavailable.'];
  for (const e of engines) {
    const deep = e.engine === 'deepseek', hasKey = !deep || !!deepseekKey(), open = e.open && hasKey;
    const running = [...jobs.values()].filter((j) => busy(j) && (matching(j.attempt || {}, e) || (e.engine === 'claude' && matching(j, e)))).length;
    const quota = live[e.engine] || {}, limits = windows(quota, now);
    out.push(`${engineId(e)} ${open ? `open, ${running} running${e.slots ? ` of ${e.slots} slots` : ''}` : `closed${hasKey ? '' : ', no key set'}`}`);
    if (open && deep) out.push(quota.left ? `  ${quota.left} left at last seat reading, percentage and reset unavailable` : '  no balance reading from the seat yet');
    else if (open && !limits.length) out.push('  balance unavailable, no current provider reading known');
    for (const [p, r] of limits) if (open && !deep) out.push(`  ${p} ${percent(100 - r.used)} left, ${utilization(p, r, e.engine, runs, now)}`);
    for (const k of kinds) {
      const rows = runs.filter((r) => matching(r, e) && r.kind === k);
      if (!rows.length) continue;
      const counts = worths.map((w) => `${rows.filter((r) => judgment(r, jobs) === w).length} ${w}`).join(', ');
      const fits = limits.flatMap(([period, r]) => {
        const measured = rows.map((x) => allocation.get(x)[period]).filter((n) => n > 0);
        if (!measured.length || !r.resets) return [];
        const elapsed = average(rows, (x) => Math.max(0, x.end - x.start));
        return [Math.floor(Math.min((100 - r.used) / average(measured, (x) => x), elapsed ? (r.resets - now) / elapsed : Infinity))];
      });
      const seconds = Math.round(average(rows, (r) => r.end - r.start) / 1000);
      const tasks = new Set(rows.map((r) => r.id)).size;
      out.push(`  ${k} ${tasks} tasks (${rows.length} attempts), ${counts}, mean ${seconds}s and ${Math.round(average(rows, total))} tokens, ${fits.length ? `about ${Math.min(...fits)} more jobs fit` : 'jobs left unknown'}`);
    }
  }
  for (const k of kinds) {
    const [first, second] = ranked(k);
    if (!first) continue;
    const q = quality(first, k, jobs, runs);
    out.push(q.n >= 3 ? `${k} proposal. ${engineId(first)} has a ${percent(q.score * 100)} weighted outcome score over ${q.n} judged or failed attempts.`
      : `${k} proposal. Try a cheap comparison with ${engineId(first)}${second ? ` and ${engineId(second)}` : ''}. There are too few judged results.`);
  }
  for (const j of jobs.values()) if (!j.judgment) {
    const last = runs.findLast((r) => r.id === j.id && r.turn === j.turn);
    const use = last ? Object.entries(allocation.get(last)).map(([k, n]) => `${percent(n)} of ${k}`).join(', ') : '';
    out.push(`Unjudged ${j.id} (${j.name}, ${j.kind}) ${j.status}${j.why ? `, ${j.why}` : ''}${use ? `, used ${use}` : ''}`);
  }
  return out.join('\n');
}

const nativeId = (e) => `claude-${sha(`${e.session_id}/${e.agent_id}`, 12)}`;
const nativeModel = (model) => /\bhaiku\b/i.test(model || '') ? 'haiku' : /\bsonnet\b/i.test(model || '') ? 'sonnet' : '';
export function nativeStart(e) {
  if (e.seat || !e.agent_id || !['worker', 'manager'].includes(e.role)) return;
  const model = nativeModel(value(`seat.${e.role}`));
  if (!model) return;
  const id = nativeId(e);
  transactions(({ jobs }) => {
    if (busy(jobs.get(id) || {}) || jobs.get(id)?.judgment) return;
    const start = Date.now();
    const parent = e.transcript_path ? agentMeta(e.transcript_path, e.agent_id)?.parentAgentId || '' : '';
    book({ event: 'native-start', id, name: e.agent_id, session: e.session_id, parent, status: 'running',
      kind: e.role, turn: (jobs.get(id)?.turn || 0) + 1, engine: 'claude', model, start, before: adapters.claude.balance() });
  });
}
export function nativeEnd(e, cut = false) {
  if (e.seat || !e.agent_id) return;
  const id = nativeId(e);
  transactions((state) => {
    const j = state.jobs.get(id);
    if (j?.status !== 'running') return;
    const f = follow(e.agent_transcript_path || agentFile(e.transcript_path, e.agent_id));
    const model = nativeModel(f.last?.model) || j.model, kind = /^kind:\s*([\w.-]+)/im.exec(f.prompt)?.[1] || j.kind;
    const steps = [...f.steps.values()].filter((x) => !x.at || x.at >= j.start);
    const status = /^\s*(?:[#*]+\s*)?(DONE|PARTIAL|BLOCKED|UNKNOWN)\b/i.exec(e.last_assistant_message || '')?.[1]?.toUpperCase();
    const why = cut ? 'worker ended before reporting' : status === 'DONE' ? '' : status ? `report says ${status.toLowerCase()}` : 'report has no done status';
    const end = Date.now();
    bookRun({ event: 'run', id, turn: j.turn, engine: 'claude', model, kind, start: j.start, end, before: j.before, after: adapters.claude.balance(),
      input: steps.reduce((n, x) => n + x.input + x.read + x.write, 0), cached: steps.reduce((n, x) => n + x.read, 0),
      output: steps.reduce((n, x) => n + x.output, 0), why }, state);
    book({ event: 'end', id, model, kind, status: why ? 'failed' : 'done', why, ended: end });
  });
}

export const command = { use: usage, flags: ['read'], run: hand };
export async function hand(o, who = caller()) {
  const [action, id, worth, ...why] = o._;
  if (action === 'list') {
    if (id && !WORD.test(id)) throw new Problem('Hand needs a valid kind.');
    return list(id || argument(o, 'kind', WORD));
  }
  if (action === 'more') return more(o, who);
  if (action === 'judge') return transactions(({ jobs }) => {
    const j = lookup(jobs, id);
    allowed(j, who);
    if (!worths.includes(worth) || !why.join(' ').trim()) throw new Problem('Write h hand judge <job> kept|mended|thrown "<why>".');
    if (busy(j) || j.judgment) throw new Problem('Judgment needs a finished, unjudged job.');
    book({ event: 'judge', id: j.id, at: Date.now(), worth, why: line(why.join(' ')) });
    return `${j.id} judged ${worth}.`;
  });
  return start(action, o, who);
}
