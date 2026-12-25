// The harness of this chat, seen from the app: /harness opens a panel, and a word beside the message box says how it stands.
// The panel's facts come from a small program of its own (see.mjs) that runs only while the panel is open, so the chat never
// waits for any of this, and nothing here is ever added to what the conversation reads.
import { facts, go, keyOf, settle, space, stage, stretchOf, target } from './stage.js'
import { draw } from './view.js'
import { limit, many, standing } from './words.js'

const ID = 'harness', EVERY = 5000, SOON = 1000
const fresh = () => ({ scene: null, facts: null, old: new Map(), talks: new Map(), files: new Map(), oldTurn: 0, space: space(), steps: new Map(), status: null, failed: null, pick: null, open: new Set(), long: new Set(), content: null, loading: new Set(), more: new Map(), notice: null, armed: false, busy: false, checking: false, was: {}, drawn: {} })
const S = { started: false, chat: null, cwd: null, record: null, up: false, run: 0, tail: '', beat: 0, tries: 0, timer: null, page: { home: null, url: null, failed: null, busy: false }, client: { ok: false, failed: false, columns: 0, rows: 0 }, seat: null, app: { five: null, week: null }, small: null, label: true, ...fresh() }
const words = (e) => String(e?.message || e || 'no reason given').replace(/\s+/g, ' ').slice(0, 300)
const parse = (t) => { try { return JSON.parse(t) } catch { return null } }
const slashes = (p) => String(p).replace(/\\/g, '/')
const clearNotice = () => { S.notice = null; S.armed = false }

function redraw($) { try { $.ui.invalidate('ui.render') } catch { /* nobody is looking */ } }

