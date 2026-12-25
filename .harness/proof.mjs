// Is the harness really working? This file answers from what the app wrote down by itself (its records of every chat and
// every mind) and holds the harness's own files against that. It shares no code with the harness on purpose, so a mistake
// there can't hide itself here. It only reads.
//   node proof.mjs <project> [--session <chat>] [--app '{"percent":62,"resets":1767615000000}'] [--look '{...}']
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const arg = (name) => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : process.argv[i + 1] }
const parse = (t) => { try { return JSON.parse(t) } catch { return undefined } }
const LOOK = { proofHours: 24, silentMinutes: 10, lagMinutes: 3, readingMinutes: 20, loopTimes: 3, sameSteps: 12, circleSteps: 6, askMinutes: 60, tailMegabytes: 24, scanMegabytes: 1024, usagePoints: 5 }
const look = { ...LOOK, ...Object.fromEntries(Object.entries(parse(arg('look') || '{}') || {}).filter(([k, v]) => k in LOOK && Number.isFinite(v) && v > 0)) }
const ROOT = path.resolve(process.argv[2] || '.'), HOME = path.join(ROOT, '.harness'), STATE = path.join(HOME, 'state'), LEDGER = path.join(HOME, 'ledger')
const USER = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), NOW = Date.now(), MIN = 6e4, SINCE = NOW - look.proofHours * 36e5

// Reading. A file that exists but can't be understood is remembered as damaged, never taken for an empty one.
const damaged = new Set()
const text = (f) => { try { return fs.readFileSync(f, 'utf8') } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') damaged.add(f); return null } }
const json = (f) => { const t = text(f); if (t === null) return null; const v = parse(t.replace(/^\uFEFF/, '')); if (v === undefined) { damaged.add(f); return null } return v }
const rows = (f) => { const out = [], all = (text(f) || '').split('\n'); all.forEach((l, i) => { if (!l.trim()) return; const v = parse(l); if (v && typeof v === 'object') out.push(v); else if (i < all.length - 1) damaged.add(f) }); return out }
const stat = (f) => { try { return fs.statSync(f) } catch { return null } }
const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const time = (v) => { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0 }
const last = (...t) => Math.max(0, ...t.flat().filter(Number.isFinite))
const one = (t, n = 300) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
const span = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 1 ? 'less than a minute' : m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm' : Math.round(m / 1440) + ' days' }
const ago = (t) => (t ? (NOW - t < MIN ? 'just now' : span(NOW - t) + ' ago') : 'never')
const print = (v) => crypto.createHash('sha1').update(String(v)).digest('base64').slice(0, 12)
const many = (n, w, p = w + 's') => n + ' ' + (n === 1 ? w : p)
const flat = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b?.text ?? (b?.content ? flat(b.content) : '')).filter(Boolean).join('\n') : '')

