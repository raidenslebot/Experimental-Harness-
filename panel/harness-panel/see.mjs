// The panel's eyes. A small program of its own, running only while the panel is open, so the chat never waits for it. It
// reads what the app itself wrote down about this chat and what the harness of this project says, and prints one line of
// JSON for every change. It only reads, asks nobody outside, and ends with the panel.
//   node see.mjs --cwd <folder> --record <the chat's record>            keeps telling
//   node see.mjs --cwd <folder> --record <the chat's record> --once     tells once and ends
//   node see.mjs --check <project>                                      the independent check, now
//   node see.mjs --mind <file>                                          every step of one mind
//   node see.mjs --step <file> --asked a,b --got a,b --id <id>          one step, word for word
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] ?? '' }
const parse = (t) => { try { return JSON.parse(t) } catch { return null } }
const text = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '') } catch { return null } }
const stat = (f) => { try { return fs.statSync(f) } catch { return null } }
const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const time = (v) => { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0 }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const one = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
const flat = (c) => (typeof c === 'string' ? c : (Array.isArray(c) ? c : []).map((b) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[a picture]' : b?.type === 'tool_reference' ? b.tool_name : '')).join('\n'))
// What was written for a page of text reads badly in one line of a list.
const plain = (t) => String(t ?? '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`+/g, '').replace(/\*\*|__/g, '').replace(/^\s*(?:#{1,6}|[-*>]|\d+\.)\s+/gm, '').replace(/^\s*\|.*$/gm, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
// A reason is a sentence, or a few of them by name; the one about the score is the one that is asked for.
const reason = (v) => (str(v) ? v : v && typeof v === 'object' ? str(v.score) || Object.values(v).find(str) || null : null)
const HOURS = 6, MOST = 64 * 2 ** 20, PIECE = 4 * 2 ** 20, ROUND = 900, CHECK = 150e3, GONE = 10 * 6e4, LOST = 60 * 6e4, STAMP = /"timestamp":"([^"]+)"/, BIN = 6e5

// ---- A record that only grows. The first look goes back a few hours, every later one reads what was added since.
class Growing {
  constructor(file, since) { this.file = file; this.since = since; this.at = null; this.left = Buffer.alloc(0); this.from = 0 }
  begin(fd, size) {
    let from = size; const b = Buffer.alloc(PIECE)
    while (this.since && from > 0 && size - from < MOST) { const start = Math.max(0, from - PIECE), n = fs.readSync(fd, b, 0, from - start, start), t = time(STAMP.exec(b.toString('latin1', 0, n))?.[1]); from = start; if (t && t < this.since) break }
    if (!this.since) from = 0
    this.skip = from > 0; this.cut = from > 0; this.from = from; return from
  }
  read(each) {
    const s = stat(this.file); if (!s || (this.at !== null && s.size === this.at)) return
    let fd; try { fd = fs.openSync(this.file, 'r') } catch { return }
    try {
      if (this.at === null || s.size < this.at) { this.left = Buffer.alloc(0); this.at = this.begin(fd, s.size) }
      while (this.at < s.size) {
        const b = Buffer.alloc(Math.min(PIECE, s.size - this.at)), n = fs.readSync(fd, b, 0, b.length, this.at); if (!n) break
        this.at += n; let part = Buffer.concat([this.left, b.subarray(0, n)]), i
        if (this.skip) { i = part.indexOf(10); if (i < 0) { this.left = Buffer.alloc(0); continue } part = part.subarray(i + 1); this.skip = false }
        let where = this.at - part.length; while ((i = part.indexOf(10)) >= 0) { if (i) each(part.toString('utf8', 0, i), [where, i]); part = part.subarray(i + 1); where += i + 1 }
        this.left = Buffer.from(part)
      }
    } finally { fs.closeSync(fd) }
  }
}

const KIND = { Read: 'read', NotebookRead: 'read', WebFetch: 'read', Grep: 'search', Glob: 'search', WebSearch: 'search', ToolSearch: 'search', Edit: 'write', Write: 'write', NotebookEdit: 'write', Bash: 'run', PowerShell: 'run', Agent: 'hand', Task: 'hand', Workflow: 'hand', SendMessage: 'hand', StructuredOutput: 'says', AskUserQuestion: 'says' }
const base = (v) => String(v ?? '').split(/[\\/]/).pop()
// What the app calls a step, in words anybody understands. The words a mind gave its own step come first.
function label(name, i = {}) {
  const f = i.file_path || i.notebook_path
  if (f) return ({ read: 'Read ', write: name === 'Write' ? 'Wrote ' : 'Changed ' }[KIND[name]] || '') + one(base(f), 90)
  if (/^(?:Agent|Task)$/.test(name)) return 'Handed out: ' + one(i.description || i.prompt || 'a task', 90)
  if (name === 'Workflow') return 'Handed out: ' + one(i.description || i.name || 'a larger piece of work', 90)
  if (name === 'SendMessage') return one('Wrote to ' + (i.to || 'another mind') + (i.summary ? ': ' + i.summary : ''), 110)
  if (typeof i.q === 'string') return 'Asked the harness: ' + one(i.q.split('\n')[0], 90)
  if (/^(?:Grep|Glob|WebSearch|ToolSearch)$/.test(name)) return 'Looked for ' + one(i.description || i.pattern || i.query, 90)
  return one(i.description || i.pattern || i.query || i.url || i.command || name.replace(/^mcp__(?:plugin_)?/, '').split('__').at(-1).replace(/[_-]+/g, ' '), 110)
}
// What programs put into a chat is not the person speaking.
const LOCAL = /^\s*<(?:local-command|command-|bash-)/, CUT = /^\s*\[Request interrupted/
const PROGRAM = /^\s*<(?:task-notification|cross-session-message|agent-message|system-reminder|system-note|teammate-message|coordinator-relay|project_claude_message|relay|designer|wake|local-command|command-name|command-message|bash-|user-prompt-submit-hook)|^\s*\[(?:SYSTEM|MESSAGE FROM NON-USER|Request interrupted)|^\s*Caveat: The messages|^This session is being continued/

// Who told whom something: a task handed out, a message on the way, a report handed back.
const TALK = (b, t, asked) => { const i = b.input || {}; return /^(?:Agent|Task)$/.test(b.name) ? { t, id: b.id, kind: 'task', to: null, text: one(plain(i.description || i.prompt), 160), asked } : b.name === 'SendMessage' ? { t, id: b.id, kind: 'message', to: String(i.to || i.recipient || ''), text: one(plain(i.summary || (typeof i.message === 'string' ? i.message : i.content || i.message?.type || '')), 160), asked } : b.name === 'SubagentHandback' ? { t, id: b.id, kind: 'answer', to: null, text: one(plain(i.summary || i.message || i.result || ''), 160), asked } : null }
// Who opened which file, and whether it was changed.
const TOUCH = (b, t) => { const f = b.input?.file_path || b.input?.notebook_path, w = { Read: 'r', NotebookRead: 'r', Edit: 'w', MultiEdit: 'w', Write: 'w', NotebookEdit: 'w' }[b.name]; return f && w ? [String(f).replace(/\\/g, '/'), t, w, b.id] : null }

// The last line of what came back says best how a step ended.
const ending = (c) => { const t = flat(c), l = (t.length > 6000 ? t.slice(-6000) : t).split('\n').map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x)); return one(plain(String(l.at(-1) || '').replace(/<\/?[a-z_]+>/g, '')), 110) || null }
class Follow {
  constructor(file, since, lead) { this.file = file; this.lines = new Growing(file, since); this.lead = lead; this.steps = []; this.open = new Map(); this.paid = new Map(); Object.assign(this, { talks: [], files: [], first: 0, last: 0, written: 0, effort: '', over: false, failed: '', says: '', asked: '', cwd: '', changed: 0, tell: 0 }) }
  update() { const was = this.lines.at; this.lines.read((l, w) => this.take(l, w)); return this.lines.at !== was }
  add(s) { s.i = this.steps.length; this.steps.push(s); this.tell = Math.min(this.tell, s.i); return s }
  take(l, where) {
    if (/^\{"type":"(?:api-|call-|file-history|queue-|last-prompt)/.test(l)) return
    const x = parse(l); if (!x) return
    const t = time(x.timestamp); if (!t) return
    if (x.cwd) this.cwd = x.cwd
    // The app says itself that a turn is over, in a line of its own.
    if (x.type === 'system' && /^(?:turn_duration|stop_hook_summary)$/.test(x.subtype || '')) { this.over = true; return }
    if (x.type === 'attachment') { const a = x.attachment || {}; if (this.lead && a.type === 'queued_command' && a.commandMode !== 'task-notification' && !(a.origin?.kind && a.origin.kind !== 'human')) this.person(flat(a.prompt), t, where); return }
    if (!x.message || (x.isSidechain && this.lead)) return
    const c = Array.isArray(x.message.content) ? x.message.content : typeof x.message.content === 'string' ? [{ type: 'text', text: x.message.content }] : []
    const back = x.type === 'user' && c.some((b) => b.type === 'tool_result')
    if (x.type === 'user' && !back) return this.word(x, c, t, where)
    // What a program says in the chat's name is no step of the chat.
    if (x.type === 'assistant' && x.message.model === '<synthetic>' && !x.isApiErrorMessage) return
    this.first ||= t; this.last = Math.max(this.last, t); this.settle()
    if (x.type === 'assistant') {
      const u = x.message.usage, id = x.message.id
      if (u && id) { const was = this.paid.get(id) || 0, now = Math.max(was, u.output_tokens || 0); this.written += now - was; this.paid.set(id, now); if (this.paid.size > 64) this.paid.delete(this.paid.keys().next().value) }
      if (x.perTurnEffort || x.effort) this.effort = String(x.perTurnEffort || x.effort)
      const said = plain(c.filter((b) => b.type === 'text').map((b) => b.text).join(' ')).trim()
      if (x.isApiErrorMessage) { this.failed = one(said, 200); this.add({ at: t, end: t, kind: 'says', what: one(said, 160), bad: true, asked: where }) }
      else if (said) { this.failed = ''; this.says = one(said, 260); this.add({ at: t, end: t, kind: 'says', what: one(said, 160), bad: false, asked: where }) }
      if (!this.lead) { if (c.some((b) => b.type === 'tool_use')) this.final = null; else if (said && !x.isApiErrorMessage) this.final = { t, id: 'l' + where[0], kind: 'answer', to: null, text: one(said, 160), asked: where } }
      for (const b of c) if (b.type === 'tool_use') { const k = TALK(b, t, where); if (k) this.talks.push(k); const f = TOUCH(b, t); if (f) this.files.push(f) }
      for (const b of c) if (b.type === 'tool_use') this.open.set(b.id, this.add({ at: t, end: null, kind: KIND[b.name] || (typeof b.input?.q === 'string' ? 'search' : 'run'), what: label(b.name, b.input), bad: false, asked: where, got: null, id: b.id }))
      if (c.some((b) => b.type === 'tool_use')) this.over = false; else if (x.message.stop_reason && x.message.stop_reason !== 'tool_use') this.over = true
    } else if (x.type === 'user') {
      for (const b of c) if (b.type === 'tool_result') { const s = this.open.get(b.tool_use_id); if (!s) continue; this.open.delete(b.tool_use_id); s.end = t; s.bad = b.is_error === true; s.got = where; if (s.kind === 'run' || s.bad) s.out = ending(b.content); this.tell = Math.min(this.tell, s.i); if (s.kind === 'hand') { const k = this.talks.findLast((y) => y.id === s.id); if (k) { k.got = where; k.bad = s.bad } } if (s.bad) { const i = this.files.findLastIndex((y) => y[3] === s.id); if (i >= 0) this.files.splice(i, 1) } }
    }
    if (this.over && this.final) this.answered()
  }
  // What a mind says last in a turn is its answer to whoever it works for.
  answered() { if (this.final && this.talks.at(-1)?.id !== this.final.id) this.talks.push(this.final); this.final = null }
  // Something was written to this mind. Typing a command that the app carries out by itself (/harness, /reload-plugins) is
  // neither work nor a message to anybody, so it leaves the chat as rested as it was.
  word(x, c, t, where) {
    const said = flat(c).trim(); if (!said) return
    if (CUT.test(said)) { this.over = true; this.command = null; for (const s of this.open.values()) { s.end = t; this.tell = Math.min(this.tell, s.i) } this.open.clear(); return }
    if (LOCAL.test(said)) { const name = /<command-name>\s*(\/?[^<]*?)\s*<\/command-name>/.exec(said)?.[1], more = /<command-args>\s*([\s\S]*?)\s*<\/command-args>/.exec(said)?.[1]; if (name) this.command = more ? { said: name + ' ' + more, t, where } : null; else if (/^\s*<local-command-stdout/.test(said)) this.command = null; return }
    if (x.isMeta || x.isCompactSummary) return
    if (this.final) this.answered()
    this.over = false; this.woken = t
    if (this.lead) { if (!(x.origin?.kind && x.origin.kind !== 'human')) this.person(said, t, where) } else { this.first ||= t; this.last = Math.max(this.last, t); this.asked ||= one(plain(said), 180) }
  }
  // A command with words behind it was a message after all, if the chat went on to work on it.
  settle() { const k = this.command; if (!k) return; this.command = null; if (this.lead) this.person(k.said, k.t, k.where) }
  person(said, t, where) { if (!said.trim() || PROGRAM.test(said)) return; this.first ||= t; said = plain(said); const l = this.steps.findLast((s) => s.kind === 'you'); if (l && l.full === one(said, 400) && t - l.at < 6e4) return; this.over = false; this.add({ at: t, end: t, kind: 'you', what: one(said, 160), full: one(said, 400), bad: false, asked: where }) }
}

// ---- The project this chat belongs to. A separate working copy answers with the main folder, because only that one has a state.
const has = (dir) => stat(path.join(dir, '.harness', 'h.mjs')) !== null
function home(cwd) {
  for (let d = path.resolve(cwd || '.'), up; ; d = up) {
    try { const main = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/m.exec(fs.readFileSync(path.join(d, '.git'), 'utf8'))?.[1]; if (main && has(main)) return { root: path.resolve(main), copy: d } } catch { /* a folder of its own, or none */ }
    if (has(d)) return { root: d, copy: null }
    up = path.dirname(d); if (up === d) return null
  }
}
const lastLines = (f, n = 2 ** 16) => { const s = stat(f); if (!s) return []; let fd; try { fd = fs.openSync(f, 'r'); const b = Buffer.alloc(Math.min(n, s.size)); fs.readSync(fd, b, 0, b.length, s.size - b.length); const l = b.toString('utf8').split('\n'); if (s.size > n) l.shift(); return l.map(parse).filter(Boolean) } catch { return [] } finally { if (fd !== undefined) fs.closeSync(fd) } }
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']
let good = null, can = null
// Chats and files are stamped by this computer's clock, the end of a limit comes from a server. The harness has measured how
// far the two are apart (state/clock.json); the server's times are moved to this computer's clock, which the person looks at.
function harness(where, chat) {
  if (!where) return null
  const at = (...p) => path.join(where.root, '.harness', ...p), f = at('state', 'panel.json'), t = text(f), raw = t === null ? null : parse(t)
  // Caught in the middle of being written: the last good one stays, and it is called damaged only if that lasts.
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) good = { raw, at: Date.now() }
  const broken = t !== null && !raw && (!good || Date.now() - good.at > 5000), p = good?.raw || {}, u = p.usage || {}, project = parse(text(at('project.json')) || '') || {}
  const app = parse(text(at('state', 'limits.json')) || ''), seen = (kind) => (Array.isArray(app?.limits) ? app.limits : []).find((x) => x?.kind === kind), off = num(parse(text(at('state', 'clock.json')) || '')?.offMs), pc = (v) => { const t = time(v); return t ? t - (off || 0) : null }
  const limit = (kind, percent, resets) => [seen(kind) && { percent: num(seen(kind).percentUsed), resets: pc(seen(kind).resetsAt), at: num(app.at) }, num(percent) !== null && { percent, resets: pc(resets), at: num(p.at) }].filter((x) => x && x.percent !== null)
  const said = lastLines(at('ledger', 'human', 'reviews.jsonl')), review = said.filter((r) => r.by !== 'judge').at(-1), lead = parse(text(at('state', 'leader.json')) || '')
  const tier = (x) => (x && typeof x === 'object' ? { slots: num(x.slots), working: num(x.working) ?? 0, primed: num(x.primed) ?? 0 } : null)
  return {
    name: str(project.harness) || str(p.harness), project: str(project.name) || str(p.name), agnostic: str(project.agnostic), broken, at: num(p.at), silent: stat(at('state', 'silent.json')) !== null, stopped: stat(at('state', 'off.json')) !== null, stoppedAt: time(parse(text(at('state', 'off.json')) || '')?.at) || null, off, can,
    score: num(p.score), waits: num(p.scoreProposed), why: one(plain(reason(review?.why)), 300) || null, next: one(plain(reason(review?.next)), 200) || null, share: num(review?.share), scoredAt: time(review?.at) || null, waiting: num(p.waiting) ?? 0,
    five: limit('five_hour', u.percent, u.resets), week: limit('seven_day', u.week, null), target: num(u.target), pace: one(u.pace, 240) || null, part: num(u.projectShare),
    two: tier(p.tiers?.manager), three: tier(p.tiers?.worker), bank: { count: num(p.bank?.count) ?? 0, places: num(p.bank?.places) }, note: str(p.note), leads: str(lead?.session) ? lead.session === chat : null,
    minds: (Array.isArray(p.minds) ? p.minds : []).filter((m) => str(m?.name)).slice(0, 400).map((m) => ({ name: str(m.name), second: ['manager', 'dreamer'].includes(m.role), field: str(m.field), state: str(m.state), task: one(m.task, 160) || null, last: one(m.last, 160) || null, ago: num(m.minutesAgo), size: num(m.power), budget: num(m.budget), warm: num(m.warmMinutes), uses: num(m.uses), trouble: one(m.trouble, 200) || null, effort: LEVELS.includes(m.effort) ? m.effort : null })),
  }
}

// ---- The older part of a long chat: hundreds of minds over days. Who they were and when is read from both ends of their
// records at once; how much they did is counted piece by piece between the other work, so nobody waits for it.
const ends = (f, size) => { let fd; try { fd = fs.openSync(f, 'r'); const a = Buffer.alloc(Math.min(size, 2 ** 15)), z = Buffer.alloc(Math.min(size, 2 ** 17)); fs.readSync(fd, a, 0, a.length, 0); fs.readSync(fd, z, 0, z.length, size - z.length); return [a.toString('utf8'), z.toString('utf8')] } catch { return null } finally { if (fd !== undefined) fs.closeSync(fd) } }
class Old {
  constructor(id, file, st) { Object.assign(this, { id, file, size: st.size, mtime: st.mtimeMs, first: 0, last: 0, steps: null, bad: 0, over: false, asked: '', bins: null }) }
  open() {
    const e = ends(this.file, this.size); if (!e) return
    const [a, z] = e, tail = z.split('\n').filter(Boolean); this.first = time(STAMP.exec(a)?.[1])
    for (let i = tail.length - 1; i >= 0; i--) { const x = parse(tail[i]); if (!x || !time(x.timestamp)) continue; this.last ||= time(x.timestamp); if (x.type === 'assistant') { this.over = !(x.message?.content || []).some?.((b) => b.type === 'tool_use'); const said = flat(x.message?.content).trim(); if (this.over && said) { const n = Buffer.byteLength(tail.slice(i).join('\n')), from = this.size - n - (z.endsWith('\n') ? 1 : 0); this.end = { t: time(x.timestamp), id: 'l' + from, kind: 'answer', to: null, text: one(plain(said), 160), asked: [from, Buffer.byteLength(tail[i])] } } break } if (x.type === 'user') break }
    this.last ||= this.mtime; this.first ||= this.last; this.meta = parse(text(this.file.slice(0, -6) + '.meta.json') || '') || {}
    const x = parse(a.slice(0, a.indexOf('\n'))); this.asked = one(plain(flat(x?.message?.content)), 160)
  }
}
const TOOL = Buffer.from('"type":"tool_use"'), FAIL = Buffer.from('"is_error":true'), TIME = Buffer.from('"timestamp":"')
// Ten minutes of work: how many steps, and the first and the last moment in them.
const into = (bins, t, n) => { const k = Math.floor(t / BIN), b = bins.get(k); if (!b) bins.set(k, [n, t, t]); else { b[0] += n; if (t < b[1]) b[1] = t; if (t > b[2]) b[2] = t } }
// Counts one record: its steps, the failed ones, when they were, and whom it handed something to.
async function tally(file, hand) {
  const r = { steps: 0, bad: 0, bins: new Map(), talks: [], files: [] }; let h; try { h = await fs.promises.open(file, 'r') } catch { return r }
  try {
    let left = Buffer.alloc(0), at = 0; const b = Buffer.alloc(PIECE), wanted = /"name":"(?:Agent|Task|Workflow|SendMessage|SubagentHandback|Read|NotebookRead|Edit|MultiEdit|Write|NotebookEdit)"/
    for (;;) {
      const { bytesRead: n } = await h.read(b, 0, b.length, at); if (!n) break
      at += n; const part = left.length ? Buffer.concat([left, b.subarray(0, n)]) : b.subarray(0, n), end = part.lastIndexOf(10); if (end < 0) { left = Buffer.from(part); continue }
      const all = part.subarray(0, end + 1), each = (what, f) => { for (let i = all.indexOf(what); i >= 0; i = all.indexOf(what, i + what.length)) f(i, all.lastIndexOf(10, i) + 1, all.indexOf(10, i)) }
      each(TOOL, (i, from, to) => { const line = all.subarray(from, to); if (line.indexOf('"type":"assistant"') < 0) return; r.steps++; const w = line.indexOf(TIME), t = w < 0 ? 0 : Date.parse(line.toString('latin1', w + 13, w + 37)); if (t) into(r.bins, t, 1); const head = line.toString('latin1', i - from, Math.min(line.length, i - from + 300)); if (!wanted.test(head)) return
        const x = parse(line.toString('utf8')), where = [at - part.length + from, to - from]; for (const c of x?.message?.content || []) if (c.type === 'tool_use' && !r.seen?.has(c.id)) { (r.seen ||= new Set()).add(c.id); if (/^(?:Agent|Task|Workflow)$/.test(c.name)) hand(c.id); const k = TALK(c, t, where), f = TOUCH(c, t); if (k) r.talks.push(k); if (f) r.files.push(f) } })
      each(FAIL, (i, from, to) => { if (all.subarray(from, to).indexOf('"type":"tool_result"') >= 0) r.bad++ })
      left = Buffer.from(part.subarray(end + 1))
    }
  } finally { await h.close() }
  return r
}

// ---- Everybody who works for this chat
const words = (s) => { const t = /\s/.test(s) ? s : s.replace(/[-_]+/g, ' '); return t ? t[0].toUpperCase() + t.slice(1) : t }
class Watch {
  constructor(cwd, record) {
    this.cwd = cwd; this.record = record || null; this.dir = record ? record.replace(/\.jsonl$/, '') : null; this.chat = record ? path.basename(record, '.jsonl') : null
    const s = record && stat(record); this.since = (s ? s.mtimeMs : Date.now()) - HOURS * 36e5; this.lead = record ? new Follow(record, this.since, true) : null; this.minds = new Map(); this.old = new Map(); this.given = new Map(); this.walked = 0; this.proof = null; this.proofAt = 0; this.told = ''; this.where = home(cwd); this.past = null; this.toldOld = new Map(); this.toldTalk = new Map(); this.toldFile = new Map()
  }
  short(f) { const r = String(this.where?.root || this.cwd).replace(/\\/g, '/').replace(/\/+$/, '') + '/'; return f.toLowerCase().startsWith(r.toLowerCase()) ? f.slice(r.length) : f }
  walk(now) {
    if (!this.dir || now - this.walked < 2500) return
    const all = !this.walked || now - (this.wide || 0) > 3e4; this.walked = now; if (all) this.wide = now
    const found = [], into = (d) => { for (const e of list(d)) { const f = path.join(d, e.name); if (e.isDirectory()) into(f); else if (/^agent-.*\.jsonl$/.test(e.name)) { const id = e.name.slice(6, -6); if (this.minds.has(id) || (this.old.has(id) && !all)) continue; const s = stat(f); if (s) found.push([id, f, s]) } } }
    into(path.join(this.dir, 'subagents'))
    for (const [id, f, s] of found.sort((a, b) => b[2].mtimeMs - a[2].mtimeMs)) {
      if (s.mtimeMs < this.since) { if (!this.old.has(id)) this.old.set(id, new Old(id, f, s)); continue }
      this.old.delete(id); const m = new Follow(f, 0, false); m.id = id; m.meta = null; m.size = s.size; this.minds.set(id, m)
    }
  }
  // Everybody of the last hours is followed line by line. The first look at a large chat takes a few rounds, newest first.
  look(now) {
    const until = Date.now() + 260; this.walk(now); this.lead?.update(); this.behind = 0
    for (const m of this.minds.values()) {
      if (m.meta && m.over && now - m.last > 6e5 && now - (m.seen || 0) < 15e3) continue
      const first = m.lines.at === null; if (first && Date.now() > until) { this.behind++; continue }
      m.seen = now; if (m.update() && !first) m.live = true
      if (!m.meta) m.meta = parse(text(m.file.slice(0, -6) + '.meta.json') || '') || (now - m.first > 3e4 ? {} : null)
    }
    if (!this.behind) for (const o of this.old.values()) { if (o.meta) continue; if (Date.now() > until) { this.behind++; continue } o.open() }
    if (!this.behind && !this.past) { this.past = { done: false, all: this.old.size, read: 0 }; void this.earlier() }
    if (!this.where && now - (this.asked || 0) > 5000) { this.asked = now; this.where = home(this.cwd) }
    if (this.where && !can && !this.asking) { this.asking = true; execFile(process.execPath, [path.join(this.where.root, '.harness', 'h.mjs'), 'help', 'switch'], { cwd: this.where.root, timeout: 2e4, windowsHide: true }, (e, out) => { can = e ? [] : ['off', 'rest', 'wake', 'slots', 'effort'].filter((w) => new RegExp('\\b' + w + '\\b').test(out.split('  ')[0])) }) }
    if (this.where && now - this.proofAt > CHECK && !this.proving) { this.proving = true; this.proofAt = now; check(this.where.root).then((p) => { this.proving = false; this.proof = p }) }
  }
  // What tier 1 did before the last hours, and how much each of the earlier minds did.
  async earlier() {
    const breath = () => new Promise((r) => setImmediate(r)), end = this.lead?.lines.from || 0
    if (end) {
      const f = new Follow(this.record, 0, true); let h
      try {
        h = await fs.promises.open(this.record, 'r'); let left = Buffer.alloc(0), at = 0
        while (at < end) { const b = Buffer.alloc(Math.min(PIECE, end - at)), { bytesRead: n } = await h.read(b, 0, b.length, at); if (!n) break; at += n; const part = Buffer.concat([left, b.subarray(0, n)]); let from = 0, i, where = at - part.length; while ((i = part.indexOf(10, from)) >= 0) { if (i > from) f.take(part.toString('utf8', from, i), [where + from, i - from]); from = i + 1 } left = Buffer.from(part.subarray(from)); this.past.part = at / end; await breath() }
      } catch { /* the newer part is there all the same */ } finally { await h?.close() }
      this.before = f; const rows = f.steps.map(ROW); for (let i = 0; i < rows.length; i += 800) { say({ steps: 'before', from: i, rows: rows.slice(i, i + 800) }); await breath() }
      for (const s of f.steps) if (s.kind === 'hand' && s.id) this.given.set(s.id, null)
    }
    for (const o of [...this.old.values()].sort((a, b) => b.last - a.last)) { if (o.bins) continue; const r = await tally(o.file, (id) => this.given.set(id, o.id)); Object.assign(o, { steps: r.steps, bad: r.bad, bins: r.bins, talks: o.end ? [...r.talks, o.end] : r.talks, files: r.files }); this.past.read++; await breath() }
    this.past.done = true
  }
  // The chat falls into stretches of work with longer pauses between them. A stretch of many hours is parted at its longest
  // pauses, so that each one can be looked at as a whole.
  stretches() {
    const bins = new Map(), count = (steps) => { for (const s of steps) if (s.kind !== 'says' || s.bad) into(bins, s.at, s.kind === 'you' ? 0 : 1); else into(bins, s.at, 0) }
    if (this.before) count(this.before.steps); if (this.lead) count(this.lead.steps); for (const m of this.minds.values()) count(m.steps)
    for (const o of this.old.values()) if (o.first) { into(bins, o.first, 0); into(bins, o.last, 0); for (const [n, a, b] of o.bins?.values() || []) { into(bins, a, n); into(bins, b, 0) } }
    const ks = [...bins.keys()].sort((a, b) => a - b); if (!ks.length) return []
    const runs = [[ks[0]]]; for (let i = 1; i < ks.length; i++) if (ks[i] - ks[i - 1] > 4) runs.push([ks[i]]); else runs.at(-1).push(ks[i])
    const part = (r) => { if (r.at(-1) - r[0] < 30) return [r]; const mid = (r[0] + r.at(-1)) / 2, half = (r.at(-1) - r[0]) / 2; let best = 1, most = -1; for (let i = 1; i < r.length; i++) { const v = (r[i] - r[i - 1]) * 2 - bins.get(r[i])[0] / 400 - (Math.abs(r[i] - mid) / half) * 3; if (Math.abs(r[i] - mid) < half * 0.7 && v > most) { most = v; best = i } } return best > 0 && best < r.length ? [...part(r.slice(0, best)), ...part(r.slice(best))] : [r] }
    return runs.flatMap(part).map((r) => ({ from: bins.get(r[0])[1], to: bins.get(r.at(-1))[2] + 1, steps: r.reduce((a, k) => a + bins.get(k)[0], 0) }))
  }
  scene(now) {
    const H = harness(this.where, this.chat), l = this.lead, minds = [], byName = new Map((H?.minds || []).map((m) => [m.name.toLowerCase(), m])), checked = new Map((this.proof?.minds || []).map((m) => [m.id, m])), given = new Map(this.given), there = new Set()
    for (const m of [...this.minds.values(), ...(l ? [l] : [])]) for (const s of m.steps) if (s.kind === 'hand' && s.id) given.set(s.id, m === l ? null : m.id)
    const known = (id) => this.minds.has(id) || this.old.has(id)
    const who = (m) => {
      const p = checked.get(m.id), say = str(m.meta.description), k = byName.get(String(m.meta.name || p?.name || '').toLowerCase()) || byName.get(m.id.toLowerCase()), depth = Number(m.meta.spawnDepth) || 1
      const second = k ? k.second : p ? p.second === true : /^(?:manager|worker)$/.test(m.meta.agentType || '') ? m.meta.agentType === 'manager' : depth < 2, parent = given.has(m.meta.toolUseId) ? given.get(m.meta.toolUseId) : m.meta.parentAgentId || null
      return { p, k, second, say, row: { id: m.id, name: k?.name || (str(m.meta.name) ? words(str(m.meta.name)) : null), named: k ? k.name : null, tier: second ? 2 : 3, parent: parent && known(parent) ? parent : null, task: k?.task || say || m.asked || null, field: k?.field || null } }
    }
    for (const m of this.minds.values()) {
      if (!m.first || !m.meta) continue
      const { p, k, row } = who(m), busy = m.open.size > 0, still = now - m.last
      if (k) there.add(k.name.toLowerCase())
      const gone = !m.over && still > (busy ? LOST : GONE), state = !m.over && !gone ? 'work' : gone ? 'gone' : k?.state === 'primed' ? 'rest' : k?.state === 'banked' ? 'bank' : 'done', done = m.steps.filter((s) => s.kind !== 'says'), now_ = m.steps.at(-1)
      minds.push({ ...row, state, first: m.first, last: m.last, now: now_?.what || null, steps: done.length, failed: m.steps.filter((s) => s.bad).length, written: m.written, budget: k?.budget ?? null, effort: m.effort || k?.effort || null, says: m.over ? m.says : null, trouble: m.failed || (state === 'done' ? (k?.state === 'working' ? 'It has given its report, but the harness still counts it as at work.' : null) : state === 'gone' ? 'It stopped without giving an answer.' : p?.trouble || k?.trouble || null), file: m.file })
    }
    // Known to the harness, but without a record in this chat: primed and banked ones, or somebody from another chat.
    const old = []
    for (const o of this.old.values()) { if (!o.meta) continue; const { k, row } = who(o); if (k) there.add(k.name.toLowerCase()); old.push({ ...row, state: k?.state === 'primed' ? 'rest' : k?.state === 'banked' ? 'bank' : o.over ? 'done' : 'gone', first: o.first, last: o.last, steps: o.steps, failed: o.bad, file: o.file, old: true, budget: k?.budget ?? null, effort: k?.effort || null }) }
    for (const k of H?.minds || []) if (!there.has(k.name.toLowerCase())) minds.push({ id: 'h:' + k.name.toLowerCase(), name: k.name, named: k.name, tier: k.second ? 2 : 3, parent: null, task: k.task, field: k.field, state: k.state === 'working' ? 'work' : k.state === 'banked' ? 'bank' : 'rest', first: null, last: k.ago === null ? null : (H.at || now) - k.ago * 6e4, now: k.last, steps: null, failed: null, written: k.size, budget: k.budget, effort: k.effort, says: null, trouble: k.trouble, file: null, elsewhere: true })
    if (H) { delete H.minds }
    // Names lead to people; who isn't named worked for whoever handed the work out.
    const everybody = [...minds.filter((m) => !m.elsewhere), ...old], here = new Map(everybody.map((m) => [m.id, m])), called = new Map(); for (const m of [...everybody].sort((a, b) => a.first - b.first)) for (const n of [m.id, m.name, m.named, (this.minds.get(m.id) || this.old.get(m.id))?.meta?.name]) if (n) called.set(String(n).toLowerCase(), m.id)
    const born = new Map(everybody.map((m) => [(this.minds.get(m.id) || this.old.get(m.id))?.meta?.toolUseId, m.id])), boss = (id) => here.get(id)?.parent || 'lead', sources = [['lead', this.before], ['lead', l], ...[...this.minds].map(([id, m]) => [id, m]), ...[...this.old].map(([id, m]) => [id, m])]
    this.news = []; const opened = new Map()
    for (const [who, m] of sources) { if (!m || (who !== 'lead' && !here.has(who))) continue
      for (const k of m.talks || []) { const to = k.kind === 'task' ? born.get(k.id) : k.kind === 'answer' && !k.to ? boss(who) : /^(?:main|lead|team-lead|tier ?1|parent|user)$/i.test(k.to) ? (k.to.toLowerCase() === 'parent' ? boss(who) : 'lead') : called.get(String(k.to).toLowerCase()); if (!to || to === who) continue; const o = { id: k.id, t: k.t, from: who, to, kind: k.kind, text: k.text || null, asked: k.asked, got: k.got || null, ...(k.bad ? { bad: true } : {}) }, key = JSON.stringify(o); if (this.toldTalk.get(k.id + who) !== key) { this.toldTalk.set(k.id + who, key); this.news.push(o) } }
      for (const [f, t, w, id] of m.files || []) { let e = opened.get(f.toLowerCase()); if (!e) { e = { f, list: [], who: new Set(), wrote: new Set() }; opened.set(f.toLowerCase(), e) } e.list.push([who, t, w, id]); e.who.add(who); if (w === 'w') e.wrote.add(who) } }
    // Only files that more than one opened, those that several changed first.
    this.shared = []; for (const e of [...opened.values()].filter((e) => e.who.size > 1).sort((a, b) => b.wrote.size - a.wrote.size || b.who.size - a.who.size).slice(0, 500)) { const list = e.list.sort((a, b) => a[1] - b[1]).slice(-80), o = { f: this.short(e.f), list }, key = JSON.stringify(o); if (this.toldFile.get(e.f) !== key) { this.toldFile.set(e.f, key); this.shared.push(o) } }
    // The older minds hardly ever change, so they go out on their own and only where something did.
    this.fresh = old.filter((o) => { const key = JSON.stringify(o); if (this.toldOld.get(o.id) === key) return false; this.toldOld.set(o.id, key); return true })
    const zone = -new Date(now).getTimezoneOffset(), from = now - 36e5, minutes = [new Array(60).fill(0), new Array(60).fill(0)]
    for (const m of [...(l ? [l] : []), ...this.minds.values()]) for (let i = m.steps.length - 1; i >= 0 && m.steps[i].at > from; i--) { const s = m.steps[i]; if (s.kind === 'you' || (s.kind === 'says' && !s.bad)) continue; minutes[s.bad ? 1 : 0][Math.min(59, Math.floor((s.at - from) / 6e4))]++ }
    // Tier 1 is at work while a step of it runs or its answer is still on its way, and at rest from the moment that is over.
    const still = l ? now - Math.max(l.last, l.woken || 0) : 0, act = l && !l.over && still < (l.open.size ? LOST : GONE), all = [...(this.before?.steps || []), ...(l?.steps || [])], did = all.filter((s) => s.kind !== 'says' || s.bad)
    return { now, zone, chat: this.chat, record: !!(l && stat(l.file)), from: l?.lines.cut && !this.past?.done ? l.first : null, first: this.before?.first || l?.first || null, folder: base(this.cwd.replace(/[\\/]+$/, '')), root: this.where?.root || null, copy: this.where?.copy || null, harness: H, proof: this.proof, minutes, stretches: this.stretches(), reading: this.past?.done || !this.record ? null : { minds: this.old.size + this.minds.size, left: this.behind || this.old.size - (this.past?.read || 0) },
      lead: l && { state: act ? 'work' : 'rest', running: l.open.size > 0, last: l.last || null, says: l.says, failed: l.failed || null, steps: did.filter((s) => s.kind !== 'you').length, bad: all.filter((s) => s.bad).length, written: l.written + (this.before?.written || 0), effort: l.effort || null, now: act ? l.steps.findLast((s) => s.kind !== 'you')?.what || null : null, file: l.file }, minds: minds.sort((a, b) => (b.last || 0) - (a.last || 0)) }
  }
  // Only what changed goes out: the picture as a whole when anything in it moved, and the steps from the first new one on.
  // Single steps are told of tier 1 and of whoever is at work; those of anybody else are read when somebody asks for them.
  round(now) {
    this.look(now); const s = this.scene(now), key = JSON.stringify({ ...s, now: 0 }), work = new Set(s.minds.filter((m) => m.state === 'work').map((m) => m.id)); let told = false
    for (const [id, m] of [['lead', this.lead], ...this.minds]) if (m && (m.lead || m.live || work.has(id)) && m.tell < m.steps.length) { for (let i = m.tell; i < m.steps.length; i += 800) say({ steps: id, from: i, rows: m.steps.slice(i, i + 800).map(ROW) }); m.tell = m.steps.length; told = true }
    for (let i = 0; i < this.fresh.length; i += 200) { say({ old: this.fresh.slice(i, i + 200) }); told = true }
    for (let i = 0; i < this.news.length; i += 400) { say({ talks: this.news.slice(i, i + 400) }); told = true }
    for (let i = 0; i < this.shared.length; i += 40) { say({ files: this.shared.slice(i, i + 40) }); told = true }
    if (key !== this.told) { this.told = key; say({ scene: s }); told = true }
    return told
  }
}
const ROW = (x) => [x.at, x.end, x.kind, x.what, x.bad ? 1 : 0, x.asked, x.got || null, x.id || null, x.out || null]
// The check is a program of its own that shares nothing with the harness, and it gives way to everything else.
function check(root) {
  return new Promise((done) => {
    const c = execFile(process.execPath, [path.join(import.meta.dirname, 'proof.mjs'), root], { timeout: 9e4, maxBuffer: 2 ** 26, windowsHide: true }, (e, out, err) => {
      const p = parse(out || ''); if (!p || !Array.isArray(p.checks)) return done({ failed: one(err || e?.message || 'It gave no answer.', 300), at: Date.now() })
      done({ at: p.at, took: p.took, hours: p.hours, verdict: p.verdict, checks: p.checks.map((x) => ({ id: x.id, title: x.title, state: x.state, line: one(x.line, 400), more: (x.more || []).slice(0, 12).map((y) => one(y, 300)), at: num(x.at) })), kinds: (p.kinds || []).slice(0, 30), refused: (p.refused || []).slice(0, 40).map((r) => ({ at: r.at, who: one(r.who, 60), what: one(r.what, 90), why: one(r.why, 300) })), minds: (p.minds || []).map((m) => ({ id: m.id, name: m.name, second: m.second, trouble: m.trouble })), chats: (p.chats || []).slice(0, 12).map((c) => ({ id: c.id, title: c.title })) })
    })
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* it runs as it is */ }
  })
}
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n')

// ---- One step, word for word, read at the moment somebody opens it
function step() {
  const MOST_ = 6000, cut = (t) => { const s = String(t ?? '').replace(/\r/g, ''); return s.length > MOST_ ? { text: s.slice(0, MOST_), more: s.length - MOST_ } : { text: s, more: 0 } }
  const line = (w) => { const [a, n] = String(w || '').split(',').map(Number); if (!(n > 0) || n > 2 ** 27) return null; let fd; try { fd = fs.openSync(arg('step'), 'r'); const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, a); return parse(b.toString('utf8')) } catch { return null } finally { if (fd !== undefined) fs.closeSync(fd) } }
  const id = arg('id'), x = line(arg('asked')), back = line(arg('got')), parts = [], part = (title, look, t) => { if (String(t ?? '').trim()) parts.push({ title, look, ...cut(t) }) }
  if (!x) return { failed: 'The record no longer holds this step.' }
  if (!id) { part(x.type === 'assistant' ? 'What it said' : 'What you wrote', 'text', flat(x.message?.content ?? x.attachment?.prompt)); return { parts } }
  const i = (x.message?.content || []).find((b) => b.type === 'tool_use' && b.id === id)?.input || {}, r = (back?.message?.content || []).find((b) => b.type === 'tool_result' && b.tool_use_id === id)
  if (i.old_string !== undefined || i.new_string !== undefined) part('What it changed', 'diff', diff(i.old_string, i.new_string)); else if (Array.isArray(i.edits)) i.edits.slice(0, 8).forEach((e) => part('What it changed', 'diff', diff(e.old_string, e.new_string)))
  else if (typeof i.content === 'string') part('What it wrote', 'code', i.content); else if (i.command !== undefined) part('Command', 'code', i.command); else if (i.q !== undefined) part('What it asked the harness', 'code', i.q + (i.text ? '\n\n' + i.text : ''))
  else if (i.prompt !== undefined || i.message !== undefined) part('What it handed over', 'text', typeof (i.prompt ?? i.message) === 'string' ? i.prompt ?? i.message : JSON.stringify(i.message, null, 2))
  else if (i.pattern !== undefined || i.query !== undefined) part('What it looked for', 'code', [i.pattern ?? i.query, i.path && 'in ' + i.path, i.glob && 'files ' + i.glob].filter(Boolean).join('\n')); else if (!i.file_path) part('What it asked with', 'code', Object.entries(i).map(([k, v]) => k.replace(/_/g, ' ') + ': ' + (typeof v === 'string' ? v : JSON.stringify(v))).join('\n'))
  if (r) part(r.is_error ? 'What went wrong' : 'What came back', 'code', flat(r.content))
  return { file: i.file_path || i.notebook_path || null, bad: r?.is_error === true, parts }
}
const diff = (a, b) => { const x = String(a ?? '').split('\n'), y = String(b ?? '').split('\n'); return `@@ -1,${x.length} +1,${y.length} @@\n` + [...x.map((l) => '-' + l), ...y.map((l) => '+' + l)].join('\n') }

if (arg('step') !== null) say(step())
else if (arg('mind') !== null) { const f = new Follow(arg('mind'), 0, false); f.update(); say({ rows: f.steps.map(ROW), written: f.written, effort: f.effort || null, says: f.over ? f.says : null, asked: f.asked || null }) }
else if (arg('check') !== null) say(await check(path.resolve(arg('check'))))
else {
  // Nobody listens any more: the panel was closed.
  process.stdout.on('error', () => process.exit(0))
  const w = new Watch(arg('cwd') || process.cwd(), arg('record')), once = process.argv.includes('--once'); let beat = 0
  if (once) { do { w.look(Date.now()); await new Promise((r) => setTimeout(r, 20)) } while ((w.where && (!w.proof || !can)) || (w.record && !w.past?.done)); w.round(Date.now()) } else {
    const go = () => { const now = Date.now(); let told = false; try { told = w.round(now) } catch (e) { say({ trouble: one(e?.message || e, 300) }) } if (told || now - beat > 5000) { beat = now; if (!told) say({ beat: now }) } }
    go(); setInterval(go, ROUND)
  }
}