// Which chat this is. It is asked again and again, because /clear, a fork or another folder changes the answer.
async function where($) {
  let id = null, cwd = null, record = null
  try { id = await $.session.id() } catch { /* asked again in a moment */ }
  try { cwd = await $.session.cwd() } catch { /* the same */ }
  let state = null; try { const i = await $.session.info(); record = i.transcriptPath || null; state = i.state?.status || null } catch { /* an older app */ }
  if (!cwd || (id === S.chat && record === S.record && (cwd === S.cwd || record))) { heardState(state); return false }
  Object.assign(S, fresh(), { chat: id, cwd, record, small: null }); S.space.client = S.client.ok ? S.client : null; heardState(state); S.page.url = null; S.page.failed = null
  return true
}
function heardState(state) { if (!['busy', 'waiting', 'idle'].includes(state) || state === S.status) return false; S.status = state; said(); return true }
// Both limits, as the app itself last heard them in this chat.
async function limits($) {
  try { const all = (await $.session.usage()).rateLimits || [], of = (k) => { const x = all.find((r) => r.kind === k); return x && typeof x.percentUsed === 'number' ? { percent: x.percentUsed, resets: Date.parse(x.resetsAt) || null } : null }; S.app = { five: of('five_hour') || S.app.five, week: of('seven_day') || S.app.week } } catch { /* it stays as it was */ }
}
function take(line) {
  const o = parse(line); if (!o) return false
  S.beat = Date.now(); S.failed = null
  if (o.scene) { S.scene = o.scene; S.checking = false; S.tries = 0; said() } else if (o.old) { for (const m of o.old) S.old.set(m.id, m); S.oldTurn++ } else if (o.talks) { for (const k of o.talks) S.talks.set(k.from + k.id, k); S.oldTurn++ } else if (o.files) { for (const f of o.files) S.files.set(f.f, f); S.oldTurn++ } else if (o.steps) { const had = S.steps.get(o.steps) || []; S.steps.set(o.steps, had.slice(0, o.from).concat(o.rows)) } else if (o.trouble) S.failed = 'The panel’s reader hit a problem: ' + o.trouble
  return !!(o.scene || o.old || o.talks || o.files || o.steps || o.trouble)
}
// The app knows better than any record whether tier 1 is at it right now, so its word counts where it has given one.
function said() { const l = S.scene?.lead; if (l && S.status) S.scene = { ...S.scene, lead: { ...l, state: S.status === 'busy' ? 'work' : S.status === 'waiting' ? 'wait' : 'rest', now: S.status === 'busy' ? l.now : null } } }
// The reader lives as long as this loop does. Closing the panel, another chat or a reload ends it.
async function watch($) {
  const mine = ++S.run; let left = '', err = '', code = null; S.beat = Date.now()
  try {
    const child = $.process.spawn({ argv: ['node', slashes($.plugin.root) + '/see.mjs', '--cwd', S.cwd, ...(S.record ? ['--record', S.record] : [])], cwd: S.cwd })
    for await (const piece of child) {
      if (mine !== S.run || !S.up) return
      if (piece.stream === 'stderr') { err = (err + piece.text).slice(-600); continue }
      const all = (left + piece.text).split('\n'); left = all.pop()
      let moved = false; for (const l of all) if (l && take(l)) moved = true
      if (moved) redraw($)
    }
  } catch (e) { err = words(e) }
  if (mine !== S.run || !S.up) return
  code = err.trim() || 'it ended by itself'
  // Once or twice it is simply started again. After that the panel says what is wrong.
  S.tries += 1; if (S.tries < 3) return watch($)
  S.failed = 'The panel can’t read this chat: ' + code.split('\n')[0] + '. It needs Node.js on this computer.'; redraw($)
}
// The space lies where the harness was put together, not in here, so that a newer look of it is opened without any change here.
async function findSpace($) {
  const tries = []
  try { const own = parse(await $.fs.read(slashes($.plugin.root) + '/space.json')); if (own?.home) tries.push(slashes(own.home)) } catch { /* not told */ }
  if (S.scene?.harness?.agnostic) tries.push(slashes(S.scene.harness.agnostic) + '/panel')
  S.page.home = null
  for (const home of tries) { try { if (await $.fs.exists(home + '/live/server.mjs')) { S.page.home = home; return } } catch { /* not there */ } }
}
async function openSpace($) {
  if (S.page.busy) return
  await findSpace($); if (!S.page.home) { S.page.failed = null; redraw($); return }
  Object.assign(S.page, { busy: true, failed: null }); clearNotice(); redraw($)
  const five = S.app.five && limit([S.app.five], Date.now() + (S.scene?.harness?.off || 0)), use = five?.percent !== undefined && five ? { percent: five.percent, resets: five.resets, ...(S.app.week ? { week: S.app.week.percent } : {}) } : null
  const argv = ['node', S.page.home + '/live/server.mjs', ...(S.chat || S.record ? ['--chat', S.record ? slashes(S.record).split('/').pop().replace(/\.jsonl$/, '') : S.chat] : []), '--folder', S.cwd]
  try {
    // One server serves every chat of this computer. The first call finds or starts it and says where; the second only shows the page.
    const r = await $.process.run([...argv, ...(use ? ['--usage', JSON.stringify(use)] : [])], { cwd: S.cwd, timeoutMs: 20000 }), o = parse(r.stdout)
    if (!o?.ok || !o.url) throw new Error(o?.why || r.stderr || 'it gave no address')
    S.page.url = o.url; await $.process.run([...argv, '--open'], { cwd: S.cwd, timeoutMs: 20000 })
  } catch (e) { S.page.failed = S.page.url ? 'The browser could not be opened: ' + words(e) : 'The space could not be started: ' + words(e) }
  S.page.busy = false; redraw($)
}
// The harness's own command, as its own words arrive. Every word is an argument of its own and nothing goes through a shell.
async function tell($, args, said) {
  const root = S.scene?.root; if (!root || S.busy) return
  S.busy = true; clearNotice(); redraw($)
  try { const r = await $.process.run(['node', slashes(root) + '/.harness/h.mjs', 'switch', ...args.map(String)], { cwd: root, timeoutMs: 60000 }), out = String(r.stdout || '').trim() || String(r.stderr || '').trim(); S.notice = { ok: r.exitCode === 0, text: (r.exitCode === 0 && said) || out.slice(0, 400) || (r.exitCode === 0 ? 'Done.' : 'It did not say why.') } } catch (e) { S.notice = { ok: false, text: 'The harness did not answer: ' + words(e) } }
  S.busy = false; redraw($)
}
async function checkNow($) {
  const root = S.scene?.root; if (!root || S.checking) return
  S.checking = true; redraw($)
  try { const r = await $.process.run(['node', slashes($.plugin.root) + '/see.mjs', '--check', root], { cwd: root, timeoutMs: 100000 }), p = parse(r.stdout); if (p && S.scene) S.scene = { ...S.scene, proof: p } } catch (e) { S.notice = { ok: false, text: 'The check could not run: ' + words(e) } }
  S.checking = false; redraw($)
}
// The single steps of a mind that isn't at work are read when somebody wants to see them.
async function stepsOf($, who) {
  const m = facts(S).by.get(who); if (!m?.file || S.steps.has(who) || S.loading.has(who)) return
  S.loading.add(who); redraw($)
  try { const o = await $.process.run(['node', slashes($.plugin.root) + '/see.mjs', '--mind', m.file], { cwd: S.cwd, timeoutMs: 30000 }), r = parse(o.stdout); if (r?.rows && !S.steps.has(who)) S.steps.set(who, r.rows); if (r) S.more.set(who, { written: r.written, effort: r.effort, says: r.says }) } catch { /* it says so in its place */ }
  S.loading.delete(who); redraw($)
}
async function openStep($, who, key) {
  const name = who + '|' + key, F = facts(S), file = who === 'lead' ? S.scene?.lead?.file : F.by.get(who)?.file; if (!file) return
  if (who !== 'lead' && !S.steps.has(who)) { S.content = { key: name }; redraw($); await stepsOf($, who); if (S.content?.key !== name) return }
  const r = (who === 'lead' ? facts(S).lead : S.steps.get(who) || []).find((x) => keyOf(x) === key); return openAt($, name, file, r?.[5], r?.[6], r?.[7])
}
// Whatever is written at one place of a record, word for word.
async function openAt($, name, file, asked, got, id) {
  S.long.delete('text'); S.content = { key: name }; redraw($); let c = null
  if (!asked) c = { failed: 'The record holds no words for it.' }
  else try { const o = await $.process.run(['node', slashes($.plugin.root) + '/see.mjs', '--step', file, '--asked', asked.join(','), ...(got ? ['--got', got.join(',')] : []), ...(id ? ['--id', id] : [])], { cwd: S.cwd, timeoutMs: 20000 }); c = parse(o.stdout) || { failed: 'The record could not be read: ' + words(o.stderr) } } catch (e) { c = { failed: 'The record could not be read: ' + words(e) } }
  if (S.content?.key === name) { S.content = { key: name, ...c }; redraw($) }
}
function openTalk($, t) { const file = t.from === 'lead' ? S.scene?.lead?.file : facts(S).by.get(t.from)?.file; return file ? openAt($, 'talk|' + t.id, file, t.asked, t.got, t.id.startsWith('l') ? null : t.id) : undefined }
// One pick decides everything: the space goes there, the rest fades, and the details tell about it.
function choose($, who, from = null, open = false) {
  const F = facts(S), was = S.pick, P = S.space; clearNotice(); S.long.delete('steps'); S.long.delete('text'); S.content = null
  if (who === null) S.pick = null
  else {
    S.pick = { who, from }
    // What is picked may lie in another stretch than the one in view.
    const l = who.startsWith('k:') ? F.links.get(who.slice(2)) : who.startsWith('f:') ? F.ties.get(who) : null, told = l?.list?.find((x) => x.id === from), t = who === 'lead' ? (from === null ? null : F.lead[F.where?.get(from)]?.[0]) : l ? told?.t || (l.b !== 'lead' && F.by.get(l.b)?.first) || F.by.get(l.a)?.first : F.by.get(who)?.first, all = S.scene?.stretches || [], i = t ? all.findIndex((x) => x.from <= t && x.to > t) : -1
    if (i >= 0 && i !== stretchOf(S) && !(stretchOf(S) === all.length - 1 && who !== 'lead' && ['work', 'rest'].includes(F.by.get(who)?.state))) { P.at = i === all.length - 1 ? null : all[i].from; P.cam = null }
    if (l) { for (const x of [l.a, l.b]) if (x !== 'lead') void stepsOf($, x); if (told) void openTalk($, told) } else if (who !== 'lead' && !who.startsWith('b:')) void stepsOf($, who)
  }
  P.moved = !!S.pick || P.moved; if (!S.pick) P.moved = false
  // A step picked inside of what is in view already is no reason to fly anywhere.
  if (P.cam && !(open && was?.who === who)) { const c = target(S, Date.now()); if (c) go(S, c) }
  if (open) void openStep($, who, from); redraw($)
}
function stretch($, i) { const all = S.scene?.stretches || [], P = S.space; if (!all[i]) return; P.at = i === all.length - 1 ? null : all[i].from; S.pick = null; S.content = null; P.moved = false; P.cam = null; P.goal = null; redraw($) }
function look($, change) { const P = S.space, c = P.goal || P.cam; if (!c) return; P.moved = true; go(S, change(c)); redraw($) }
function all($) { S.space.moved = false; const p = S.pick; S.pick = null; const c = target(S, Date.now()); S.pick = p; if (c) go(S, c); redraw($) }
// What the moving half of the space tells: that it is there, what was pressed in it, and from where it is looked at now.
function heard($, d) {
  const P = S.space, C = S.client; if (!d || typeof d !== 'object') return
  if (d.hello && d.columns > 0 && d.rows > 0) { C.ok = true; C.columns = d.columns; C.rows = d.rows; P.client = C; const cell = (P.size[1] / d.rows) / (P.size[0] / d.columns); if (cell > 1.2 && cell < 4.5) P.cell = Math.round(cell * 100) / 100; redraw($) }
  if (d.cam && ['yaw', 'pitch', 'zoom', 'x', 'y', 'z'].every((k) => Number.isFinite(d.cam[k]))) { if (!P.goal) P.moved = true; settle(S, { ...d.cam, zoom: Math.max(0.2, Math.min(12, d.cam.zoom)) }); redraw($) }
  if (Number.isFinite(d.zoom)) look($, (c) => ({ ...c, zoom: Math.max(0.4, Math.min(9, c.zoom * d.zoom)) })); if (d.whole) all($)
  if (Array.isArray(d.press)) press($, String(d.press[0]), String(d.press[1]))
}
function press($, kind, id) {
  if (kind === 'link' || kind === 'file') return choose($, id, null)
  if (kind === 'stretch') return stretch($, Number(id)); if (kind === 'lead') return choose($, 'lead', null); if (kind === 'mind' || kind === 'bundle') return choose($, id, null)
  const i = id.lastIndexOf('|'), who = id.slice(0, i), key = id.slice(i + 1); if (kind === 'you') return choose($, 'lead', key); if (kind === 'step') return choose($, who, key, true); if (kind === 'talk') return choose($, who, key)
}

