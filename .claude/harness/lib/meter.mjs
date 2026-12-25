// Counts what the work costs and where it goes wrong, from Claude Code's own transcripts and the harness's event log.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentFile, events, isAgentFile, parseLines, tail, textOf, usageOf } from './transcript.mjs';
import { appendLine, HARNESS, now, plural, Problem, readJson, readLines, ROOT, STATE, writeJson } from './util.mjs';
import { value } from './values.mjs';

const EVENTS = path.join(STATE, 'events.jsonl');
const PRICES = path.join(HARNESS, 'prices.jsonl');
export const prices = () => readLines(PRICES);
export const count = (kind, data = {}) => { try { appendLine(EVENTS, { t: Date.now(), k: kind, ...data }); } catch { /* counting must never break a session */ } };

// What an agent has used of its budget: new input, cache writes and output. Reading the cache is not counted,
// because every step reads the whole context again and that alone would use up any budget.
export function spent(transcript, agentId) {
  const memo = path.join(STATE, 'agents', `${agentId}.json`);
  const m = readJson(memo, null) || { from: 0, context: 0, ids: {} };
  const { text, next } = tail(agentFile(transcript, agentId), m.from);
  if (next !== m.from) {
    for (const [id, u] of usageOf(parseLines(text))) { m.ids[id] = Math.max(m.ids[id] || 0, u.input + u.write + u.output); m.context = u.input + u.read + u.write; }
    m.from = next;
    writeJson(memo, m);
  }
  const all = Object.values(m.ids);
  return { used: all.reduce((s, x) => s + x, 0), context: m.context, steps: all.length };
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
  const usage = 'Write: h price <model id> --in <$> --read <$> --write <$> --out <$> --source <url>, in dollars per million tokens. If long prompts cost more, add --above <tokens> --in2 <$> --read2 <$> --write2 <$> --out2 <$>';
  const n = (x) => { const v = Number(o[x]); if (o[x] === undefined || o[x] === true || !Number.isFinite(v)) throw new Problem(`--${x} is missing. ${usage}`); return v; };
  if (!model || !o.source || o.source === true) throw new Problem(usage);
  const e = { at: now(), model, in: n('in'), read: n('read'), write: n('write'), out: n('out'), source: o.source };
  if (o.above) e.over = { tokens: n('above'), in: n('in2'), read: n('read2'), write: n('write2'), out: n('out2') };
  appendLine(PRICES, e);
  return `Recorded the price of ${model}.`;
}
// Dollars one request cost, or null when the price of its model is not recorded.
export function costOf(model, u, list = prices()) {
  const p = list.findLast((x) => model === x.model || model?.startsWith(`${x.model}-`) || model?.startsWith(`${x.model}[`));
  if (!p) return null;
  const q = p.over && u.input + u.read + u.write > p.over.tokens ? p.over : p;
  return (u.input * q.in + u.read * q.read + u.write * q.write + u.output * q.out) / 1e6;
}

const mid = (a, q = 0.5) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);
const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const WRONG_PATH = /does not exist|no such file|cannot find (?:the )?(?:path|file)|could not find (?:a part of )?the (?:path|file)|ENOENT|(?:file|path) not found/i;

export function measure({ since = 0, session } = {}) {
  const groups = new Map(), reads = new Map(), seen = new Set(), unpriced = new Set(), tools = new Map(), list = prices();
  const m = { transcripts: 0, agents: 0, compactions: 0, calls: 0, failed: 0, wrongPath: 0, dollars: 0 };
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (fs.statSync(file).mtimeMs < since || (session && !file.includes(session))) continue;
    const agent = isAgentFile(file), names = new Map(), mine = [];
    m.transcripts += 1;
    if (agent) m.agents += 1;
    for (const e of events(file)) {
      if (Date.parse(e.timestamp) < since) continue;
      if (e.type === 'system' && e.subtype === 'compact_boundary') m.compactions += 1;
      if (e.type === 'assistant' && e.message?.usage) mine.push(e);
      for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (b.type === 'tool_use') { m.calls += 1; names.set(b.id, b); tools.set(b.name, (tools.get(b.name) || 0) + 1); }
        if (b.type !== 'tool_result') continue;
        const c = names.get(b.tool_use_id);
        if (b.is_error) { m.failed += 1; if (WRONG_PATH.test(textOf(b.content))) m.wrongPath += 1; }
        if (c?.name === 'Read' && !b.is_error) { const r = reads.get(c.input.file_path) || { by: new Set(), size: 0 }; r.by.add(file); r.size += JSON.stringify(b.content || '').length; reads.set(c.input.file_path, r); }
      }
    }
    for (const [id, u] of usageOf(mine)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const key = `${agent ? 'agent' : 'main'} ${u.model}`;
      const g = groups.get(key) || { steps: 0, input: 0, read: 0, write: 0, output: 0, dollars: 0, context: [] };
      const d = costOf(u.model, u, list);
      if (d === null) unpriced.add(u.model); else { g.dollars += d; m.dollars += d; }
      g.steps += 1; g.input += u.input; g.read += u.read; g.write += u.write; g.output += u.output; g.context.push(u.input + u.read + u.write);
      groups.set(key, g);
    }
  }
  const size = [...reads.values()].reduce((s, r) => s + r.size, 0), again = [...reads.values()].reduce((s, r) => s + r.size * (1 - 1 / r.by.size), 0);
  const sum = (x) => [...groups.values()].reduce((s, g) => s + g[x], 0);
  return {
    ...m, groups, tools, unpriced: [...unpriced], newTokens: sum('input') + sum('write') + sum('output'),
    cached: pct(sum('read'), sum('read') + sum('input') + sum('write')), failedShare: pct(m.failed, m.calls), wrongPathShare: pct(m.wrongPath, m.failed), rereadShare: pct(again, size),
    shared: [...reads].filter(([, r]) => r.by.size > 1).sort((a, b) => b[1].by.size * b[1].size - a[1].by.size * a[1].size).map(([f, r]) => [f, r.by.size]),
  };
}
// How often each harness action happened, and what it saved.
export function happened(since = 0) {
  const by = {};
  for (const e of readLines(EVENTS)) if (e.t >= since) { const x = by[e.k] || (by[e.k] = { n: 0, saved: 0 }); x.n += 1; x.saved += e.saved || 0; }
  return by;
}

