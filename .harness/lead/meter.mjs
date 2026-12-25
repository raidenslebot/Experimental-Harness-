// Counts what the work costs and where it goes wrong, from the app's own transcripts and the harness's event log.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caller } from '../core/call.mjs';
import { beat } from '../core/pulse.mjs';
import { addUse, agentFile, events, follow, isAgentFile, placeOf, textOf } from '../core/transcript.mjs';
import { appendLine, HOME, now, plural, Problem, readLines, ROOT, short, STATE } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { condensingLines } from './condensing.mjs';
import { costs } from './deepseek.mjs';

const EVENTS = path.join(STATE, 'events.jsonl');
const PRICES = path.join(HOME, 'prices.jsonl');
export const prices = () => readLines(PRICES);
export const count = (kind, data = {}) => { const who = caller(); try { appendLine(EVENTS, { t: Date.now(), k: kind, ...(who.id ? { by: who.id, role: who.role } : {}), ...(who.session ? { s: who.session } : {}), ...data }); } catch { /* counting must never break a session */ } };

// What a mind has used of its budget: new input, cache writes and output. Reading the cache is not counted, because every
// step reads everything again and that alone would use up any budget.
export function spent(transcript, id) {
  const f = follow(agentFile(transcript, id));
  let used = 0;
  for (const s of f.steps.values()) used += s.input + s.write + s.output;
  return { used, context: f.last ? f.last.input + f.last.read + f.last.write : 0, steps: f.steps.size, last: f.last };
}
// 0 or undecided means no limit.
export const budgetFor = (role) => value(`budget.${role}`) || 0;

// This project's transcript folders, or with every: true those of all projects on this computer.
export function transcriptDirs(every = false) {
  const base = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  if (every) { try { return fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(base, e.name)); } catch { /* fall back to this project */ } }
  const seen = new Set(readLines(path.join(STATE, 'transcripts.jsonl')).map((x) => x.dir));
  seen.add(path.join(base, ROOT.replace(/[^A-Za-z0-9]/g, '-')));
  return [...seen].filter((d) => fs.existsSync(d));
}
export function* transcripts(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* transcripts(p); else if (e.name.endsWith('.jsonl')) yield p;
  }
}

// Prices change, so none are built in. Whoever looks one up records it with its source.
export function setPrice(model, o = {}) {
  const usage = 'Write: h price <seat id> --in <$> --read <$> --write <$> --out <$> --source <url>, in dollars per million. If a full mind costs more, add --above <size> --in2 <$> --read2 <$> --write2 <$> --out2 <$>';
  const n = (x) => { const v = Number(o[x]); if (o[x] === undefined || o[x] === true || !Number.isFinite(v)) throw new Problem(`--${x} is missing. ${usage}`); return v; };
  if (!model || !o.source || o.source === true) throw new Problem(usage);
  const e = { at: now(), model, in: n('in'), read: n('read'), write: n('write'), out: n('out'), source: o.source };
  if (o.above) e.over = { above: n('above'), in: n('in2'), read: n('read2'), write: n('write2'), out: n('out2') };
  appendLine(PRICES, e);
  return `Recorded the price of ${model}.`;
}
// What one request is charged by, and the dollars it cost; null when the price of its model is not recorded.
export function priceOf(model, u, list = prices()) {
  const p = list.findLast((x) => model === x.model || model?.startsWith(`${x.model}-`) || model?.startsWith(`${x.model}[`));
  if (!p) return null;
  return p.over && u.input + u.read + u.write > (p.over.above ?? p.over.tokens) ? p.over : p;
}
export function costOf(model, u, list = prices()) { const q = priceOf(model, u, list); return q && (u.input * q.in + u.read * q.read + u.write * q.write + u.output * q.out) / 1e6; }

// Steps that DeepSeek answered. They take nothing from the plan, so they are counted apart.
export const isForeign = (model) => /^deepseek/i.test(model || '');
// Names as they are spoken here: the seat and its number, without the maker's prefix.
export const named = (model) => String(model || '?').replace(/^claude-/, '').replace(/-\d{8}$/, '');
const mid = (a, q = 0.5) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const WRONG_PATH = /does not exist|no such file|cannot find (?:the )?(?:path|file)|could not find (?:a part of )?the (?:path|file)|ENOENT|(?:file|path) not found/i;