async function begin($) {
  if (S.started) return
  S.started = true
  try { await $.command.register({ name: 'harness', description: 'Shows what the harness of this chat is doing, live. Again: closes it', immediate: true }) } catch { /* it is registered already */ }
  try { S.timer?.cancel?.() } catch { /* there was none */ }
  S.timer = $.clock.every(EVERY, () => tick($))
  await tick($)
}
// Every few seconds: is this still the same chat, and has time moved on. While the panel is closed, one small file is all it reads.
async function tick($) {
  const other = await where($); if (!S.cwd) return
  if (S.space.goal && Date.now() - S.space.asked > 2500) settle(S, S.space.goal)
  if (S.up) { await limits($); if (other || Date.now() - S.beat > 60000) { S.tries = 0; void watch($) } if (other || !S.page.home) await findSpace($) } else await glance($)
  redraw($)
}
// The nearest folder upwards with a harness, and what it says about itself in one small file.
async function glance($) {
  let dir = slashes(S.cwd), raw = null
  if (!S.small || S.small.cwd !== S.cwd) { S.small = { cwd: S.cwd, root: null }; while (dir) { try { if (await $.fs.exists(dir + '/.harness/h.mjs')) { S.small.root = dir; break } } catch { /* further up */ } const i = dir.lastIndexOf('/'); if (i <= 0) break; dir = dir.slice(0, i) } }
  if (!S.small.root) return
  try { raw = parse(await $.fs.read(S.small.root + '/.harness/state/panel.json')) } catch { /* nothing said yet */ }
  if (raw && typeof raw === 'object') S.small.raw = raw
  try { S.small.silent = await $.fs.exists(S.small.root + '/.harness/state/silent.json') } catch { /* it stays as it was */ }
}
// What the word beside the message box says. The colour is never the only sign.
function brief() {
  if (S.up && S.scene?.harness) { const st = standing(S.scene, Date.now(), S.scene.zone); return { color: st.color, n: st.busy, state: S.scene.harness.silent ? 'off' : S.scene.harness.stopped ? 'stopped' : null } }
  const r = S.small?.raw; if (!S.small?.root) return null
  if (S.small.silent) return { color: 'warning', n: 0, state: 'off' }
  if (!r) return null
  const n = (Array.isArray(r.minds) ? r.minds : []).filter((m) => m?.state === 'working').length
  return { color: r.on === false ? 'warning' : n ? 'success' : 'inactive', n, state: r.on === false ? 'stopped' : null }
}