// The app's records: one file per chat, and beside it one per mind.
function lines(file, size) {
  const most = look.tailMegabytes * 2 ** 20, from = Math.max(0, size - most), b = Buffer.alloc(size - from)
  let fd; try { fd = fs.openSync(file, 'r'); fs.readSync(fd, b, 0, b.length, from) } catch { return [] } finally { if (fd !== undefined) fs.closeSync(fd) }
  const all = b.toString('utf8').split('\n'); if (from) all.shift()
  return all
}
// A long day can be longer than the tail. What the person wrote is looked for further back, as far as this check reaches in
// time; steps and answers are not, because taking every line apart would be slow.
function older(file, end, until) {
  const out = [], piece = 8 * 2 ** 20, most = Math.max(0, end - look.scanMegabytes * 2 ** 20); let fd, from = end, rest = Buffer.alloc(0), reached = end <= 0
  try {
    fd = fs.openSync(file, 'r')
    while (from > most && !reached) {
      const start = Math.max(most, from - piece), b = Buffer.alloc(from - start + rest.length); fs.readSync(fd, b, 0, from - start, start); rest.copy(b, from - start); from = start
      // The first line of a piece is cut unless the piece begins the file, so it is kept for the next one.
      const cut = from === 0 ? 0 : b.indexOf(10) + 1, whole = b.subarray(cut); if (from > 0 && !cut) { rest = b; continue }
      rest = Buffer.from(b.subarray(0, cut))
      const found = new Set(); for (const sign of ['"type":"user"', '"queued_command"']) for (let i = whole.indexOf(sign); i >= 0; i = whole.indexOf(sign, i + 1)) { const a = whole.lastIndexOf(10, i) + 1, z = whole.indexOf(10, i); found.add(a); if (z < 0) break; i = z }
      for (const a of [...found].sort((x, y) => x - y)) { const z = whole.indexOf(10, a), l = whole.subarray(a, z < 0 ? undefined : z); if (l.length < 2e6 && l.indexOf('"tool_result"') < 0) out.push(l.toString('utf8')) }
      const t = time(/"timestamp":"([^"]+)"/.exec(whole.subarray(0, 65536).toString('latin1'))?.[1]); if (from === 0 || (t && t < until)) reached = true
    }
  } catch { return { lines: out, reached: false } } finally { if (fd !== undefined) fs.closeSync(fd) }
  return { lines: out, reached }
}
const OURS = /"command":"(?:h\/event|[^"]*\.harness[^"]*h\.mjs[^"]*)"/, PROGRAM = /^\s*<(?:task-notification|cross-session-message|agent-message|system-reminder|system-note|teammate-message|coordinator-relay|project_claude_message|relay|designer|wake|local-command|command-name|command-message|bash-|user-prompt-submit-hook)|^\s*\[(?:SYSTEM|MESSAGE FROM NON-USER|Request interrupted)|^\s*Caveat: The messages/
// A command that the app carries out by itself (/harness, /reload-plugins) and the lines the app writes for itself are no work
// of anybody, so they neither make a resting chat look busy nor count as something the harness should have heard.
const idle = (x) => x.type === 'system' || x.type === 'attachment' || (x.type === 'assistant' && x.message?.model === '<synthetic>') || (x.type === 'user' && !(Array.isArray(x.message?.content) && x.message.content.some((b) => b.type === 'tool_result')) && (x.isMeta || /^\s*<(?:local-command|command-|bash-)|^\s*\[Request interrupted/.test(flat(x.message?.content))))
function follow(file) {
  const st = stat(file), r = { file, at: 0, first: 0, steps: new Map(), said: [], refused: [], failed: [], results: new Map(), title: '', cwd: '', closed: false, lastText: '', usageAt: 0, effort: '', efforts: [], model: '', crashed: [], breaks: [], moves: [], runs: [], ends: [], heard: {}, short: false }
  if (!st) return r
  const tail = st.size - look.tailMegabytes * 2 ** 20, far = tail > 0 && !/agent-/.test(path.basename(file)) ? older(file, tail, Math.max(SINCE, BORN)) : { lines: [], reached: true }
  r.short = !far.reached; r.cut = tail > 0
  for (const l of [...far.lines, ...lines(file, st.size)]) {
    if (!l) continue
    // Most of a record is of no interest here, and taking every line apart would be slow.
    if (/^\{"(?:type":"(?:api-|call-|tools-used|atis|last-prompt|file-history))/.test(l)) continue
    const x = parse(l); if (!x) continue
    const t = time(x.timestamp); if (t && !idle(x)) { r.at = Math.max(r.at, t); r.first ||= t }
    if (x.cwd) r.cwd ||= x.cwd
    if (x.type === 'custom-title' || x.type === 'ai-title') r.title = x.customTitle || x.aiTitle || x.title || r.title
    // The app itself moved this chat, for example because its safeguards stopped an answer.
    if (x.type === 'system' && /^model_.*fallback/.test(x.subtype || '') && x.originalModel && x.fallbackModel) { r.moves.push({ t, from: x.originalModel, to: x.fallbackModel, why: x.apiRefusalCategory || x.trigger || '' }); continue }
    if (x.type === 'attachment') {
      const a = x.attachment || {}
      if (a.hookEvent && OURS.test(JSON.stringify({ command: a.command || '' }))) {
        // Only an event that ran through counts. One that crashed lets the step go on as if nobody had looked.
        if (/error|cancel|timeout/.test(a.type) && a.type !== 'hook_blocking_error') r.crashed.push({ t, event: a.hookEvent, why: one(a.stderr || a.content || a.type, 200), cancelled: a.type === 'hook_cancelled' })
        else { r.heard[a.hookEvent] = Math.max(r.heard[a.hookEvent] || 0, t); const s = a.hookEvent === 'PreToolUse' && r.steps.get(a.toolUseID); if (s) s.passed = true }
      }
      if (a.type === 'queued_command' && a.commandMode !== 'task-notification' && !(a.origin?.kind && a.origin.kind !== 'human')) { const s = flat(a.prompt).trim(); if (s && !PROGRAM.test(s)) r.said.push({ id: x.uuid, t, text: s, queued: true, file }) }
      continue
    }
    if (x.isSidechain && !/agent-/.test(path.basename(file))) continue
    const c = x.message?.content
    if (x.type === 'assistant') {
      if (x.message?.usage) r.usageAt = Math.max(r.usageAt, t)
      const level = typeof x.perTurnEffort === 'string' ? x.perTurnEffort : typeof x.effort === 'string' ? x.effort : ''
      if (level) { r.effort = level; r.efforts.push({ t, level }) }
      if (x.message?.model && !x.message.model.startsWith('<')) { r.model = x.message.model; r.runs.push({ t, model: r.model }) }
      for (const b of Array.isArray(c) ? c : []) if (b.type === 'tool_use') { r.steps.set(b.id, { t, name: b.name, what: one(b.input?.description || b.input?.command || b.input?.file_path || b.input?.q || b.input?.pattern || b.input?.to || '', 120), key: b.name + ' ' + print(JSON.stringify(b.input || {})), own: /h\.mjs/.test(JSON.stringify(b.input || {}).slice(0, 2000)), to: b.input?.to || b.input?.task_id || b.input?.agent_id || '', words: b.name === 'SendMessage' ? one(flat(b.input?.message), 20000) : '', passed: false }); r.closed = false } else if (b.type === 'text' && b.text?.trim()) { r.lastText = b.text; r.closed = x.message.stop_reason === 'end_turn'; if (r.closed) r.ends.push(t) }
    } else if (x.type === 'user') {
      const answers = (Array.isArray(c) ? c : []).filter((b) => b.type === 'tool_result')
      for (const b of answers) {
        const s = r.steps.get(b.tool_use_id), said = flat(b.content), deny = b.is_error && /^(?:<tool_use_error>)?PreToolUse:([\w-]+) hook error: ([\s\S]+)/.exec(said)
        if (s) s.done = t
        const held = !deny && b.is_error && /is not ended by anyone here|The guard over living minds/.test(said)
        if (deny || held) { if (s) { s.passed = true; s.refused = true } r.refused.push({ t, tool: deny ? deny[1] : s?.name || '', why: one(deny ? deny[2] : said, 400), force: held }) } else r.results.set(b.tool_use_id, { t, print: print(said), rough: print(said.replace(/\d+/g, '#')), error: b.is_error ? one(said.replace(/\d+(?:\.\d+)?\s?m?s\b/g, ''), 220) : '' })
      }
      if (!answers.length && !x.isMeta && !x.isCompactSummary && !(x.origin?.kind && x.origin.kind !== 'human')) { const s = flat(c).trim(); if (/^\[Request interrupted/.test(s)) r.breaks.push(t); if (s && !PROGRAM.test(s) && !/^\/[\w:-]+$/.test(s)) r.said.push({ id: x.uuid, t, text: s, file }) }
    }
  }
  // An event cut off by the person's own stop is no crash.
  r.crashed = r.crashed.filter((e) => !e.cancelled || !r.breaks.some((t) => Math.abs(t - e.t) < 10000))
  // The file was last touched when its last line was written; the earlier of the two is the safe one.
  r.at = r.at ? Math.min(r.at, st.mtimeMs) : st.mtimeMs
  return r
}
const BORN = time(/"t":("[^"]+"|\d+)/.exec((text(path.join(STATE, 'events.jsonl')) || '').slice(0, 2000))?.[1]?.replace(/^"|"$/g, '').replace(/^(\d+)$/, (n) => new Date(Number(n)).toISOString()))
const mangled = ROOT.replace(/[^A-Za-z0-9]/g, '-'), noted = rows(path.join(STATE, 'transcripts.jsonl')), starts = rows(path.join(STATE, 'agents.jsonl'))
const speakers = new Set(rows(path.join(LEDGER, 'human', 'messages.jsonl')).filter((m) => m.source !== 'import' && m.session).map((m) => m.session + '.jsonl'))
const dirs = new Set([...noted.map((x) => x.dir), ...starts.map((x) => x.transcript && path.dirname(x.transcript))].filter(Boolean))
for (const d of list(path.join(USER, 'projects'))) if (d.isDirectory()) { const p = path.join(USER, 'projects', d.name); if (d.name === mangled || d.name.startsWith(mangled + '-') || [...speakers].some((f) => stat(path.join(p, f)))) dirs.add(p) }
const inside = (cwd) => { if (!cwd) return true; const n = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase(), a = n(cwd), b = n(ROOT); return a === b || a.startsWith(b + '/') }
const chats = [], minds = []
for (const dir of dirs) for (const f of list(dir)) {
  const p = path.join(dir, f.name)
  if (f.isFile() && f.name.endsWith('.jsonl') && !f.name.startsWith('agent-')) { if ((stat(p)?.mtimeMs || 0) > SINCE) { const c = follow(p); if (inside(c.cwd) || dir === path.join(USER, 'projects', mangled) || speakers.has(f.name)) chats.push({ ...c, id: f.name.slice(0, -6) }) } }
  else if (f.isDirectory()) for (const a of list(path.join(p, 'subagents'))) if (/^agent-.+\.jsonl$/.test(a.name)) { const q = path.join(p, 'subagents', a.name); if ((stat(q)?.mtimeMs || 0) > SINCE) { const meta = parse(text(q.replace(/\.jsonl$/, '.meta.json')) || '{}') || {}; minds.push({ ...follow(q), id: a.name.slice(6, -6), chat: f.name, role: meta.agentType || '', task: one(meta.description, 160), name: meta.name || '' }) } }
}

// The harness's own files, as it wrote them.
const events = rows(path.join(STATE, 'events.jsonl')), values = new Map(rows(path.join(LEDGER, 'values.jsonl')).map((v) => [v.name, v.value])), defs = json(path.join(HOME, 'core', 'values.def.json')) || {}
const value = (n) => values.get(n) ?? defs[n]?.baseline ?? null
const messages = rows(path.join(LEDGER, 'human', 'messages.jsonl')), reviews = rows(path.join(LEDGER, 'human', 'reviews.jsonl')), pending = json(path.join(STATE, 'human-pending.json')) || [], around = json(path.join(STATE, 'human-around.json')) || {}
const panel = json(path.join(STATE, 'panel.json')), beat = json(path.join(STATE, 'serve.json')), force = json(path.join(STATE, 'force.json')), offNote = json(path.join(STATE, 'off.json')), done = json(path.join(STATE, 'done.json'))
const heat = last(list(path.join(STATE, 'heat')).map((f) => time(json(path.join(STATE, 'heat', f.name))?.at)))
for (const f of ['resting.json', 'journal.json', 'usage-estimate.json', 'clock.json']) json(path.join(STATE, f))

// How hard somebody thinks, and whether a change of that level leaves their warm context as it is. Known for these lines.
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'], keeps = (model) => { const m = /(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model || ''); if (!m) return null; const v = Number(m[2]) + Number(m[3] || 0) / 10; return v >= { opus: 5.5, sonnet: 5.5, haiku: 5.5, fable: 5.1, mythos: 5.1 }[m[1]] }
// Who is at work. The app's record decides; the harness's list only tells which minds it knows of.
const silent = (value('watch.silent') || look.silentMinutes) * MIN, known = new Map()
for (const e of starts) { if (e.what === 'start') known.set(e.id, { ...e, open: true }); else if (e.what === 'stop' || e.what === 'cut') { const k = known.get(e.id); if (k) k.open = false } }
// Going in circles: the same step or group of steps over and over with the same answer. A new answer is progress, unless only
// its numbers change for a very long time.
function circle(steps) {
  for (const [field, least] of [['print', look.sameSteps], ['rough', look.sameSteps * 3]]) for (let size = 1; size <= look.circleSteps; size += 1) {
    const mark = (s) => s.key + ' ' + s.got?.[field]; let n = 0
    while (n + size < steps.length && mark(steps.at(-1 - n)) === mark(steps.at(-1 - n - size))) n += 1
    if (n + size >= least && n + size >= size * look.loopTimes) return { size, times: Math.floor((n + size) / size) }
  }
  return null
}
const names = new Map(); for (const e of rows(path.join(LEDGER, 'minds', 'minds.jsonl'))) if (e.id) names.set(e.id, e.name)
const chatAt = (id) => last(chats.filter((c) => c.id === id).map((c) => c.at), minds.filter((m) => m.chat === id).map((m) => m.at))
const everyone = new Map(minds.map((m) => [m.id, m]))
for (const [id, k] of known) if (k.open && !everyone.has(id)) everyone.set(id, { id, chat: k.session, role: k.role, task: one(k.task, 160), name: '', at: k.t, missing: true, steps: new Map(), results: new Map(), refused: [], said: [] })
const people = [...everyone.values()].map((m) => {
  const k = known.get(m.id), at = m.at, alive = NOW - chatAt(m.chat) < silent, open = k ? k.open : !m.closed
  const runs = [...m.steps.values()].filter((s) => !s.done).at(-1), errors = []
  // Two errors taking turns, or one whose numbers change, are the same trouble.
  // A bare exit code says nothing about the trouble, so it is the same one only for the same step.
  const kin = (e, id) => (/^(?:<[^>]+>)?\s*(?:Error: )?Exit code \d+\W*$/i.test(e) ? 'exit ' + m.steps.get(id)?.key : e.replace(/0x[\da-f]+|\d+(?:\.\d+)?/gi, '#')), sorts = new Set(); for (const [id, r] of [...m.results].reverse()) { if (!r.error) break; sorts.add(kin(r.error, id)); if (sorts.size > 2) break; errors.push(r.error) }
  const kinds = Math.max(1, Math.min(2, sorts.size)), stuck = errors.length >= look.loopTimes * kinds, steps = [...m.steps].filter(([, s]) => s.done && !/^(?:mcp__h__|TaskOutput|BashOutput|Monitor)/.test(s.name)).map(([id, s]) => ({ ...s, got: m.results.get(id) })), ring = circle(steps)
  const gone = open && !alive, quiet = open && alive && NOW - at > silent
  return { id: m.id, name: names.get(m.id) || m.name || '', role: m.role || k?.role || '', second: (m.role || k?.role) === 'manager', task: m.task || one(k?.task, 160), chat: m.chat, parent: k?.parent || '', at, effort: m.effort || null, keepsCache: keeps(m.model), atWork: open && alive, gone, known: !!k, step: runs ? one(runs.name.replace(/^mcp__h__h$/, 'harness') + ' ' + runs.what, 160) : one(m.lastText, 160),
    trouble: open && alive ? (quiet ? 'No sign of life for ' + span(NOW - at) + (runs ? ', in the middle of: ' + one(runs.name + ' ' + runs.what, 100) : '') : stuck && errors.length ? (kinds > 1 ? 'Two errors in turn, ' : 'The same error ') + errors.length + ' times in a row: ' + errors[0] : ring ? (ring.size === 1 ? 'The same step ' + ring.times + ' times in a row: ' : 'The same ' + ring.size + ' steps in a circle, ' + ring.times + ' times: ') + one(steps.slice(-ring.size).map((s) => s.name + ' ' + s.what).join(', '), 160) : null) : null }
})
const atWork = people.filter((p) => p.atWork), second = atWork.filter((p) => p.second), third = atWork.filter((p) => !p.second)
const appAt = last(chats.map((c) => c.at), minds.map((m) => m.at)), active = NOW - appAt < look.lagMinutes * MIN

// Since when the harness has been here: nothing before that is held against it.
const live = messages.filter((m) => m.source !== 'import'), origin = Math.min(...[time(events[0]?.t), time(live[0]?.at)].filter(Boolean), NOW)

// The checks. works = proven now or lately; quiet = had no occasion yet; off = not there or not running; look = the
// records can't settle it, a person can; wrong = the
// records contradict it.
const checks = [], add = (id, title, state, line, more = [], at = 0) => checks.push({ id, title, state, line, more: more.filter(Boolean).slice(0, 12).map((m) => one(m, 400)), at: at || null })
const guard = (id, title, fn) => { try { fn((...a) => add(id, title, ...a)) } catch (e) { add(id, title, 'wrong', 'This check itself failed: ' + (e?.message || e)) } }

guard('events', 'Every step passes through the harness', (say) => {
  const files = [path.join(ROOT, '.claude', 'settings.json'), path.join(ROOT, '.claude', 'settings.local.json'), path.join(USER, 'settings.json')], own = json(files[0]) || {}, blocked = files.filter((f) => json(f)?.disableAllHooks === true)
  const need = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop'], ours = (h) => /harness[\\/]+(?:hook|h)\.mjs|"server":"h"/.test(JSON.stringify(h)), missing = need.filter((e) => !(own.hooks?.[e] || []).some((g) => (g.hooks || []).some(ours)))
  if (blocked.length) return say('off', 'Switched off by a setting, so nothing is enforced.', blocked.map((f) => 'disableAllHooks is on in ' + f))
  if (missing.length) return say('off', missing.length === need.length ? 'It is not connected to the app, so nothing is enforced.' : 'Only partly connected: ' + many(missing.length, 'event') + ' never reach' + (missing.length === 1 ? 'es' : '') + ' it.', ['Missing in .claude/settings.json: ' + missing.join(', ')])
  // Connected to the wrong steps is the same as not connected.
  const covers = (tool) => (own.hooks.PreToolUse || []).some((g) => { if (!(g.hooks || []).some(ours)) return false; if (!g.matcher || g.matcher === '*') return true; try { return new RegExp('^(?:' + g.matcher + ')$').test(tool) } catch { return false } }), blind = ['Edit', 'Write', 'Bash', 'Agent'].filter((t) => !covers(t))
  if (blind.length) return say('wrong', 'Connected, but these steps go past it: ' + blind.join(', ') + '.', ['The matcher under PreToolUse in .claude/settings.json leaves them out.'])
  const every = [...chats, ...minds], fell = every.flatMap((c) => c.crashed).filter((x) => x.t > SINCE), deaf = [...new Set(fell.map((x) => x.event))].filter((ev) => { const at = last(fell.filter((x) => x.event === ev).map((x) => x.t)); return at >= last(every.map((c) => c.heard[ev] || 0)) })
  if (deaf.length) return say('wrong', 'It crashes when the app calls it, and the work goes on without it: ' + deaf.join(', ') + '.', fell.slice(-4).map((x) => ago(x.t) + ', ' + x.event + ': ' + x.why), last(every.flatMap((c) => Object.values(c.heard))))
  const steps = every.flatMap((c) => [...c.steps.values()].filter((s) => s.t > SINCE && s.done && s.name !== 'mcp__h__event')).sort((a, b) => a.t - b.t), passed = steps.filter((s) => s.passed), after = steps.filter((s) => s.t > (passed.at(-1)?.t || 0))
  const sign = last(events.filter((e) => e.s || !String(e.k).startsWith('h ')).map((e) => time(e.t)), starts.map((e) => time(e.t)), messages.filter((m) => m.source !== 'import').map((m) => time(m.at)), time(around.answeredAt), list(path.join(STATE, 'seen')).map((d) => stat(path.join(STATE, 'seen', d.name))?.mtimeMs || 0)), touched = Math.min(sign || 0, last(list(STATE).filter((f) => f.isFile() && f.name !== 'panel.json' && !f.name.startsWith('index')).map((f) => stat(path.join(STATE, f.name))?.mtimeMs || 0)) || 0)
  // The app leaves a mark at a step only where the harness had something to say about it. So a step without a mark is no gap
  // as long as the harness itself wrote something down at that step or later: every event it hears leaves its status anew.
  const heard = last(every.flatMap((c) => Object.values(c.heard)), panel ? time(panel.at) : 0, sign), past = after.filter((s) => s.t > heard + 5000)
  if (passed.length || steps.length) {
    if (past.length >= look.loopTimes) return say('wrong', 'It heard nothing of the last ' + past.length + ' steps.', ['The last sign of it: ' + ago(heard), ...past.slice(-4).map((s) => s.name + ' ' + s.what)], heard)
    if (heard && passed.length) return say('works', 'It heard the newest step, ' + ago(last(steps.map((x) => x.done)) || heard) + '. ' + many(steps.length, 'step') + ' in the last ' + look.proofHours + ' hours.', [...(every.some((c) => c.cut) ? ['Counted in the newest ' + look.tailMegabytes + ' MB of each chat.'] : []), many(passed.length, 'step') + ' carry its own mark in the app’s record, because it had something to say there. The others it let pass in silence.'], heard)
    // Heard, but none of the steps passed through it: seen, not working. Nothing is claimed for a step that did not pass.
    if (heard) return say('quiet', 'Seen, but no step has passed through it yet. ' + many(steps.length, 'step') + ' in the last ' + look.proofHours + ' hours.', [], heard)
  }
  if (!sign) return say(appAt ? 'off' : 'quiet', appAt ? 'Connected, but it has never heard anything from the app.' : 'Connected. No chat has been open here yet.')
  if (appAt - touched > look.lagMinutes * MIN) return say('wrong', 'The app worked ' + ago(appAt) + ', but the harness last heard something ' + ago(touched) + '.', [], touched)
  return say(steps.length && !passed.length ? 'quiet' : 'works', 'Connected, last heard something ' + ago(touched) + '.', steps.length ? [many(steps.length, 'step') + ' in the app’s records carry no mark of having passed, so this rests on the harness’s own files.'] : [], touched)
})
guard('process', 'The process that stays', (say) => {
  const at = time(beat?.at)
  if (!json(path.join(ROOT, '.mcp.json'))?.mcpServers?.h) return say('off', 'It is not set up for the app.', ['.mcp.json has no entry h'])
  if (!at) return say('off', 'Never seen running. It starts when a chat is opened here.')
  if (active && NOW - at > 2 * MIN) return say('wrong', 'The app is at work, but it last answered ' + ago(at) + '.', [], at)
  say(NOW - at < 2 * MIN ? 'works' : 'quiet', NOW - at < 2 * MIN ? 'Running, last heartbeat ' + ago(at) + '.' : 'No chat is open. Last heartbeat ' + ago(at) + '.', [], at)
})
guard('force', 'Nobody ends a mind at work', (say) => {
  const dir = path.join(ROOT, '.claude', 'skills', 'harness-force'), there = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.js'].filter((f) => !stat(path.join(dir, f))), acted = events.filter((e) => e.k === 'force'), at = last(time(force?.at), heat), held = [...chats, ...minds].flatMap((c) => c.refused.filter((x) => x.force)), times = [...acted.map((e) => time(e.t)), ...held.map((x) => x.t)], lastAct = times.length ? ['Refused ' + many(times.length, 'time') + ', last ' + ago(last(times))] : ['It never had to refuse so far.']
  // What got through counts more than what is installed.
  // Only plain orders to end count as proof. Everything else is judged by what happened next, never by its words.
  const ends = /\byour (?:task|work|job)\b[^.!?]{0,12}\b(?:cancell?ed|aborted|terminated|over)\b|(?:^|[.!?]\s+)(?:stop|abort|cancel) (?:now|working|everything|immediately|your (?:task|work|job)|what you)\b|\byou(?:'re| are) (?:dismissed|fired|no longer needed)\b/i, part = (w) => { const m = ends.exec(w); return m ? one(w.slice(Math.max(0, m.index - 60)).replace(/^[.!?]\s+/, ''), 200) : one(w, 200) }, victim = (s) => minds.find((m) => m.id === s.to || m.name === s.to || names.get(m.id) === s.to)
  const past = [...chats, ...minds].flatMap((c) => [...c.steps.entries()].map(([id, s]) => ({ ...s, result: c.results.get(id) }))).filter((s) => s.t > SINCE && s.t >= origin && s.done && !s.refused && !s.result?.error && !(done?.ok === true && time(done.at) <= s.t) && (/^(?:TaskStop|KillShell)$/.test(s.name) ? victim(s) : s.name === 'SendMessage' && ends.test(s.words) && victim(s)))
  if (past.length) return say('wrong', many(past.length, 'time') + ' somebody was told to end work and it went through.', [...past.slice(-4).map((s) => ago(s.t) + ', ' + (names.get(victim(s).id) || victim(s).name || victim(s).task || s.to) + ': ' + (s.words ? '“' + part(s.words) + '”' : s.name)), ...lastAct], at)
  // A mind that got a message in the middle of its work and has been silent ever since: maybe ended in other words. One that
  // ended its turn right after a message mostly just finished, and no record tells the two apart, so that is only listed.
  const orders = new Map(), after = new Map()
  for (const s of [...chats, ...minds].flatMap((c) => [...c.steps.values()]).filter((s) => s.name === 'SendMessage' && s.done && !s.refused && s.t > SINCE && s.t >= origin && !(done?.ok === true && time(done.at) <= s.t))) {
    const m = victim(s), own = m ? [...m.steps.values()] : []; if (!own.length || !own.some((x) => x.t <= s.t)) continue
    const before = last(own.filter((x) => x.t <= s.t).map((x) => x.t)); if (m.ends.some((t) => t >= before && t <= s.t)) continue
    if (m.closed) { if (!own.some((x) => x.t > s.t)) after.set(m.id, { s, m }) } else if (own.every((x) => x.done) && NOW - m.at > silent && NOW - m.at < look.askMinutes * MIN && own.filter((x) => x.t > s.t).length < look.loopTimes) orders.set(m.id, { s, m })
  }
  const called = (m) => names.get(m.id) || m.name || m.task || m.role
  lastAct.push(...[...after.values()].slice(-3).map(({ s, m }) => called(m) + ' ended its turn after the message “' + one(s.words, 140) + '” with the words “' + one(m.lastText, 140) + '”'))
  if (orders.size) return say('look', many(orders.size, 'mind') + ' went silent after a message. Read whether it was an order to end.', [...[...orders.values()].slice(-4).map(({ s, m }) => ago(s.t) + ', ' + called(m) + ': “' + one(s.words, 300) + '”'), ...lastAct], at)
  if (there.length) return say('off', 'The part inside the app is not installed.', ['Missing in .claude/skills/harness-force: ' + there.join(', '), ...lastAct])
  if (!at) return say('off', 'Installed, but the app has never loaded it.', ['Until then only the events refuse it, and a stop can still get past them.', ...lastAct])
  const app = last(chats.map((c) => c.usageAt), minds.map((m) => m.usageAt))
  if (app - at > look.lagMinutes * MIN) return say('wrong', 'Loaded once, but it no longer notices the steps. Last sign ' + ago(at) + ', last step ' + ago(app) + '.', lastAct, at)
  say('works', 'Loaded inside the app, last sign ' + ago(at) + '.', lastAct, at)
})
guard('recorded', 'Every message of yours is recorded', (say) => {
  const said = new Map(); for (const c of chats) for (const s of c.said) if (s.t > SINCE && s.t >= origin - 5000 && ![...said.values()].some((o) => o.text === s.text && (o.id === s.id || o.t === s.t || (o.file === s.file && !!o.queued !== !!s.queued && Math.abs(o.t - s.t) < 5 * MIN)))) said.set(said.size, { ...s, busy: s.queued && !c.closed })
  const have = new Map(); for (const m of messages) have.set(m.text.trim(), (have.get(m.text.trim()) || 0) + 1)
  const typed = (t) => /^\/[\w:-]+\s+([\s\S]+)$/.exec(t)?.[1] || t, lost = [], soon = []
  for (const s of said.values()) { const k = [s.text, typed(s.text)].find((t) => have.get(t) > 0); if (k) have.set(k, have.get(k) - 1); else if (s.busy) soon.push(s); else if (NOW - s.t > 5000) lost.push(s) }
  // A chat copied into a fork repeats old messages; what another chat says in the same words at the same time is one message.
  const real = lost.filter((s) => ![...said.values()].some((o) => o !== s && o.file !== s.file && o.text === s.text && Math.abs(o.t - s.t) < MIN)), short = chats.filter((c) => c.short), at = last(live.map((m) => time(m.at)))
  if (real.length) return say('wrong', many(real.length, 'message') + ' in the chat ' + (real.length === 1 ? 'was' : 'were') + ' never recorded.', real.slice(-5).map((s) => ago(s.t) + ': “' + one(s.text, 160) + '”'), at)
  const late = [...said.values()].filter((x) => { const same = messages.filter((m) => m.text.trim() === x.text); return same.length && same.every((m) => m.source === 'import') })
  if (late.length) return say('wrong', many(late.length, 'message') + ' of yours went unheard when you wrote ' + (late.length === 1 ? 'it' : 'them') + ' and ' + (late.length === 1 ? 'was' : 'were') + ' found only later.', late.slice(-5).map((x) => ago(x.t) + ': “' + one(x.text, 160) + '”'), at)
  if (!said.size && !live.length) return say('quiet', 'You have not written here yet.')
  say('works', (said.size ? 'All ' + many(said.size, 'message') + ' in the app’s own records ' + (said.size === 1 ? 'is' : 'are') + ' there.' : many(live.length, 'message') + ' on record. The app keeps none from this period to compare.') + (soon.length ? ' ' + soon.length + ' more came in mid-turn and ' + (soon.length === 1 ? 'is' : 'are') + ' picked up when it ends.' : ''), short.length ? ['Not checked: the oldest part of ' + many(short.length, 'very long chat') + ', beyond the newest ' + look.scanMegabytes + ' MB.'] : [], at)
})
guard('reviewed', 'Every message is reviewed before other work', (say) => {
  const seen = new Set(reviews.filter((r) => r.by !== 'judge').map((r) => r.id)), open = live.filter((m) => !seen.has(m.id)), late = open.filter((m) => time(around.answeredAt) > time(m.at) || live.some((x) => time(x.at) > time(m.at) && seen.has(x.id))), at = last(reviews.filter((r) => r.by !== 'judge').map((r) => time(r.at)))
  if (late.length) return say('wrong', many(late.length, 'message') + ' got an answer but ' + (late.length === 1 ? 'was' : 'were') + ' never reviewed.', late.slice(-5).map((m) => ago(time(m.at)) + ': “' + one(m.text, 160) + '”'), at)
  if (open.length) return say(NOW - time(open[0].at) > look.lagMinutes * MIN ? 'wrong' : 'quiet', many(open.length, 'message') + ' ' + (open.length === 1 ? 'waits' : 'wait') + ' for a review, the oldest since ' + span(NOW - time(open[0].at)) + '.', open.slice(-5).map((m) => '“' + one(m.text, 160) + '”'), at)
  if (!live.length) return say('quiet', 'Nothing to review yet.')
  // Whether it really came first shows only in the steps between a message and its review.
  const early = live.filter((m) => time(m.at) > SINCE).flatMap((m) => { const v = reviews.find((x) => x.by !== 'judge' && x.id === m.id), c = chats.find((x) => x.id === m.session); if (!v || !c) return []; // A message written in the middle of a turn reaches the harness only when that turn ends, so it counts from there.
    const mid = c.said.find((s) => s.queued && s.text === m.text.trim() && Math.abs(s.t - time(m.at)) < 5 * MIN), from = mid ? c.ends.find((t) => t >= mid.t) ?? time(v.at) : time(m.at)
    const n = [...c.steps.values()].filter((s) => s.done && !s.refused && s.t > from + 1000 && s.t < time(v.at) - 1000 && !/^(?:Read|Grep|Glob|ToolSearch|LSP|mcp__h__\w+)$|get_usage$/.test(s.name) && !(s.name === 'SendMessage' && !minds.some((x) => x.id === s.to || x.name === s.to || names.get(x.id) === s.to)) && !s.own).length; return n ? [{ m, n }] : [] })
  if (early.length) return say('wrong', many(early.length, 'message') + ' had to wait while other work went on.', early.slice(-5).map((e) => ago(time(e.m.at)) + ', ' + many(e.n, 'step') + ' before its review: “' + one(e.m.text, 140) + '”'), at)
  const wait = live.map((m) => time(reviews.find((r) => r.by !== 'judge' && r.id === m.id)?.at) - time(m.at)).filter((x) => x >= 0)
  say('works', 'All ' + many(live.length, 'message') + '. The last review took ' + span(wait.at(-1) || 0) + ' to arrive.', [], at)
})
const start = json(path.join(HOME, 'human', 'charter.json'))?.scale?.start ?? null
let score = start; for (const r of reviews) score = r.by === 'judge' ? r.result : Number.isFinite(r.score) ? Math.min(score ?? r.score, r.score) : score
let unproven = []
guard('judge', 'A higher score comes from the judge', (say) => {
  const readings = reviews.filter((r) => r.by === 'judge'), sat = readings.length ? [...dirs].flatMap((d) => list(d).filter((x) => x.isDirectory()).flatMap((x) => list(path.join(d, x.name, 'subagents')).filter((a) => a.name.endsWith('.meta.json')).map((a) => path.join(d, x.name, 'subagents', a.name)))).filter((f) => parse(text(f) || '{}')?.agentType === 'judge').map((f) => follow(f.replace(/\.meta\.json$/, '.jsonl'))) : []
  unproven = readings.filter((r) => !sat.some((j) => j.first && time(r.at) >= j.first - 5000 && time(r.at) <= j.at + 5 * MIN && Object.entries(r.scores || {}).every(([id, s]) => j.lastText.includes(id) && j.lastText.includes(String(s?.n ?? s)))))
  const at = last(readings.map((r) => time(r.at))), after = reviews.slice(reviews.findLastIndex((r) => r.by === 'judge') + 1).filter((r) => r.score > score), waits = after.length ? [many(after.length, 'proposed rise') + ' waiting for the judge, up to ' + Math.max(...after.map((r) => r.score)) + '. Until then the score stays ' + score + '.'] : []
  const differs = Number.isFinite(panel?.score) && score !== null && panel.score !== score && NOW - time(panel.at) < silent ? ['The panel data says ' + panel.score + ', the log adds up to ' + score + '.'] : []
  if (unproven.length) return say('wrong', 'The score of ' + score + ' is unproven: ' + many(unproven.length, 'reading') + ' booked, but the app has no record of a judge at that time.', [...unproven.slice(-4).map((r) => ago(time(r.at)) + ': set to ' + r.result), ...differs], at)
  if (differs.length) return say('wrong', differs[0], waits, at)
  // A judge that was told the answer is no judge. Its brief is shown either way.
  const told = sat.filter((j) => j.first > SINCE && j.said[0]).map((j) => ({ t: j.first, text: j.said[0].text })), led = told.filter((j) => !/^\W*read and score\W*$/i.test(j.text))
  if (led.length) return say('wrong', many(led.length, 'judge') + ' got more than “Read and score.”, so that reading proves nothing.', led.slice(-3).map((j) => ago(j.t) + ': “' + one(j.text, 240) + '”'), at)
  if (!readings.length) return say('quiet', 'No judge has read yet, so nothing has raised the score.', waits)
  say('works', many(readings.length, 'reading') + ', each with a judge in the app’s own records. The last one ' + ago(at) + '.', [...waits, told.length && 'What the last judge was asked: “' + one(told.at(-1).text, 200) + '”'], at)
})
const usage = rows(path.join(STATE, 'usage.jsonl')).filter((u) => u.limits?.five_hour), limits = json(path.join(STATE, 'limits.json')), off = json(path.join(STATE, 'clock.json'))?.offMs || 0, target = value('usage.target')
guard('pace', 'Work stops in time for the 5-hour limit', (say) => {
  const app = parse(arg('app') || 'null'), r = usage.at(-1), used = r?.limits.five_hour.used ?? null, at = r ? time(r.at) - off : 0, resets = r?.limits.five_hour.resets || 0, mine = app && Number.isFinite(app.percent) ? app.percent : null
  const facts = [mine !== null && 'The app says ' + Math.round(mine) + '%' + (used !== null ? ', the harness ' + Math.round(used) + '%.' : '.'), limits && 'The app’s own numbers last reached it ' + ago(time(limits.at)) + '.']
  if (target === null) return say('off', 'No limit is set, so nothing would stop at 95%.', ['usage.target is undecided', ...facts])
  if (used === null) return say('off', 'It has no reading of the window, so it could not stop anything.', ['The limit is set to ' + target + '%.', ...facts])
  if (resets && resets < NOW + off) return say('quiet', 'The window it last read has ended. A new reading is due.', facts, at)
  if (mine !== null && Math.abs(mine - used) > look.usagePoints) return say('wrong', 'It counts with ' + Math.round(used) + '%, but the app says ' + Math.round(mine) + '%.', facts, at)
  if (active && NOW - at > look.readingMinutes * MIN) return say('wrong', 'Work goes on, but its last reading is ' + span(NOW - at) + ' old.', facts, at)
  const hand = /hand/.test(r.source || '')
  if (hand && mine === null) return say('off', 'It counts with ' + Math.round(used) + '%, but that number was typed in and nothing confirms it.', facts, at)
  const over = usage.find((u) => u.limits.five_hour.resets === resets && u.limits.five_hour.used >= target), late = over ? minds.filter((m) => [...m.steps.values()].some((s) => s.t > time(over.at) - off + silent && s.done)) : []
  if (late.length) return say('wrong', many(late.length, 'mind') + ' worked on after ' + target + '% was reached.', facts, at)
  const same = usage.filter((u) => u.limits.five_hour.resets === resets), a = same.find((u) => time(r.at) - time(u.at) < 60 * MIN) || r, per = time(r.at) > time(a.at) ? (used - a.limits.five_hour.used) / (time(r.at) - time(a.at)) : null, end = per === null || !resets ? null : used + per * Math.max(0, resets - NOW - off)
  say('works', Math.round(used) + '% used, limit at ' + target + '%, read ' + ago(at) + '.', [over && 'The limit was reached; only tier 1 has worked since.', end !== null && (end > 100 ? 'At the pace of the last hour the window runs out before the reset.' : 'At the pace of the last hour it ends at about ' + Math.round(end) + '%.'), ...facts], at)
})
guard('minds', 'The minds at work are really working', (say) => {
  const sick = atWork.filter((p) => p.trouble), ids = new Set(atWork.map((p) => p.id)), claims = [...known.values()].filter((k) => k.open), dead = people.filter((p) => p.gone && p.known), hidden = atWork.filter((p) => !p.known), more = [...sick.map((p) => (p.name || p.role || p.id) + (p.task ? ' (' + p.task + ')' : '') + ': ' + p.trouble)]
  if (dead.length) more.push(many(dead.length, 'mind') + ' the harness still lists as working ' + (dead.length === 1 ? 'is' : 'are') + ' gone: the chat ended without a report.')
  if (hidden.length) more.push(many(hidden.length, 'mind') + ' at work that the harness does not know of: ' + hidden.map((p) => p.name || p.role || p.id).join(', '))
  const at = last(atWork.map((p) => p.at))
  if (sick.length) return say('wrong', many(sick.length, 'mind') + ' of ' + atWork.length + (sick.length === 1 ? ' hangs or repeats itself.' : ' hang or repeat themselves.'), more, at)
  if (dead.length || hidden.length) return say('wrong', 'The harness counts ' + claims.length + ' at work, the app’s records show ' + ids.size + '.', more, at)
  if (!atWork.length) return say('quiet', 'Nobody is at work, and the harness says the same.', [], last(minds.map((m) => m.at)))
  say('works', 'All ' + atWork.length + ' at work took a step in the last ' + (NOW - Math.min(...atWork.map((p) => p.at)) < 1.5 * MIN ? 'minute' : span(NOW - Math.min(...atWork.map((p) => p.at)))) + '.', [], at)
})
// Who answers. Only a move by the app counts, and only until the first one is back; a choice of the person is a choice.
const plain = (m) => { const x = /(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(m || ''); return x ? x[1][0].toUpperCase() + x[1].slice(1) + ' ' + x[2] + (x[3] ? '.' + x[3] : '') : one(m, 40) }
const same = (a, b) => plain(a) === plain(b), movedNow = (c) => { const v = c.moves.at(-1); if (!v) return null; const next = c.runs.filter((x) => x.t > v.t); return next.length && !same(next.at(-1).model, v.to) ? null : v }
const cause = (w) => ({ cyber: 'its safeguards took a message for a cybersecurity matter', refusal: 'its safeguards stopped an answer', overloaded: 'the first one was overloaded' })[w] || (w ? 'the reason it gives: ' + w : 'it gives no reason')
const moved = chats.filter((c) => NOW - c.at < silent).sort((a, b) => b.at - a.at).map((c) => ({ c, v: movedNow(c) })).filter((x) => x.v)
guard('chosen', 'Tier 1 runs on what you chose', (say) => {
  const away = minds.filter((m) => m.at > SINCE && !m.closed && NOW - m.at < silent).map((m) => ({ m, v: movedNow(m) })).filter((x) => x.v), old = chats.flatMap((c) => c.moves).filter((v) => v.t > SINCE), more = old.slice(-4).map((v) => ago(v.t) + ': ' + plain(v.from) + ' to ' + plain(v.to) + ', because ' + cause(v.why))
  if (moved.length) { const { v } = moved[0]; return say('wrong', 'Tier 1 runs on ' + plain(v.to) + ' instead of ' + plain(v.from) + ' since ' + span(NOW - v.t) + '. The app moved it: ' + cause(v.why) + '.', more, v.t) }
  if (away.length) return say('wrong', many(away.length, 'mind') + ' of tier 2 or 3 ' + (away.length === 1 ? 'was' : 'were') + ' moved by the app.', away.map(({ m, v }) => (names.get(m.id) || m.name || m.task || m.role) + ': ' + plain(v.to) + ' instead of ' + plain(v.from)), last(away.map((x) => x.v.t)))
  const now = [...chats].sort((a, b) => b.at - a.at).find((c) => c.model)
  if (!now) return say('quiet', 'No answer in this time.')
  say('works', plain(now.model) + (old.length ? '. It was moved ' + many(old.length, 'time') + ' and is back.' : ', never moved in the last ' + look.proofHours + ' hours.'), more, now.at)
})
guard('slots', 'No more minds than places', (say) => {
  const a = value('slots.manager'), b = value('slots.worker'), over = [a !== null && second.length > a && second.length + ' tier 2 minds at work in ' + many(a, 'place'), b !== null && third.length > b && third.length + ' tier 3 minds at work in ' + many(b, 'place')].filter(Boolean)
  // Primed minds hold a place too. Only the harness knows who is primed, so that part rests on its word.
  const busy = new Set(atWork.map((p) => p.name.toLowerCase()).filter(Boolean)), idle = (panel?.minds || []).filter((m) => m.state === 'primed' && !busy.has(String(m.name).toLowerCase())), rest = (two) => idle.filter((m) => (m.role === 'manager') === two).length, x = rest(true), y = rest(false)
  if (!over.length) over.push(...[a !== null && second.length + x > a && second.length + ' tier 2 minds at work and ' + x + ' primed in ' + many(a, 'place'), b !== null && third.length + y > b && third.length + ' tier 3 minds at work and ' + y + ' primed in ' + many(b, 'place')].filter(Boolean))
  if (over.length) return say('wrong', over.join(', ') + '.')
  // The same for the hours before: how many worked at once, held against the places there were at that moment.
  const history = rows(path.join(LEDGER, 'values.jsonl')), then = (n, t) => history.filter((v) => v.name === n && time(v.at) <= t).at(-1)?.value ?? defs[n]?.baseline ?? null, spans = [], open = new Map()
  for (const e of starts) { if (e.what === 'start') open.set(e.id, { from: time(e.t), two: e.role === 'manager', id: e.id }); else if (open.has(e.id)) { spans.push({ ...open.get(e.id), to: time(e.t) }); open.delete(e.id) } }
  for (const m of minds) if (!known.has(m.id) && m.first) spans.push({ from: m.first, to: m.at, two: m.role === 'manager', id: m.id })
  const worst = [true, false].map((two) => { let best = null; for (const s of spans.filter((z) => z.two === two && z.from > SINCE)) { const n = spans.filter((z) => z.two === two && z.from <= s.from && z.to > s.from).length, places = then(two ? 'slots.manager' : 'slots.worker', s.from); if (places !== null && n > places && n - places > (best ? best.n - best.places : 0)) best = { n, places, t: s.from, two } } return best }).filter(Boolean)
  if (worst.length) return say('wrong', 'Now it holds, but ' + worst.map((w) => ago(w.t) + ' ' + w.n + (w.two ? ' tier 2' : ' tier 3') + ' minds worked in ' + many(w.places, 'place')).join(', and ') + '.')
  if (a === null || b === null) return say('off', 'No limit is set for ' + [a === null && 'tier 2', b === null && 'tier 3'].filter(Boolean).join(' and ') + '.')
  say(atWork.length ? 'works' : 'quiet', 'Tier 2: ' + second.length + ' of ' + a + (x ? ', and ' + x + ' primed' : '') + '. Tier 3: ' + third.length + ' of ' + b + (y ? ', and ' + y + ' primed' : '') + '.')
})
guard('effort', 'Nobody uses more effort than tier 1', (say) => {
  // Tier 1's level can change while others work, so each step is held against the level tier 1 had just before it.
  let seen = 0, at = 0; const over = new Map()
  for (const m of minds) { const own = chats.find((c) => c.id === m.chat)?.efforts || []; let j = 0, cap = own[0]?.level
    for (const e of m.efforts) { while (j < own.length && own[j].t <= e.t) cap = own[j++].level; if (e.t < SINCE || !cap) continue; seen += 1; at = Math.max(at, e.t); if (LEVELS.indexOf(e.level) > LEVELS.indexOf(cap)) over.set(m.id, { m, level: e.level, cap, t: e.t }) } }
  if (over.size) return say('wrong', many(over.size, 'mind') + ' worked at a higher effort than tier 1.', [...over.values()].map((o) => (names.get(o.m.id) || o.m.name || o.m.role || o.m.id) + ': ' + o.level + ' while tier 1 was at ' + o.cap + ', ' + ago(o.t)), at)
  if (!seen) return say('quiet', 'No step with a known effort in this time.')
  say('works', 'All ' + many(seen, 'step') + ' of tier 2 and 3 stayed at or under the effort of tier 1.', [], at)
})
guard('stop', 'Full stop holds', (say) => {
  const at = time(offNote?.at)
  if (!at) return say('quiet', 'Not pressed.')
  const born = people.filter((p) => (known.get(p.id)?.t || everyone.get(p.id).first || 0) > at + 5000), on = minds.filter((m) => [...m.steps.values()].some((s) => s.t > at + silent))
  if (born.length || on.length) return say('wrong', 'Pressed ' + ago(at) + ', but ' + (born.length ? many(born.length, 'mind') + ' started after it.' : many(on.length, 'mind') + ' went on long after it.'), [...born, ...on].map((p) => p.name || p.role || p.id), at)
  say('works', 'Pressed ' + ago(at) + '. Nobody has started since' + (atWork.length ? ', ' + atWork.length + ' still finishing a step.' : '.'), [], at)
})
const log = (text(path.join(STATE, 'errors.log')) || '').split('\n').map((l) => /^(\S+) ([^:]+): (.*)$/.exec(l)).filter(Boolean).map((m) => ({ t: time(m[1]), where: m[2], what: one(m[3], 260) }))
guard('errors', 'No errors inside the harness', (say) => {
  const crashes = [...chats, ...minds].flatMap((c) => c.crashed.map((x) => ({ t: x.t, where: 'seen by the app, ' + x.event, what: x.why }))), recent = [...log, ...crashes].filter((e) => e.t > SINCE).sort((a, b) => a.t - b.t), by = new Map(); for (const e of recent) { const k = e.where + ': ' + e.what; by.set(k, (by.get(k) || 0) + 1) }
  const broken = [...damaged].filter((f) => f.startsWith(HOME)).map((f) => path.relative(ROOT, f).replace(/\\/g, '/'))
  if (broken.length) return say('wrong', many(broken.length, 'file') + ' of its own ' + (broken.length === 1 ? 'is' : 'are') + ' damaged, so what it says can’t be trusted.', [...broken, ...by.keys()])
  if (recent.length) return say('wrong', many(recent.length, 'error') + ' in the last ' + look.proofHours + ' hours, the last one ' + ago(recent.at(-1).t) + '.', [...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => (n > 1 ? n + ' times ' : '') + k), recent.at(-1).t)
  say('works', log.length ? 'None in the last ' + look.proofHours + ' hours. ' + many(log.length, 'older one') + ' on record.' : 'None on record.')
})
guard('values', 'Every value it steers by is decided', (say) => {
  const open = Object.keys(defs).filter((n) => value(n) === null)
  if (!Object.keys(defs).length) return say('off', 'The list of values could not be read.')
  say(open.length ? 'off' : 'works', open.length ? open.length + ' of ' + Object.keys(defs).length + ' are undecided, and the parts that need them stay switched off.' : 'All ' + Object.keys(defs).length + '.', open.length ? [open.join(', ')] : [])
})
guard('growth', 'It improves itself', (say) => {
  const c = rows(path.join(LEDGER, 'changes.jsonl')), at = last(c.map((x) => time(x.at))), kept = c.filter((x) => x.t === 'accept').length, tried = c.filter((x) => x.t === 'start').length
  if (!tried) return say('quiet', 'It has not tried to change anything about itself yet.')
  say(NOW - at < 7 * 864e5 ? 'works' : 'quiet', many(tried, 'change') + ' tried, ' + kept + ' kept. Last one ' + ago(at) + '.', [], at)
})

// What it refused, in plain words. The reason comes from the app's record of the refused step.
const KIND = { force: 'Ending a mind that was at work', rest: 'Going on after being asked to rest', 'review-first': 'Working before your message was reviewed', 'usage-stop': 'Working on after the limit', 'share-kept': 'Starting others before the harness got its share', budget: 'Going past its power budget', slots: 'More minds than places', known: 'Calling somebody new while a known mind fits', address: 'Writing to a mind that isn’t there', fork: 'Splitting off the whole chat', 'brief-returned': 'A task without what it needs', 'report-returned': 'A report that did not match the files', 'answer-returned': 'An answer that did not match the files', 'judge-returned': 'A judge’s answer without scores', 'judge-due': 'Ending the turn while the judge was due', missed: 'Ending the turn with an unread message of yours', 'stale-read': 'Editing a file that had changed since', 'path-hint': 'A path that does not exist', 'outline-shown': 'Reading a large file whole', harvest: 'Leaving an old chat before its knowledge was saved', denied: 'Something else', asked: 'Something that needs your yes' }
const kinds = new Map(); for (const e of events) if (KIND[e.k] && time(e.t) > SINCE) { const k = kinds.get(e.k) || { what: KIND[e.k], n: 0, at: 0 }; k.n += 1; k.at = Math.max(k.at, time(e.t)); kinds.set(e.k, k) }
const refused = [...chats.map((c) => [c, 'Tier 1']), ...minds.map((m) => [m, names.get(m.id) || m.name || (m.role === 'manager' ? 'A tier 2 mind' : 'A tier 3 mind')])].flatMap(([c, who]) => c.refused.map((r) => { const e = events.filter((x) => KIND[x.k] && Math.abs(time(x.t) - r.t) < 3000).sort((a, b) => Math.abs(time(a.t) - r.t) - Math.abs(time(b.t) - r.t))[0]; return { at: r.t, who, what: e ? KIND[e.k] : r.tool, why: r.why } })).filter((r) => r.at > SINCE).sort((a, b) => b.at - a.at)

// Which chat is tier 1, where the harness doesn't say so itself: the one whose minds are at work, else the one you wrote in last.
const spoke = (c) => last(c.said.map((s) => s.t)), ranked = [...new Set([...chats.map((c) => c.id), ...atWork.map((p) => p.chat), ...noted.map((n) => n.session)].filter(Boolean))].map((id) => { const c = chats.find((x) => x.id === id); return { id, effort: c?.effort || null, title: one(c?.title || c?.said[0]?.text || '', 60), at: chatAt(id) || last(noted.filter((n) => n.session === id).map((n) => time(n.at))), working: atWork.filter((p) => p.chat === id).length, spoke: c ? spoke(c) : 0 } }).filter((c) => NOW - c.at < silent || c.working).sort((a, b) => b.working - a.working || b.spoke - a.spoke || b.at - a.at)
const tally = Object.fromEntries(['works', 'quiet', 'look', 'off', 'wrong'].map((s) => [s, checks.filter((c) => c.state === s).length])), bad = (id, ...s) => s.includes(checks.find((c) => c.id === id)?.state)
process.stdout.write(JSON.stringify({ at: NOW, took: Date.now() - NOW, hours: look.proofHours, verdict: bad('events', 'off') ? 'off' : bad('events', 'wrong') || [...damaged].some((f) => f.startsWith(STATE)) ? 'deaf' : tally.wrong ? 'wrong' : tally.off || tally.look ? 'partly' : 'fine', tally, checks, kinds: [...kinds.values()].sort((a, b) => b.at - a.at), refused: refused.slice(0, 40), score, unproven: unproven.length, moved: moved.length ? { chat: moved[0].c.id, from: plain(moved[0].v.from), to: plain(moved[0].v.to), why: cause(moved[0].v.why), at: moved[0].v.t } : null,
  tiers: { manager: second.length, worker: third.length }, minds: people.filter((p) => p.atWork || (p.gone && p.known)).slice(0, 120).map(({ chat, ...p }) => p), chats: ranked.slice(0, 12), lead: ranked.length > 1 ? ranked[0].id : null }))