export function measure({ since = 0, session } = {}) {
  const groups = new Map(), reads = new Map(), seen = new Set(), unpriced = new Set(), tools = new Map(), list = prices();
  const m = { transcripts: 0, agents: 0, compactions: 0, calls: 0, failed: 0, wrongPath: 0, dollars: 0, apart: 0 };
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (fs.statSync(file).mtimeMs < since || (session && !file.includes(session))) continue;
    const agent = isAgentFile(file), names = new Map(), mine = new Map();
    m.transcripts += 1;
    if (agent) m.agents += 1;
    for (const e of events(file, { from: placeOf(file, since) })) {
      if (Date.parse(e.timestamp) < since) continue;
      if (e.type === 'system' && e.subtype === 'compact_boundary') m.compactions += 1;
      addUse(mine, e);
      for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (b.type === 'tool_use') { m.calls += 1; if (b.name === 'Read') names.set(b.id, b); tools.set(b.name, (tools.get(b.name) || 0) + 1); }
        if (b.type !== 'tool_result') continue;
        const c = names.get(b.tool_use_id);
        if (b.is_error) { m.failed += 1; if (WRONG_PATH.test(textOf(b.content))) m.wrongPath += 1; }
        if (c?.name === 'Read' && !b.is_error) { const r = reads.get(c.input.file_path) || { by: new Set(), size: 0 }; r.by.add(file); r.size += JSON.stringify(b.content || '').length; reads.set(c.input.file_path, r); }
      }
    }
    let steps = 0;
    for (const [id, u] of mine) {
      if (steps++ % 256 === 0) beat();
      if (seen.has(id)) continue;
      seen.add(id);
      const key = `${agent ? 'others' : 'tier 1'} ${named(u.model)}`;
      const g = groups.get(key) || { steps: 0, input: 0, read: 0, write: 0, output: 0, dollars: 0, context: [] };
      const d = costOf(u.model, u, list) ?? (isForeign(u.model) ? costs(u.model, u, Date.parse(u.at) || undefined) : null);
      if (d === null) unpriced.add(u.model); else { g.dollars += d; if (isForeign(u.model)) m.apart += d; else m.dollars += d; }
      g.steps += 1; g.input += u.input; g.read += u.read; g.write += u.write; g.output += u.output; g.context.push(u.input + u.read + u.write);
      groups.set(key, g);
    }
  }
  const size = [...reads.values()].reduce((s, r) => s + r.size, 0), again = [...reads.values()].reduce((s, r) => s + r.size * (1 - 1 / r.by.size), 0);
  const sum = (x) => [...groups].filter(([k]) => !isForeign(k.split(' ').at(-1))).map(([, g]) => g).reduce((s, g) => s + g[x], 0);
  return {
    ...m, groups, tools, unpriced: [...unpriced], newTokens: sum('input') + sum('write') + sum('output'),
    cached: pct(sum('read'), sum('read') + sum('input') + sum('write')), failedShare: pct(m.failed, m.calls), wrongPathShare: pct(m.wrongPath, m.failed), rereadShare: pct(again, size),
    shared: [...reads].filter(([, r]) => r.by.size > 1).sort((a, b) => b[1].by.size * b[1].size - a[1].by.size * a[1].size).map(([f, r]) => [f, r.by.size]),
  };
}
// How often each harness action happened, and what it saved.
export function happened(since = 0) {
  const by = {}; let rows = 0;
  for (const e of readLines(EVENTS)) {
    if (rows++ % 256 === 0) beat();
    if (e.t >= since) { const x = by[e.k] || (by[e.k] = { n: 0, saved: 0 }); x.n += 1; x.saved += e.saved || 0; }
  }
  return by;
}

// How long minds stood still. A start keeps its starter until the slowest of the workers it started has ended, and each worker
// that ended sooner lies unread until then. Taken from the calls and their answers in every transcript; null while no start
// has been answered, because then nothing is known and it must not show as zero.
export function held({ since = 0, session } = {}) {
  const asked = new Map(), groups = new Map();
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (session && !file.includes(session)) continue;
    for (const e of events(file, { from: placeOf(file, since) })) {
      const t = Date.parse(e.timestamp), cs = Array.isArray(e.message?.content) ? e.message.content : [];
      for (const b of cs) {
        if (b.type === 'tool_use' && b.name === 'Agent' && t) asked.set(b.id, { t, start: e.message.id || b.id });
        const call = b.type === 'tool_result' && t ? asked.get(b.tool_use_id) : null;
        if (!call || call.t < since) continue;
        const key = `${file}\n${call.start}`;
        groups.set(key, [...(groups.get(key) || []), Math.max(0, t - call.t)]);
        asked.delete(b.tool_use_id);
      }
    }
  }
  let held = 0, unread = 0, answered = 0;
  for (const waits of groups.values()) {
    const longest = Math.max(...waits);
    held += longest; unread += waits.reduce((sum, w) => sum + longest - w, 0); answered += waits.length;
  }
  return answered ? { held, unread, answered } : null;
}
const hours = (ms) => (ms / 36e5).toFixed(1);