async function show($, full) {
  await where($); await limits($); await findSpace($)
  const seat = await $.ui.open({ id: ID, title: 'Harness', focus: true, columns: 72, ...(full ? { placement: 'full' } : {}) })
  if (!S.up) { S.up = true; S.tries = 0; void watch($) }
  redraw($); return seat
}
async function hide($) { S.up = false; S.run += 1; try { await $.ui.close({ id: ID }) } catch { /* it was closed already */ } await glance($); redraw($) }

export function register(on) {
  on('session.start', async ($, e, next) => { const r = await next(e); void begin($); return r })
  on('command.run', { command: 'harness' }, async ($) => {
    try {
      await begin($)
      const open = (await $.ui.panes()).find((p) => p.id === ID)
      if (open?.isPlaced && open.isShown) { await hide($); return {} }
      const seat = await show($)
      return seat && seat.isPlaced === false ? { text: 'The panel waits for room: ' + seat.reason } : {}
    } catch (err) { return { text: 'The panel could not open: ' + words(err) } }
  })
  on('session.state', async ($, e, next) => { const r = await next(e); if (heardState(e.status) && S.up) redraw($); return r })
  on('ui.message', async ($, e, next) => { if (e.element === 'space') heard($, e.data); return next(e) })
  // The moving half failed: from now on the picture stands alone, and buttons turn it.
  on('ui.fault', async ($, e, next) => { if (e.element === 'space' || /turn\.js$/.test(String(e.module || ''))) { S.client.failed = true; S.space.client = S.client; if (S.space.goal) settle(S, S.space.goal) } return next(e) })
  on('ui.close', { id: ID }, async ($, e, next) => { const r = await next(e); S.up = false; S.run += 1; return r })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== ID) return next(e)
    // The app can bring the panel back by itself, after a reload for example.
    if (!S.up) { S.up = true; S.tries = 0; void begin($).then(() => S.scene || watch($)) }
    const act = {
      page: () => openSpace($), again: () => { S.tries = 0; S.failed = null; return watch($) }, check: () => checkNow($), full: () => show($, true),
      step: (who, key) => () => (S.content?.key === who + '|' + key ? (() => { S.content = null; redraw($) })() : S.pick?.who === who && S.pick.from !== null && S.pick.from !== key ? openStep($, who, key) : choose($, who, key, true)), pick: (who, from) => () => choose($, who, from), stretch: (i) => () => stretch($, i),
      talk: (link, t) => () => (S.content?.key === 'talk|' + t.id ? (() => { S.content = null; redraw($) })() : choose($, link, t.id)), touch: (who, id) => () => (S.content?.key === who + '|' + id ? (() => { S.content = null; redraw($) })() : openStep($, who, id)),
      zoom: (f) => () => look($, (c) => ({ ...c, zoom: Math.max(0.4, Math.min(9, c.zoom * f)) })), turn: (a) => () => look($, (c) => ({ ...c, yaw: c.yaw + a })), whole: () => (S.pick ? choose($, null) : all($)),
      transcript: (id) => async () => { const r = await $.ui.view({ agentId: id }).catch((e) => ({ deny: words(e) })); if (r?.deny) { S.notice = { ok: false, text: 'The app can’t show it: ' + r.deny }; redraw($) } },
      fold: (id) => () => { if (!S.open.delete(id)) S.open.add(id); redraw($) }, long: (id) => () => { S.long.add(id); redraw($) },
      arm: (yes) => () => { S.armed = yes; S.notice = null; redraw($) }, stop: () => tell($, ['off'], 'Everybody is stopped. What they know is saved.'), go: () => tell($, ['on'], 'Everybody may go on.'),
      rest: (name) => () => tell($, ['rest', name]), wake: (name) => () => tell($, ['wake', name]), places: (kind, n) => () => (n < 0 ? undefined : tell($, ['slots', kind, n])),
    }
    S.space.client = S.client.ok || S.client.failed ? S.client : null; S.client.since ||= Date.now()
    const now = Date.now(), m = { scene: S.scene, facts: facts(S), at: stretchOf(S), steps: S.steps, more: S.more, loading: S.loading, failed: S.failed, now, columns: e.props.bodyColumns, rows: e.props.scroll?.bodyRows || 40, cell: S.space.cell, placement: e.props.placement, pick: S.pick, open: S.open, long: S.long, content: S.content, notice: S.notice, armed: S.armed, busy: S.busy, checking: S.checking, page: S.page, app: S.app, was: S.was, drawn: {}, turnable: !S.client.failed, bare: S.client.failed || (!S.client.ok && now - S.client.since > 6000), stage: (columns, rows) => stage(S, columns, rows, now) }
    const tree = draw($.ui.resolve(e), m, act); S.was = m.drawn; return tree
  })
  // Beside the message box there are often only a few characters of room, so the longest form that fits is taken.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const b = brief(), room = e.props.maxColumns; if (!b) return next(e)
    const { Text } = $.ui.resolve(e), forms = b.state ? ['harness ' + b.state, b.state, '!'] : b.n ? [many(b.n, 'mind') + ' at work', '● ' + b.n, '●'] : ['harness quiet', '○'], t = forms.find((f) => f.length <= room)
    if (S.label === !!t) { S.label = !t; setSoon($) }
    return t ? Text({ color: b.color, children: [t] }) : next(e)
  })
  // Without any room there, the same word stands in the line under the message box, never in both places.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => { const b = S.label && brief(); return b && Array.isArray(e.props.modes) ? next({ ...e, props: { ...e.props, modes: [...e.props.modes, b.state ? 'harness ' + b.state : b.n ? many(b.n, 'mind') + ' at work' : 'harness quiet'] } }) : next(e) })
}
function setSoon($) { void $.clock.sleep(SOON).then(() => redraw($)) }