export function stats({ days, session } = {}) {
  const since = days ? Date.now() - days * 864e5 : 0;
  const m = measure({ since, session }), h = happened(since), n = (x) => h[x]?.n || 0, saved = (x) => k(h[x]?.saved || 0);
  const out = [
    `${plural(m.transcripts, 'transcript')} (${plural(m.agents, 'agent')}), ${plural(m.compactions, 'compaction')}, ${k(m.newTokens)} new tokens, ${m.cached}% of all input came from the cache${m.dollars ? `, about $${m.dollars.toFixed(2)}` : ''}`,
    `${plural(m.calls, 'tool call')}, ${m.failedShare}% failed, ${m.wrongPathShare}% of the failures were wrong paths`,
  ];
  for (const [key, g] of [...m.groups].sort((a, b) => b[1].read + b[1].write - a[1].read - a[1].write)) out.push(`${key}: ${plural(g.steps, 'step')}, context per step median ${k(mid(g.context))}, p90 ${k(mid(g.context, 0.9))}, ${pct(g.context.filter((c) => c > 1e5).length, g.steps)}% above 100k; new input ${k(g.input + g.write)}, cache reads ${k(g.read)}, output ${k(g.output)}${g.dollars ? `, $${g.dollars.toFixed(2)}` : ''}`);
  if (m.shared.length) out.push(`${m.rereadShare}% of the text read from files had been read by another agent before; worst: ${m.shared.slice(0, 5).map(([f, c]) => `${path.basename(f)} (${c} agents)`).join(', ')}`);
  out.push(`Harness: ${n('outline')} whole-file reads answered with an outline (${saved('outline')} tokens kept out), ${n('trim')} outputs shortened (${saved('trim')}), ${n('path-hint')} wrong paths caught before they failed, ${n('report-returned')} of ${n('report-checked')} reports sent back, ${n('report-unfixed')} still wrong after that, lessons handed out ${n('lessons')} times, ${n('denied')} calls stopped, ${n('budget')} budgets reached`);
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
    if (len > 1) for (const [key, x] of kept) found.push({ key, steps: len, n: x.n, agents: x.by.size });
  }
  // Part of a longer sequence that ran just as often says nothing new.
  return found.filter((f) => !found.some((g) => g.steps > f.steps && g.n >= f.n && g.key.includes(f.key))).sort((a, b) => b.n * (b.steps - 1) - a.n * (a.steps - 1));
}

// Which of the files a pattern names were really opened, by whom, according to the transcripts and not to anyone's report.
export function opened({ session } = {}) {
  const by = new Map();
  const add = (p, who) => { const key = path.resolve(ROOT, p).replaceAll('\\', '/').toLowerCase(); by.set(key, (by.get(key) || new Set()).add(who)); };
  for (const dir of transcriptDirs()) for (const file of transcripts(dir)) {
    if (session && !file.includes(session)) continue;
    const ok = new Set(), calls = [];
    for (const e of events(file)) for (const b of Array.isArray(e.message?.content) ? e.message.content : []) { if (b.type === 'tool_use') calls.push(b); if (b.type === 'tool_result' && !b.is_error) ok.add(b.tool_use_id); }
    for (const c of calls) if (ok.has(c.id)) { if (c.name === 'Read') add(c.input.file_path || '', file); else { const m = /h\.mjs["']?\s+show\s+["']?([^"'\s:#]+\.\w+)/.exec(c.input?.command || ''); if (m) add(m[1], file); } }
  }
  return by;
}