export function stats({ days, session } = {}) {
  const since = days ? Date.now() - days * 864e5 : 0;
  const m = measure({ since, session }), h = happened(since), n = (x) => h[x]?.n || 0, saved = (x) => short(h[x]?.saved || 0);
  const out = [
    `${plural(m.transcripts, 'transcript')} (${plural(m.agents, 'mind')} besides tier 1), condensed ${plural(m.compactions, 'time')}, ${short(m.newTokens)} new tokens, ${m.cached}% of all input was still warm${m.dollars ? `, about $${m.dollars.toFixed(2)}` : ''}${m.apart ? `; apart from that $${m.apart.toFixed(2)} at DeepSeek` : ''}`,
    `${plural(m.calls, 'tool call')}, ${m.failedShare}% failed, ${m.wrongPathShare}% of the failures were wrong paths`,
  ];
  for (const [key, g] of [...m.groups].sort((a, b) => b[1].read + b[1].write - a[1].read - a[1].write)) out.push(`${key}: ${plural(g.steps, 'step')}, held per step: median ${short(mid(g.context))}, p90 ${short(mid(g.context, 0.9))}, ${pct(g.context.filter((c) => c > 1e5).length, g.steps)}% of the steps above 100k; new input ${short(g.input + g.write)}, warm input ${short(g.read)}, output ${short(g.output)}${g.dollars ? `, $${g.dollars.toFixed(2)}` : ''}`);
  if (m.shared.length) out.push(`${m.rereadShare}% of the text taken in from files had been taken in by somebody else before; worst: ${m.shared.slice(0, 5).map(([f, c]) => `${path.basename(f)} (${c} minds)`).join(', ')}`);
  out.push(`Harness: ${n('outline')} whole-file reads answered with an outline (${saved('outline')} tokens kept), ${n('trim')} outputs shortened (${saved('trim')}), ${n('path-hint')} wrong paths caught before they failed, ${n('report-returned')} of ${n('report-checked')} reports sent back, ${n('report-unfixed')} still wrong after that, lessons handed out ${n('lessons')} times, ${n('denied')} calls stopped, ${n('budget')} budgets reached`);
  out.push(...condensingLines({ since, session }));
  const k = held({ since, session });
  out.push(k ? `Managers held by their starts: ${hours(k.held)} h from ${plural(k.answered, 'answered start')}; finished work lay unread for ${hours(k.unread)} h` : 'Managers held by their starts: unknown, no start has been answered yet');
  if (m.unpriced.length) out.push(`No price recorded for ${m.unpriced.join(', ')}. Look it up, then: h price`);
  return out.join('\n');
}

// A command without its particulars, so that the same kind of command looks the same.
const QUOTED = /"[^"]*"|'[^']*'/g;
const shapeOf = (cmd) => cmd.replace(QUOTED, '"..."').split(/\s+/).map((w) => (/[\\/]/.test(w) ? '<path>' : w.replace(/\d+/g, '#'))).join(' ').trim();
// Command sequences that were typed out again and again. One script does the same work in one step.
export function repeats({ since = 0 } = {}) {
  const runs = [], SEP = ' ;; ';
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (fs.statSync(file).mtimeMs < since) continue;
    const list = [];
    for (const e of events(file)) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) if (b.type === 'tool_use' && /^(?:Bash|PowerShell)$/.test(b.name) && b.input?.command && !b.input.command.includes('h.mjs')) list.push(shapeOf(b.input.command));
    if (list.length) runs.push(list);
  }
  const found = [];
  let kept = null;
  for (let len = 1; len === 1 || kept.size; len += 1) {
    const level = new Map();
    for (const list of runs) for (let i = 0; i + len <= list.length; i += 1) {
      // A longer sequence can only repeat if both of its parts do.
      if (kept && !(kept.has(list.slice(i, i + len - 1).join(SEP)) && kept.has(list.slice(i + 1, i + len).join(SEP)))) continue;
      const key = list.slice(i, i + len).join(SEP), x = level.get(key) || { n: 0, by: new Set() };
      x.n += 1; x.by.add(list); level.set(key, x);
    }
    kept = new Map([...level].filter(([, x]) => x.n > 1));
    if (len > 1) for (const [key, x] of kept) found.push({ key, steps: len, n: x.n, by: x.by.size });
  }
  // Part of a longer sequence that ran just as often says nothing new.
  return found.filter((f) => !found.some((g) => g.steps > f.steps && g.n >= f.n && g.key.includes(f.key))).sort((a, b) => b.n * (b.steps - 1) - a.n * (a.steps - 1));
}

// Which of the files a pattern names were really opened, by whom, according to the transcripts and not to anyone's report.
// What h show printed starts with "path:from-to", so its answers say it, whether a name or a path was asked for.
const SHOWN = /^((?:[A-Za-z]:)?(?:(?!  )[^\n:])+):\d+-\d+(?:  .*)?$/gm;
export function opened({ session } = {}) {
  const by = new Map();
  const add = (p, who) => { const key = path.resolve(ROOT, p).replaceAll('\\', '/').toLowerCase(); by.set(key, (by.get(key) || new Set()).add(who)); };
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (session && !file.includes(session)) continue;
    // Only what was asked and not answered yet is held, never what the answers said.
    const waiting = new Map();
    for (const e of events(file)) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use') {
        const asked = b.name === 'mcp__h__h' ? b.input?.q || '' : /h\.mjs/.test(b.input?.command || '') ? b.input.command : '';
        if (b.name === 'Read') waiting.set(b.id, b.input?.file_path || ''); else if (/(?:^|\s)show\s/.test(asked)) waiting.set(b.id, null);
      }
      if (b.type !== 'tool_result' || !waiting.has(b.tool_use_id)) continue;
      const read = waiting.get(b.tool_use_id); waiting.delete(b.tool_use_id);
      if (b.is_error) continue;
      if (read !== null) add(read, file); else for (const m of textOf(b.content).matchAll(SHOWN)) add(m[1], file);
    }
  }
  return by;
}
