// The still half of the space: where everything stands, and the picture of it. One stretch of work is a tower that grows
// upwards: in the middle the steps of tier 1, wound around the axis, and around it whoever was given something, at the height
// of the moment it began, with those it handed on to beyond it. Earlier stretches lie below as plates, newer ones above.
import { BACK, eye, haze, INK, mix, colorOf, shade } from './turn.js'
import { clock, many, span } from './words.js'

const GOLD = Math.PI * (3 - Math.sqrt(5)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), TOP = 108
export const keyOf = (r) => r[7] || 'l' + (r[5]?.[0] ?? r[0])
export const isStep = (r) => r[2] !== 'you' && (r[2] !== 'says' || r[4])
export const spell = (s, zone, now) => { const a = clock(s.from, zone, now), b = clock(s.to, zone, now), day = /^([A-Z][a-z]{2}) /; return (day.exec(a)?.[1] || '') === (day.exec(b)?.[1] || '') ? a.replace(/ [AP]M$/, (m) => (b.endsWith(m) ? '' : m)) + ' to ' + b.replace(day, '') : a + ' to ' + b }

// ---- What is known, put in order. minds: everybody. lead: the steps of tier 1. talks: every hand-off, message and answer,
// { id, t, from, to, kind: 'task' | 'message' | 'answer', text }. files: what more than one opened, { f, list: [who, t, 'r' or
// 'w', step] } in order. Two who told each other something have a link; two who met in a file have a tie, and those are never
// mixed up: 3 both changed the same file at the same time, 2 one after the other, 1 one read what the other had changed, 0 both only read it.
export const TOLD = { task: 'Handed out', message: 'Wrote', answer: 'Answered' }
export function gather({ minds: all, lead, talks = [], files = [] }) {
  // Who was never given a name is a helper of whoever called it, with a number where there are several. Its task is not its name.
  const id_ = new Map(all.map((m) => [m.id, m])), bare = new Map(), boss = (m) => (m.parent && id_.has(m.parent) ? m.parent : 'lead'); for (const m of all) if (!m.name) bare.set(boss(m), [...(bare.get(boss(m)) || []), m])
  const called = new Map(), call = (m, deep = 0) => { if (m.name) return m.name; if (called.has(m.id)) return called.get(m.id); const l = bare.get(boss(m)), i = l.indexOf(m) + 1, up = boss(m) === 'lead' || deep > 4 ? 'tier 1' : call(id_.get(boss(m)), deep + 1).replace(/^Helper/, 'helper').replace(/ of tier 1$/, ''), n = 'Helper ' + (l.length > 1 ? i + ' ' : '') + 'of ' + up; called.set(m.id, n); return n }
  for (const l of bare.values()) l.sort((a, b) => (a.first || 0) - (b.first || 0) || (a.id < b.id ? -1 : 1)); const minds = bare.size ? all.map((m) => (m.name ? m : { ...m, name: call(m), bare: true })) : all
  const by = new Map(minds.map((m) => [m.id, m])), where = new Map(lead.map((r, i) => [keyOf(r), i])), links = new Map(), of = new Map(), up = (m) => (m.parent && by.has(m.parent) ? m.parent : 'lead')
  const between = (a, b) => (b !== 'lead' && by.has(b) && up(by.get(b)) === a ? [a, b] : a !== 'lead' && by.has(a) && up(by.get(a)) === b ? [b, a] : a < b ? [a, b] : [b, a])
  const link = (a, b) => { const [x, y] = between(a, b), id = x + '>' + y; let l = links.get(id); if (!l) { l = { id, a: x, b: y, list: [], own: y !== 'lead' && by.has(y) && up(by.get(y)) === x }; links.set(id, l); for (const e of [x, y]) of.set(e, [...(of.get(e) || []), id]) } return l }
  for (const m of minds) if (m.first) link(up(m), m.id)
  for (const t of talks) if (t.from !== t.to && (t.from === 'lead' || by.has(t.from)) && (t.to === 'lead' || by.has(t.to))) link(t.from, t.to).list.push(t)
  for (const l of links.values()) l.list.sort((a, b) => a.t - b.t || (a.kind === 'answer') - (b.kind === 'answer'))
  const ties = new Map(), met = new Map(), tie = (a, b, rank, t) => { const [x, y] = a < b ? [a, b] : [b, a], id = 'f:' + x + '~' + y; let k = ties.get(id); if (!k) { k = { id, a: x, b: y, rank: 0, t: 0 }; ties.set(id, k); for (const e of [x, y]) met.set(e, [...(met.get(e) || []), k]) } k.rank = Math.max(k.rank, rank); k.t = Math.max(k.t, t) }
  for (const { list } of files) { let writer = null; for (const [who, t, w] of list) { if (who !== 'lead' && !by.has(who)) continue; if (writer && writer.who !== who) tie(writer.who, who, w === 'w' ? (writer.end > t ? 3 : 2) : 1, t); if (w === 'w') writer = { who, end: who === 'lead' ? t : by.get(who).last || t } } }
  return { minds, lead, talks, files, by, where, links, of, ties, met }
}
// Every file two have in common, the ones both changed first, with what each did to it in order.
export function common(F, a, b) {
  return F.files.map(({ f, list }) => {
    const own = list.filter((e) => e[0] === a || e[0] === b); if (!own.some((e) => e[0] === a) || !own.some((e) => e[0] === b)) return null
    let writer = null, rank = 0, blind = null; const seen = new Map(); for (const [who, t, w] of own) { const other = who === a ? b : a, theirs = own.findLast((e) => e[0] === other && e[2] === 'w' && e[1] < t); if (writer && writer !== who) rank = Math.max(rank, w === 'w' ? 2 : 1); if (w === 'w') { if (theirs && (seen.get(who) || 0) < theirs[1]) blind = { who, t }; writer = who } seen.set(who, t) }
    return { f, rank, blind, list: own }
  }).filter(Boolean).sort((x, y) => y.rank - x.rank || y.list.at(-1)[1] - x.list.at(-1)[1])
}
// The part of tier 1's steps that belongs to a message: from it on, until the next one.
export const until = (lead, i) => { const n = lead.findIndex((r, j) => j > i && r[2] === 'you'); return n < 0 ? lead.length : n }
// Who and what belongs to what is picked. { who: 'lead' | a mind | 'b:' a group | 'k:' a link, from: one step or message in it }
export function lights(F, w, p) {
  if (!p || (p.who === 'lead' && p.from === null)) return { lit: null }
  if (p.who === 'lead') { const i = F.where.get(p.from) ?? -1; if (i < 0) return { lit: null }; const you = F.lead[i][2] === 'you', end = you ? until(F.lead, i) : i + 1, part = F.lead.slice(i, end), a = part[0][0], b = F.lead[end]?.[0] ?? Infinity, lit = new Set(part.map((r) => 'lead|' + keyOf(r))); if (you) for (const m of F.minds) if (m.first >= a && m.first < b) { lit.add(m.id); for (const k of F.of.get(m.id) || []) if (F.links.get(k).own && F.links.get(k).b === m.id) lit.add('k:' + k) } return { lit, rows: new Set(part.map(keyOf)) } }
  const lit = new Set([p.who]); lit.first = p.who
  if (p.who.startsWith('k:')) { const l = F.links.get(p.who.slice(2)); if (l) { lit.add(l.a); lit.add(l.b); for (const t of l.list) lit.add(p.who + '|' + t.id) } return { lit } }
  if (p.who.startsWith('f:')) { const k = F.ties.get(p.who); if (k) { lit.add(k.a); lit.add(k.b) } return { lit } }
  if (p.who.startsWith('b:')) { const n = w.pts.find((q) => q.id === p.who); n?.ids.forEach((i) => { lit.add(i); lit.add('k:lead>' + i) }); return { lit } }
  for (const k of F.of.get(p.who) || []) { const l = F.links.get(k); lit.add('k:' + k); lit.add(l.a === p.who ? l.b : l.a); for (const t of l.list) lit.add('k:' + k + '|' + t.id) } for (const k of (F.met.get(p.who) || []).filter((k) => k.rank)) { lit.add(k.id); if (k.rank > 1) lit.add(k.a === p.who ? k.b : k.a) } return { lit }
}

// ---- Where everything stands. It depends on what happened only, never on what is picked, so nothing jumps under the hand.
export function build({ facts: F, stretches, at, now, zone, wide, state, counting }) {
  const { minds, lead } = F
  const S = stretches[at] || { from: now - 36e5, to: now, steps: 0 }, newest = at >= stretches.length - 1, side = clamp(wide, 0.95, 1.9), until = newest ? Math.max(now, S.to) : S.to
  const here = minds.filter((m) => (m.first ? (m.first >= S.from && m.first < until) || (newest && (m.state === 'work' || m.state === 'rest')) : newest && m.state !== 'bank')).sort((a, b) => (a.first >= S.from ? a.first : until) - (b.first >= S.from ? b.first : until) || (a.id < b.id ? -1 : 1)), ids = new Map(here.map((m) => [m.id, m]))
  const rows = lead.filter((r) => r[0] >= S.from && r[0] < until), did = rows.filter((r) => isStep(r) || r[2] === 'you'), since = (m) => (m.first >= S.from ? Math.min(m.first, until) : until), born = here.map(since), marks = [...did.map((r) => r[0]), ...born].sort((a, b) => a - b), first = marks[0] ?? S.from, end = marks.at(-1) ?? until
  // The height of a moment: mostly by how much had happened until then, a little by the clock, so that pauses don't tear it apart.
  const rank = (t) => { let a = 0, b = marks.length; while (a < b) { const m = (a + b) >> 1; if (marks[m] < t) a = m + 1; else b = m } return a }
  const high = (t) => -96 + 192 * (0.75 * (marks.length > 1 ? rank(t) / (marks.length - 1) : 1) + 0.25 * (end > first ? clamp((t - first) / (end - first), 0, 1) : 1))
  const kids = new Map(); for (const m of here) if (m.parent && ids.has(m.parent) && m.parent !== m.id) kids.set(m.parent, [...(kids.get(m.parent) || []), m])
  const under = (m, seen = new Set()) => (kids.get(m.id) || []).filter((k) => !seen.has(k.id) && seen.add(k.id)).flatMap((k) => [k, ...under(k, seen)])
  const roots = here.filter((m) => !m.parent || !ids.has(m.parent)).map((m) => ({ head: m, more: under(m) })), room = Math.round(clamp(15 * side, 14, 26))
  // Too many to stand alone: those at work, waiting, in trouble or with others around them do, the rest gather with their neighbours.
  let groups = roots
  if (roots.length > room) {
    const worth = (g, i) => (g.head.state === 'work' || g.more.some((m) => m.state === 'work') ? 1e6 : 0) + (g.head.state === 'rest' ? 3e5 : 0) + (g.head.state === 'gone' ? 60 : 0) + g.more.length * 40 + (g.head.tier === 2 ? 50 : 0) + (i / roots.length) * 90, alone = new Set(roots.map((g, i) => [worth(g, i), g]).sort((a, b) => b[0] - a[0]).slice(0, Math.round(room * 0.6)).map((x) => x[1])), others = roots.filter((g) => !alone.has(g)), each = Math.ceil(others.length / Math.max(3, room - alone.size)); groups = [...alone]
    for (let i = 0; i < others.length; i += each) { const part = others.slice(i, i + each); groups.push(part.length === 1 ? part[0] : { bundle: part.flatMap((g) => [g.head, ...g.more]) }) }
  }
  const began = (g) => since(g.bundle ? g.bundle[Math.floor(g.bundle.length / 2)] : g.head); groups.sort((a, b) => began(a) - began(b))
  const pts = [], lines = [], turns = clamp(did.length / 20, 4.5, 13), wind = (h) => ((h + 96) / 192) * turns * 2 * Math.PI, spine = (t) => { const h = high(t), a = wind(h); return [Math.cos(a) * 9, h, Math.sin(a) * 9] }
  const color = (m) => (m.state === 'work' ? (m.trouble ? 'warn' : 'work') : m.state === 'gone' ? 'bad' : m.state === 'rest' ? 'work' : m.tier === 2 ? 'node' : 'small'), size = (m) => clamp((m.tier === 2 ? 2.7 : 1.5) + 0.62 * Math.log2(1 + (m.steps || 0) / 8), 1.5, m.tier === 2 ? 6.2 : 4.4)
  const told = (m) => [(m.state === 'work' ? 'At work: ' + (m.now || m.task || '') : m.state === 'gone' ? 'Stopped without an answer' : m.state === 'rest' ? 'Primed, waits for work' : m.task || 'Finished'), ['Tier ' + m.tier, m.steps !== null && many(m.steps, 'step') + (m.failed ? ', ' + m.failed + ' failed' : ''), m.first && clock(m.first, zone, now) + (m.last ? ', ' + span(m.last - m.first) : '')].filter(Boolean).join(', ')].join('\n')
  const place = (m, p, o) => { const n = { kind: 'mind', id: m.id, p, r: size(m), c: color(m), hollow: m.state === 'rest', name: m.name, brief: m.bare && m.task ? m.task : null, sub: told(m), m, tier2: m.tier === 2, ...o }; pts.push(n); return n }
  // Heights keep their order but get room between them.
  const gap = Math.min(15, 190 / Math.max(1, groups.length)) * 0.86, ys = groups.map((g) => high(began(g))); for (let k = 0; k < 40; k++) for (let i = 1; i < ys.length; i++) { const d = gap - (ys[i] - ys[i - 1]); if (d > 0) { ys[i] += d / 2; ys[i - 1] -= d / 2 } } if (ys.length) { const over = Math.max(0, ys.at(-1) - 98), low = Math.max(0, -100 - ys[0]); if (over || low) ys.forEach((y, i) => { ys[i] = -100 + low * 0 + ((y - Math.min(ys[0], -100)) / Math.max(1, Math.max(ys.at(-1), 98) - Math.min(ys[0], -100))) * 198 }) }
  groups.forEach((g, i) => {
    const a = i * GOLD + 0.6, far = (56 + (i % 3) * 15 + (g.bundle ? 6 : 0)) * side ** 0.8, o = [Math.cos(a), Math.sin(a)], u = [-o[1], o[0]], c = [o[0] * far, ys[i], o[1] * far], from = spine(began(g)), spread = (list, base, step, out, owner, small = 1) => list.forEach((m, j) => { const b = j * GOLD + i, q = base + step * Math.sqrt(j), e = out ? 8 + (j % 3) * 3.4 : 0; place(m, [c[0] + o[0] * e + u[0] * Math.cos(b) * q, c[1] + Math.sin(b) * q * 0.86, c[2] + o[1] * e + u[1] * Math.cos(b) * q], { owner: owner(m), a, group: g.id, r: size(m) * (small < 1 ? Math.max(0.34, small * 0.92) : 1), tiny: small < 0.8 }) })
    if (g.bundle) {
      g.id = 'b:' + g.bundle[0].id; const n = Math.min(90, g.bundle.length), each = Math.min(4.3, 17 / Math.sqrt(n)), q = each * Math.sqrt(n) + 2; spread(g.bundle.slice(0, 90), each * 0.4, each, false, () => null, each / 4.3)
      pts.push({ kind: 'bundle', id: g.id, p: c, r: 1.1, c: 'thread', name: many(g.bundle.length, 'mind'), sub: spell({ from: g.bundle[0].first || until, to: Math.max(...g.bundle.map((m) => m.last || m.first || 0)) || until }, zone, now) + '\n' + many(g.bundle.reduce((x, m) => x + (m.steps || 0), 0), 'step'), a, size: q, ids: g.bundle.map((m) => m.id) }); lines.push({ a: from, b: c, bend: 7, c: 'thread', many: g.id, of: [g.id, ...g.bundle.map((m) => m.id)] }); return
    }
    g.id = g.head.id; place(g.head, c, { owner: 'lead', a, size: 13 + 4 * Math.sqrt(g.more.length), more: g.more.length }); lines.push({ a: from, b: c, bend: 7, rb: size(g.head) + 0.8, c: 'thread', live: g.head.state === 'work', link: 'lead>' + g.head.id })
    const close = g.more.filter((m) => m.parent === g.head.id), deep = g.more.filter((m) => m.parent !== g.head.id); spread(close, 9, 4.6, true, (m) => m.parent)
    deep.forEach((m, j) => { const up = pts.findLast((q) => q.id === m.parent) || pts.at(-1), b = j * GOLD; place(m, [up.p[0] + o[0] * 7 + u[0] * Math.cos(b) * 6, up.p[1] + Math.sin(b) * 6, up.p[2] + o[1] * 7 + u[1] * Math.cos(b) * 6], { owner: m.parent, a, group: g.id }) })
    for (const m of g.more) { const n = pts.findLast((q) => q.id === m.id), up = pts.findLast((q) => q.id === m.parent); if (n && up) lines.push({ a: up.p, b: n.p, bend: 1.5, ra: up.r + 0.8, rb: n.r, c: 'thread', live: m.state === 'work', link: m.parent + '>' + m.id }) }
  })
  // Tier 1: its steps wound around the axis, what you wrote among them, and itself on top.
  const thread = []; for (let i = 0, n = Math.round(clamp(turns * 16, 24, 210)); i <= n; i++) { const h = -96 + (192 * i) / n, a = wind(h); thread.push([Math.cos(a) * 9, h, Math.sin(a) * 9]) }
  did.forEach((r, i) => { const you = r[2] === 'you'; if (!you && !r[4] && did.length > 170 && i < did.length - 40) return; const a = wind(high(r[0]) + 0.0001 * i); pts.push({ kind: you ? 'you' : 'step', id: 'lead|' + keyOf(r), key: keyOf(r), t: r[0], p: [Math.cos(a) * 9, high(r[0]), Math.sin(a) * 9], r: you ? 1.7 : r[4] ? 1.05 : 0.72, c: you ? 'you' : r[4] ? 'bad' : r[1] === null ? 'work' : 'small', name: r[3], sub: (you ? 'You, ' : 'Tier 1, ') + clock(r[0], zone, now) + (r[4] ? ', failed' : '') }) })
  const top = { kind: 'lead', id: 'lead', p: [0, TOP, 0], r: 6.4, c: newest && state === 'work' ? 'work' : 'node', name: 'Tier 1', sub: (newest ? (state === 'work' ? 'At work' : state === 'wait' ? 'Waits for you' : 'At rest') : 'Until ' + clock(S.to, zone, now)) + '\n' + many(did.filter(isStep).length, 'step') + ' in this stretch', live: newest && state === 'work' }; pts.push(top); lines.push({ a: thread.at(-1), b: top.p, bend: 0, c: 'thread', live: top.live, of: ['lead'] })
  // Two who talk with each other without one working for the other: a link of its own between them, straight through the space.
  const placed = new Map(pts.filter((p) => p.kind === 'mind' && !p.tiny).map((p) => [p.id, p])), side_ = [...F.links.values()].filter((l) => !l.own && l.list.length && (l.a === 'lead' || placed.has(l.a)) && (l.b === 'lead' || placed.has(l.b))).slice(-60); for (const l of side_) lines.push({ a: (placed.get(l.a) || top).p, b: (placed.get(l.b) || top).p, bend: -9, ra: (placed.get(l.a) || top).r, rb: (placed.get(l.b) || top).r, c: 'faint', link: l.id })
  // Where two changed the same file while both were at work. Only that shows by itself, and only the newest few.
  for (const k of [...F.ties.values()].filter((k) => k.rank === 3 && k.t >= S.from && k.t < until && (k.a === 'lead' || placed.has(k.a)) && (k.b === 'lead' || placed.has(k.b))).sort((a, b) => b.t - a.t).slice(0, 4)) lines.push(knot(F, k, placed.get(k.a) || top, placed.get(k.b) || top, pts))
  for (const l of lines) if (l.link) pts.push(...beads(F, l, zone, now))
  // The other stretches: the nearest three below and one above, the rest behind the last plate.
  const plates = [], plate = (i, y, all) => { const s = stretches[i]; plates.push({ kind: 'stretch', id: String(i), p: [0, y, 0], r: 1.3, c: 'thread', ring: clamp(9 + 5.2 * Math.log10(1 + s.steps) , 12, 34), name: all ? many(i + 1, 'earlier stretch', 'earlier stretches') : spell(s, zone, now), sub: all ? 'Since ' + clock(stretches[0].from, zone, now) : many(minds.filter((m) => m.first >= s.from && m.first < s.to).length, 'mind') + (counting ? ', still counting' : ', ' + many(s.steps, 'step')) + '\nPress to look at it' }) }
  for (let j = 0; j < 3 && at - 1 - j >= 0; j++) plate(at - 1 - j, -118 - j * 13, j === 2 && at - 3 > 0)
  if (!newest) plate(at + 1, TOP + 20, false)
  // The times along the axis.
  const times = []; if (marks.length > 1) for (const h of [-84, -42, 0, 42, 84]) { let a = first, b = end; for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (high(m) < h) a = m; else b = m } times.push({ y: h, name: clock(b, zone, now).replace(/^[A-Z][a-z]{2} /, '') }) }
  return { pts: [...plates, ...pts], lines, thread, plates, times, side, high, spine, S, newest, here, did, groups: groups.length }
}
// Everything two have told each other lies on the thread between them, in order: an arrow for each, pointing to whom it went.
const curve = (l, t) => { const s = 1 - t, k = [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2 - l.bend, (l.a[2] + l.b[2]) / 2]; return [0, 1, 2].map((i) => s * s * l.a[i] + 2 * s * t * k[i] + t * t * l.b[i]) }
function beads(F, l, zone, now) {
  const link = F.links.get(l.link); if (!link) return []
  const list = link.list.length > 12 ? [link.list[0], ...link.list.slice(-11)] : link.list, name = (id) => nameOf(F, id)
  const len = Math.hypot(...l.b.map((v, i) => v - l.a[i])) || 1, lo = ((l.ra ?? 0) + 1.4) / len, hi = 1 - ((l.rb ?? 0) + 1.4) / len; if (hi - lo < 0.08) return []
  return list.map((t, i) => { const at = lo + ((hi - lo) * (i + 0.5)) / list.length, on = t.to === link.b; return { kind: 'talk', id: 'k:' + link.id + '|' + t.id, key: t.id, p: curve(l, at), ahead: curve(l, at + (on ? 0.03 : -0.03)), r: 0.8, c: t.kind === 'answer' ? 'small' : 'node', name: name(t.from) + (t.kind === 'task' ? ' handed out to ' : t.kind === 'answer' ? ' answered ' : ' wrote to ') + name(t.to), sub: (t.text || 'Without words in the record') + '\n' + clock(t.t, zone, now) + (link.list.length > 1 ? ', ' + (link.list.indexOf(t) + 1) + ' of ' + link.list.length : ''), brief: TOLD[t.kind] + ', ' + clock(t.t, zone, now) } })
}
// A tie through a file: a line of its own kind with a sheet of paper on it, never an arrow, because nobody told anybody anything.
const nameOf = (F, id) => (id === 'lead' ? 'Tier 1' : F.by.get(id)?.name || 'a mind')
function knot(F, k, A, B, pts) { const l = { a: A.p, b: B.p, ra: A.r, rb: B.r, bend: -11, c: 'warn', tie: k.id, rank: k.rank }, fs = common(F, k.a, k.b), f = fs[0]?.f.split('/').pop() || 'a file'; l.sub = (k.rank === 3 ? 'Both changed, at the same time, ' : k.rank === 2 ? 'One after the other changed ' : 'One read what the other changed in ') + f + (fs.length > 1 ? ' and ' + many(fs.length - 1, 'more file', 'more files') + ' in common' : ''); l.name = nameOf(F, k.a) + ' and ' + nameOf(F, k.b); pts.push({ kind: 'file', id: k.id, p: curve(l, 0.5), r: 1, c: 'warn', name: l.name, sub: l.sub + '\nPress to see who did what, and when', brief: f, rank: k.rank }); return l }
// The threads inside a group come out only when somebody looks at it, or at one of those in it.
export function strands(world, F, pick, zone, now) {
  if (!pick || pick.who === 'lead') return { lines: [], pts: [] }
  const spots = [], tied = new Set(world.lines.map((x) => x.tie)), pos = (id) => (id === 'lead' ? world.pts.find((p) => p.kind === 'lead') : world.pts.find((p) => p.kind === 'mind' && p.id === id)), ropes = (pick.who.startsWith('f:') ? [F.ties.get(pick.who)] : (F.met.get(pick.who) || []).filter((k) => k.rank).sort((a, b) => b.rank - a.rank || b.t - a.t).slice(0, 6)).filter((k) => k && !tied.has(k.id) && pos(k.a) && pos(k.b)).map((k) => knot(F, k, pos(k.a), pos(k.b), spots))
  const l = pick.who.startsWith('k:') ? F.links.get(pick.who.slice(2)) : null, group = pick.who.startsWith('b:') ? world.pts.find((p) => p.id === pick.who) : null, want = group ? group.ids.map((i) => 'lead>' + i) : l ? [l.id] : F.of.get(pick.who) || [], there = new Set(world.lines.map((x) => x.link)), node = (id) => (id === 'lead' ? null : world.pts.find((p) => p.kind === 'mind' && p.id === id)), lines = []
  for (const id of want) { if (there.has(id)) continue; const k = F.links.get(id), a = k && node(k.a), b = k && node(k.b); if (!k || !b || (k.a !== 'lead' && !a)) continue; const hub = !a && b.group ? world.pts.find((p) => p.id === b.group && p.kind === 'bundle') : null; lines.push({ a: a ? a.p : group && hub ? hub.p : world.spine(b.m.first || now), b: b.p, bend: group ? 0 : 5, ra: a?.r, rb: b.r, c: 'thread', live: b.m.state === 'work', link: id }) }
  return { lines: [...lines, ...ropes], pts: [...(group ? [] : lines.flatMap((x) => beads(F, x, zone, now))), ...spots] }
}
// The steps of one mind, wound around it when it is picked: the newest on top.
export function coil(world, id, rows, zone, now) {
  const n = world.pts.find((p) => p.kind === 'mind' && p.id === id); if (!n) return []
  const list = rows.filter(isStep).slice(-150), tall = clamp(list.length * 0.5, 8, 46), r = n.r + 5.5
  return list.map((s, i) => { const a = i * 0.42 + 1, h = list.length > 1 ? -tall / 2 + (tall * i) / (list.length - 1) : 0; return { kind: 'step', id: id + '|' + keyOf(s), key: keyOf(s), p: [n.p[0] + Math.cos(a) * r, n.p[1] + h, n.p[2] + Math.sin(a) * r], r: s[4] ? 0.72 : 0.52, c: s[4] ? 'bad' : s[1] === null && now - s[0] < 36e5 && n.m.state === 'work' ? 'work' : s[2] === 'write' ? 'node' : 'small', name: s[3], sub: clock(s[0], zone, now) + (s[1] !== null && s[1] - s[0] > 1500 ? ', took ' + span(s[1] - s[0]) : '') + (s[4] ? ', failed' : '') + (s[8] ? '\n' + s[8] : ''), last: i === list.length - 1, coil: true } })
}
// ---- Where to look from
// Seen for the first time, it is turned to where the fewest things stand in front of each other.
function facing(world) { const list = world.pts.filter((p) => (p.kind === 'mind' && !p.tiny) || p.kind === 'bundle').map((p) => [p.p, p.kind === 'bundle' ? p.size : p.r + 2]); let best = 0.5, least = Infinity; for (let k = 0; k < 24; k++) { const a = 0.5 + (k * Math.PI) / 12, c = Math.cos(a), s = Math.sin(a), at = list.map(([p, r]) => [p[0] * c - p[2] * s, p[1], r]); let cost = k * 0.05; at.forEach((p, i) => { cost += Math.max(0, 16 + p[2] - Math.abs(p[0])) * 0.8; for (let j = i + 1; j < at.length; j++) { const q = at[j], d = Math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.2); cost += Math.max(0, p[2] + q[2] + 3 - d) } }); if (cost < least) { least = cost; best = a } } return best }
export function whole(world, cam, W, H) {
  let zoom = 1; const c = { yaw: cam?.yaw ?? facing(world), pitch: cam?.pitch ?? 0.3, x: 0, y: 0, z: 0 }, ys = [TOP + (world.newest ? 0 : 20), -100, ...world.plates.map((p) => p.p[1])]; c.y = (Math.max(...ys) + Math.min(...ys)) / 2 + 2
  const far = Math.max(40, ...world.pts.filter((p) => p.kind === 'mind' || p.kind === 'bundle').map((p) => Math.hypot(p.p[0], p.p[2]) + (p.r || 0)))
  for (let k = 0; k < 6; k++) { const at = eye({ ...c, zoom }, W, H); let x = 0, y = 0; for (const p of world.pts) { const q = at(...p.p); y = Math.max(y, Math.abs(q.y - H / 2) + 12); x = Math.max(x, Math.abs(q.x - W / 2) + 16) } for (const a of [0, 1, 2, 3, 4, 5]) { const q = at(Math.cos(a) * far, 0, Math.sin(a) * far); x = Math.max(x, Math.abs(q.x - W / 2) + Math.min(70, W * 0.13)) } zoom = clamp(zoom * Math.min((W / 2 - 4) / x, (H / 2 - 8) / y), 0.3, 3) }
  return { ...c, zoom }
}
export function aim(world, pick, cam, W, H, rows) {
  if (pick && /^[kf]:/.test(pick.who)) {
    const l = [...world.lines, ...(rows?.lines || [])].find((x) => 'k:' + x.link === pick.who || x.tie === pick.who), base = whole(world, cam, W, H); if (!l) return base
    // A link is looked at from its side, so that it lies across the picture with everything on it.
    const d = l.b.map((v, i) => v - l.a[i]), a = Math.atan2(d[2], d[0]), long = Math.max(14, Math.hypot(...d)), near = [-a, Math.PI - a].map((y) => [Math.abs(Math.atan2(Math.sin(y - base.yaw), Math.cos(y - base.yaw))), y]).sort((x, y) => x[0] - y[0])[0][1], mid = curve(l, 0.5); return { yaw: near, pitch: 0.2, zoom: clamp((W * 0.62) / (long * (Math.min(W, H * 1.35) / 240)), 1, 10), x: mid[0], y: mid[1], z: mid[2] }
  }
  const face = (a) => -Math.PI / 2 - a + 0.55, base = whole(world, cam, W, H), n = pick && world.pts.find((p) => p.id === pick.who && p.kind !== 'step')
  if (!pick) return base
  if (pick.who === 'lead') { if (pick.from === null) return base; const part = world.pts.filter((p) => (p.kind === 'step' || p.kind === 'you') && !p.coil && rows?.part?.has(p.key)); if (!part.length) return base; const ys = part.map((p) => p.p[1]), a = Math.min(...ys), b = Math.max(...ys); return { ...base, zoom: clamp((base.zoom * 170) / (b - a + 60), base.zoom, base.zoom * 2.4), y: (a + b) / 2 } }
  if (!n) return base
  if (n.kind === 'bundle') return { yaw: face(n.a), pitch: 0.16, zoom: clamp(58 / (n.size + 6), 1.3, 4.5), x: n.p[0], y: n.p[1], z: n.p[2] }
  return { yaw: face(n.a), pitch: 0.24, zoom: n.more ? clamp(52 / n.size, 1.7, 2.7) : 2.7, x: n.p[0], y: n.p[1], z: n.p[2] }
}

// ---- The picture
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\u0000-\u001f]/g, ' '), f1 = (v) => (Math.round(v * 10) / 10).toString()
const wideOf = (t, px) => { let w = 0; for (const c of t) w += /[ilj.,:;'|!\s]/.test(c) ? 0.29 : /[mwMW@%]/.test(c) ? 0.86 : /[A-Z0-9]/.test(c) ? 0.61 : 0.53; return w * px }, cut = (t, px, most) => { if (wideOf(t, px) <= most) return t; let s = t; while (s.length > 1 && wideOf(s + '…', px) > most) s = s.slice(0, -1); return s.trimEnd() + '…' }
const fold = (t, px, most, rows) => { const out = []; let line = ''; for (const w of t.split(' ')) { const next = line ? line + ' ' + w : w; if (line && wideOf(next, px) > most) { out.push(line); line = w; if (out.length === rows) break } else line = next } if (out.length < rows && line) out.push(line); const whole = out.join(' ').length >= t.length; if (!whole) out[out.length - 1] = cut(out.at(-1) + ' …', px, most); return out.map((l) => cut(l, px, most)) }
// The picture as a list of plain shapes, farthest first: p a path, o a circle, t a text. Two hands draw it: svg() below for a
// place that only takes a picture, and live.js on a canvas for a page of its own. lit: what belongs to the pick, or null.
export function shapes(world, extra, cam, W, H, { lit, now, tight = 1, only = null }) {
  // Where lines and points run, so that no word is laid across them.
  const loud = !!lit?.first && /^[kf]:/.test(lit.first), G = 5, gw = Math.ceil(W / G), busy = new Uint8Array(gw * Math.ceil(H / G)), touch = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) busy[Math.floor(y / G) * gw + Math.floor(x / G)] = 1 }, walk = (a, m, b) => { const n = Math.min(400, Math.ceil((Math.hypot(m.x - a.x, m.y - a.y) + Math.hypot(b.x - m.x, b.y - m.y)) / 4)); for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; touch(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y) } }, crossed = (b) => { let n = 0; for (let y = Math.max(0, Math.floor(b[1] / G)); y <= Math.min(Math.ceil(H / G) - 1, Math.floor(b[3] / G)); y++) for (let x = Math.max(0, Math.floor(b[0] / G)); x <= Math.min(gw - 1, Math.floor(b[2] / G)); x++) n += busy[y * gw + x]; return n }
  const at = eye(cam, W, H), z = cam.zoom, out = [], put = (d, s) => out.push([d, s]), on = (a, m = 40) => !a.near && a.x > -m && a.y > -m && a.x < W + m && a.y < H + m, off = (n) => lit !== null && !n.coil && !(lit.has(n.id) || (n.ids && n.ids.some((i) => lit.has(i)))), gone = (dim, d) => (dim ? Math.max(0.82, haze(d, z) * 0.6 + 0.35) : haze(d, z) * 0.6), path = (d, s, w, o) => ({ k: 'p', d, s, w, ...o }), disc = (q, r, o) => ({ k: 'o', x: q.x, y: q.y, r, ...o })
  // Plates and time marks: rings around the axis.
  const ring = (y, r) => { let s = ''; for (let i = 0; i <= 28; i++) { const q = at(Math.cos((i / 28) * 2 * Math.PI) * r, y, Math.sin((i / 28) * 2 * Math.PI) * r); if (q.near) return ''; s += (i ? 'L' : 'M') + f1(q.x) + ' ' + f1(q.y) } return s + 'Z' }
  for (const p of world.plates) { const q = at(...p.p), s = ring(p.p[1], p.ring); if (s && on(q, 200)) put(400, path(s, mix(INK.thread, lit ? 0.8 : 0.35), 1, { f: mix(INK.faint, lit ? 0.75 : 0.45) })) }
  for (const t of world.times) { const s = ring(t.y, 13); if (s && on(at(0, t.y, 0), 60)) put(120, path(s, mix(INK.faint, lit ? 0.5 : 0), 1)) }
  // The middle thread is parted into near and far pieces, so that it reads as wound.
  let run = null; const calm = lit !== null && !lit.has('lead'), flush = () => { if (run) put(run.d / run.n, path(run.s, mix(INK.thread, gone(calm, run.d / run.n)), clamp(1.2 * Math.sqrt(z), 0.9, 2), { c: 't' })); run = null }
  let prev = null; for (const p of world.thread) { const q = at(...p); if (prev && !q.near && !prev.near && (on(q) || on(prev))) { const b = Math.round(q.d / 5); if (!run || run.b !== b) { flush(); run = { b, d: 0, n: 0, s: `M${f1(prev.x)} ${f1(prev.y)}` } } run.s += `L${f1(q.x)} ${f1(q.y)}`; run.d += q.d; run.n++; if (!calm) walk(prev, { x: (prev.x + q.x) / 2, y: (prev.y + q.y) / 2 }, q) } else flush(); prev = q } flush()
  for (const l of [...world.lines, ...extra.lines]) {
    const m = [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2 - l.bend, (l.a[2] + l.b[2]) / 2], A = at(...l.a), M = at(...m), B = at(...l.b); if (A.near || B.near || M.near || (!on(A) && !on(B) && !on(M))) continue
    if (l.tie) {
      // Drawn in one piece and above the threads, as a double line where both changed the same, so that it can't be taken for a hand-off.
      if (lit !== null && !lit.has(l.tie)) continue; const long = Math.hypot(B.x - A.x, B.y - A.y) || 1, t0 = Math.min(0.45, ((l.ra || 0) * A.s + 6) / long), t1 = 1 - Math.min(0.45, ((l.rb || 0) * B.s + 6) / long), on2 = (a, b) => [A.x * (1 - a) * (1 - b) + M.x * (a * (1 - b) + b * (1 - a)) + B.x * a * b, A.y * (1 - a) * (1 - b) + M.y * (a * (1 - b) + b * (1 - a)) + B.y * a * b].map(f1).join(' '), s = `M${on2(t0, t0)}Q${on2(t0, t1)} ${on2(t1, t1)}`; walk(A, M, B); const d = Math.min(A.d, B.d) - 4
      const bold = l.rank === 3 && lit !== null; put(d, path(s, mix(INK.warn, bold ? 0.1 : 0.45), bold ? 3.4 : 1.1, { c: 't' })); if (bold) put(d - 0.01, path(s, BACK, 1.3, { c: 't' })); continue
    }
    const mine = l.link && lit?.has('k:' + l.link), dim = lit !== null && !mine && !l.of?.some((i) => lit.has(i)), d = Math.max(A.d, B.d); if (dim && tight < 0.6) continue; if (!dim) walk(A, M, B)
    const s = `M${f1(A.x)} ${f1(A.y)}Q${f1(M.x)} ${f1(M.y)} ${f1(B.x)} ${f1(B.y)}`; put(d + 1, path(s, mix(l.live ? INK.work : mine ? INK.small : INK.thread, l.live ? (dim ? 0.8 : 0.5) : mine ? 0.1 : gone(dim, d) + 0.1), clamp(mine ? 1.6 : l.live ? 1.3 : 1, 0.8, 1.6), { c: 't' }))
    if (l.live && !dim) put(d, path(s, INK.work, 1.8, { c: 'f', round: true }))
  }
  const spot = [], all = [...world.pts, ...extra.pts], start = loud && [...world.lines, ...extra.lines].find((l) => 'k:' + l.link === lit.first && l.link.startsWith('lead>')), wound = extra.pts.filter((p) => p.coil); if (start) { const q = at(...start.a); if (on(q, 0)) spot.push({ p: { kind: 'here', id: lit.first, name: 'Tier 1', sub: '' }, q, r: 4, dim: false }) }
  if (wound.length > 1) { let s = ''; wound.forEach((p, i) => { const q = at(...p.p); touch(q.x, q.y); s += (i ? 'L' : 'M') + f1(q.x) + ' ' + f1(q.y) }); put(0, path(s, mix(INK.thread, 0.45), 1, { c: 't' })) }
  for (const p of all) {
    const q = at(...p.p), dim = off(p); if (!on(q)) continue
    if (p.kind === 'talk') {
      // An arrow, so that who told whom can be read off the thread itself.
      if (dim) continue; const n = at(...p.ahead), a = Math.atan2(n.y - q.y, n.x - q.x), one = only === p.id, r = clamp(p.r * q.s, 3.2, loud ? 9 : 7) * (one ? 1.4 : 1), v = (t, e) => f1(q.x + Math.cos(a + t) * r * e) + ' ' + f1(q.y + Math.sin(a + t) * r * e); put(q.d - 0.5, path(`M${v(0, 1.25)}L${v(2.45, 1.1)}L${v(Math.PI, 0.35)}L${v(-2.45, 1.1)}Z`, BACK, 2, { f: mix(one ? INK.text : INK[p.c], gone(dim, q.d)), under: true })); spot.push({ p, q, r, dim }); continue
    }
    if (p.kind === 'file') { if (lit !== null && !lit.has(p.id)) continue; const e = clamp(1.7 * q.s, 4, 7), x = q.x - e * 0.8, y = q.y - e, X = q.x + e * 0.8, Y = q.y + e, k = e * 0.62; put(-900, path(`M${f1(x)} ${f1(y)}H${f1(X - k)}L${f1(X)} ${f1(y + k)}V${f1(Y)}H${f1(x)}Z`, INK.warn, 1.4, { f: p.rank > 1 ? '#5a4726' : BACK })); spot.push({ p, q, r: e, dim: false }); continue }
    const r = clamp(p.r * q.s, p.kind === 'step' ? 0.9 : 1.3, p.kind === 'step' ? 5 : (loud ? 26 : 20) + 6 * Math.min(1, p.r / 6)), c = mix(INK[p.c], gone(dim, q.d)); if (dim && tight < 0.4 && p.kind === 'step') continue
    if (p.hollow) put(q.d, disc(q, r - 0.8, { f: BACK, s: c, w: 1.7 })); else put(q.d, disc(q, only === p.id ? r + 1.6 : r, { f: only === p.id ? INK.text : c, ...(r > 3 ? { ball: true } : {}), ...(r > 2.2 ? { s: BACK, w: 1.6, under: true } : {}) }))
    if (p.kind === 'step' || p.kind === 'you') touch(q.x, q.y)
    // The body itself tells how it went: the red part of its rim is the share of steps that failed, a cross says it was cut off.
    if (p.m && !dim && r > 6.5 && p.m.steps && p.m.failed / p.m.steps >= 0.08 && p.m.state !== 'gone') { const e = r + 1.6, k = Math.min(0.98, p.m.failed / p.m.steps) * 2 * Math.PI; put(q.d - 0.05, path(`M${f1(q.x)} ${f1(q.y - e)}A${f1(e)} ${f1(e)} 0 ${k > Math.PI ? 1 : 0} 1 ${f1(q.x + Math.sin(k) * e)} ${f1(q.y - Math.cos(k) * e)}`, mix(INK.bad, haze(q.d, z) * 0.4), 2, { round: true })) }
    if (p.m?.state === 'gone' && !dim && r > 4.5) { const e = r * 0.36; put(q.d - 0.05, path(`M${f1(q.x - e)} ${f1(q.y - e)}L${f1(q.x + e)} ${f1(q.y + e)}M${f1(q.x + e)} ${f1(q.y - e)}L${f1(q.x - e)} ${f1(q.y + e)}`, shade(c, -0.6), 1.8, { round: true })) }
    if (p.kind === 'lead' || (p.m?.tier === 2 && r > 5)) put(q.d - 0.1, disc(q, r + 3.8, { s: mix(INK[p.c], Math.min(0.92, gone(dim, q.d) + 0.42)), w: 1 }))
    const live = p.live || p.m?.state === 'work'; if (live && !dim) { const e = r + 5.4, len = 2 * Math.PI * e; put(q.d - 0.2, disc(q, e, { c: 'r', s: INK[p.c], w: 1.7, round: true, dash: [len * 0.24, len * 0.76] })); const age = now - (p.m?.last ?? 0); if (p.m && age < 900) put(q.d - 0.3, disc(q, r + 6, { c: 'n', age: Math.max(0, age), s: INK[p.c], w: 1.6 })) }
    if (only === null && lit?.first === p.id && p.kind !== 'bundle') put(-800, disc(q, r + (p.m?.tier === 2 ? 6.4 : 4), { s: INK.text, w: 1.4 }))
    spot.push({ p, q, r, dim })
  }
  // Names, the most telling first, each only where it has room. Coming closer makes room for more of them.
  const taken = [], hits = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]), round = (s) => (s.p.kind === 'bundle' ? s.p.size * s.q.s * 0.86 : s.r), discs = spot.filter((s) => round(s) > (s.dim ? 5 : 3.4) && !s.p.tiny && !/^(?:talk|file)$/.test(s.p.kind)).map((s) => { const r = round(s); return [s.q.x - r, s.q.y - r, s.q.x + r, s.q.y + r, s.p] }), words = []
  const worth = ({ p, q, r, dim }) => (dim ? -200 : 0) + (lit?.has(p.id) ? (p.kind === 'talk' ? 210 : 300) : 0) + (p.kind === 'lead' ? 120 : 0) + (p.m?.state === 'work' ? 140 : 0) + (p.hollow ? 40 : 0) + (p.m?.state === 'gone' ? 24 : 0) + (p.kind === 'bundle' ? 46 : 0) + (p.kind === 'stretch' ? 66 : 0) + (p.kind === 'talk' ? (only === p.id ? 200 : lit?.size < 16 ? 0 : -400) : 0) + (p.kind === 'file' ? (lit ? 180 : -90) : 0) + (p.m?.tier === 2 ? 34 : 0) - (p.brief && !lit?.has(p.id) && p.m?.state !== 'work' ? 40 : 0) + (lit?.first === p.id ? 200 : 0) - (p.tiny && z < 2 ? 60 : 0) + (p.more || 0) * 3 + (p.kind === 'you' ? (lit ? 6 : -12) : 0) + (p.kind === 'step' ? (p.last ? 260 : p.coil ? (p.c === 'bad' ? 60 : 8) : p.c === 'bad' ? -4 : -40) : 0) + r * 1.6 - q.d * 0.22
  const most = Math.round((W * H) / 8200) * tight, A = at(0, 96, 0), Z = at(0, -96, 0), axis = A.near || Z.near ? null : [Math.min(A.x, Z.x) - 11 * A.s, Math.min(A.y, Z.y), Math.max(A.x, Z.x) + 11 * A.s, Math.max(A.y, Z.y)], cross = (b) => axis && b[0] < axis[2] && b[2] > axis[0] && b[1] < axis[3] && b[3] > axis[1]
  for (const s of spot.map((x) => [worth(x), x]).filter((x) => x[0] > (z > 2.2 ? -10 : 2)).sort((a, b) => b[0] - a[0])) {
    if (words.length >= most * 2) break
    const [value, { p, q, r, dim }] = s, big = p.kind === 'lead' || p.m?.tier === 2, small = p.kind === 'step' || p.kind === 'you' || p.kind === 'talk' || p.kind === 'file', px = small ? 11.5 : big ? 13 : 12, lines2 = String(p.sub || '').split('\n'), show = (p.m?.state === 'work' || p.hollow || lit?.has(p.id) || p.kind === 'lead' || p.kind === 'bundle' || p.kind === 'stretch') && !dim && p.kind !== 'you' && p.kind !== 'step' && p.kind !== 'file' ? (p.kind === 'mind' ? lines2[0].replace(/^At work: /, '') : lines2[0]) : '', limit = Math.min(W * (loud ? 0.44 : 0.4), loud ? 280 : small ? 210 : 230)
    const chosen = p.m && lit?.first === p.id, pz = (loud && lit.has(p.id)) || chosen ? px + (small ? 1.5 : 2.5) : px, sz = loud || chosen ? 12.5 : 11, name = cut(p.brief && lit?.first === p.m?.parent ? p.name.replace(/ of .*/, '') : p.name, pz, limit), subs = !show ? [] : loud && p.kind === 'talk' ? fold(show, sz, limit, 3) : [cut(show, sz, limit)], sub = subs.length > 0, w = Math.max(wideOf(name, pz) * (big ? 1.06 : 1), ...subs.map((x) => wideOf(x, sz))) + 3, sh = sz + 3.4, h = Math.round(pz + 3.5 + subs.length * sh), e = round({ p, q, r }) + (big ? 8 : 5) + (p.m?.state === 'work' || p.live ? 3 : 0), ringed = p.kind === 'stretch' ? p.ring * q.s + 6 : 0
    const above = [[q.x - w / 2, q.y - e - h, 2], [q.x - w / 2, q.y + e, 2]], tries = ringed ? [[q.x + ringed, q.y - h / 2, 0], [q.x - ringed - w, q.y - h / 2, 1]] : p.kind === 'talk' || p.kind === 'file' ? [...above, [q.x - w / 2, q.y - e - h * 2, 2], [q.x - w / 2, q.y + e + h, 2]] : (q.x >= W / 2 - 1 ? [0, 1] : [1, 0]).map((l) => (l ? [q.x - e - w, q.y - h / 2, 1] : [q.x + e, q.y - h / 2, 0])).concat([...above].reverse(), [[q.x + e * 0.8, q.y - e * 0.8 - h, 0], [q.x + e * 0.8, q.y + e * 0.8, 0], [q.x - e * 0.8 - w, q.y - e * 0.8 - h, 1], [q.x - e * 0.8 - w, q.y + e * 0.8, 1]])
    if (chosen) for (const far of [14, 28, 44, 62, 84]) tries.push([q.x - w / 2, q.y - e - h - far, 2], [q.x - w / 2, q.y + e + far, 2], [q.x + e + far, q.y - h / 2, 0], [q.x - e - w - far, q.y - h / 2, 1], [q.x + e * 0.7 + far, q.y - e * 0.7 - far - h, 0], [q.x - e * 0.7 - far - w, q.y - e * 0.7 - far - h, 1], [q.x + e * 0.7 + far, q.y + e * 0.7 + far, 0], [q.x - e * 0.7 - far - w, q.y + e * 0.7 + far, 1])
    const free = tries.filter(([x, y]) => { const b = [x - 2, y - 1, x + w + 2, y + h + 1]; return x > 5 && x + w < W - 5 && y > 5 && y + h < H - 5 && !hits(b) && !discs.some((t) => t[4] !== p && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) }).map((t) => [crossed([t[0], t[1] + 1, t[0] + w, t[1] + h - 1]), t]), clear = free.find((f) => f[0] === 0) || (value > 100 && p.kind !== 'step' ? free.sort((a, b) => a[0] - b[0])[0] : null)
    // A word that would lie on a line stays away until it is pointed at.
    if (!clear || (!loud && !chosen && clear[0] > (value > 130 ? 6 : 0))) continue; const spotFor = clear[1]
    const [x, y, side] = spotFor, tx = side === 1 ? x + w : side === 2 ? x + w / 2 : x, a = side === 1 ? 'end' : side === 2 ? 'middle' : ''; taken.push([x - 3, y - 1, x + w + 3, y + h + 1])
    words.push({ k: 't', x: tx, y: y + pz - 0.6, z: pz, a, b: big || chosen, f: mix(p.c === 'bad' ? '#f0a49e' : p.kind === 'you' ? '#a9c9ef' : INK.text, dim ? 0.7 : p.kind === 'stretch' || (small && only !== p.id) ? 0.2 : haze(q.d, z) * 0.45), t: name }); subs.forEach((t, i) => words.push({ k: 't', x: tx, y: y + pz + 1 + (i + 1) * sh - 3, z: sz, a, f: mix(INK.dim, haze(q.d, z) * 0.35), t }))
  }
  for (const t of world.times) { const q = at(0, t.y, 0), e = 14 * q.s, w = wideOf(t.name, 10.5), y = q.y; if (q.near) continue; for (const x of [q.x - e - w - 4, q.x + e + 4]) { const b = [x - 2, y - 7, x + w + 2, y + 7]; if (x < 4 || x + w > W - 4 || y < 10 || y > H - 8 || hits(b) || crossed(b) > 2 || discs.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue; taken.push(b); words.push({ k: 't', x, y: y + 3.6, z: 10.5, a: '', f: mix(INK.dim, lit ? 0.6 : 0.25), t: t.name }); break } }
  return [...out.sort((a, b) => b[0] - a[0]).map((x) => x[1]), ...words]
}
// Light from the upper left, the same for everybody: nothing shines, the round of a body is all it shows.
export const LIGHT = [[0, 0.22], [0.42, 0], [1, -0.52]]
export const FONT = '"Segoe UI",Inter,system-ui,sans-serif'
const STYLE = (soft) => `text{font-family:${FONT}}.l{paint-order:stroke;stroke:${BACK};stroke-width:3.5px;stroke-linejoin:round}.f{stroke-dasharray:3 9;animation:f 1.1s linear infinite}.r{animation:r 3.2s linear infinite;transform-box:fill-box;transform-origin:center}.n{animation:n 1s ease-out both;transform-box:fill-box;transform-origin:center}${soft ? '.t{animation:t .32s ease-out both}' : ''}@keyframes f{to{stroke-dashoffset:-24}}@keyframes r{to{transform:rotate(360deg)}}@keyframes n{from{transform:scale(.4);opacity:.9}to{transform:scale(1.9);opacity:0}}@keyframes t{from{opacity:0}}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
// soft: the threads come in gently, after a movement.
export function paint(world, extra, cam, W, H, o) {
  const { soft, now, tight = 1 } = o, late = { f: 1100, r: 3200 }, balls = new Map(), ball = (c) => { let i = balls.get(c); if (i === undefined) { i = balls.size; balls.set(c, i) } return `url(#b${i})` }, look = (e) => `fill="${e.ball ? ball(e.f) : e.f || 'none'}"${e.s ? ` stroke="${e.s}" stroke-width="${f1(e.w)}"` : ''}${e.under ? ' paint-order="stroke"' : ''}${e.round ? ' stroke-linecap="round"' : ''}${e.dash ? ` stroke-dasharray="${e.dash.map(f1).join(' ')}"` : ''}${e.c && (e.c !== 't' || soft) ? ` class="${e.c}"${e.c === 't' ? '' : ` style="animation-delay:-${Math.round(e.c === 'n' ? e.age : now % late[e.c])}ms"`}` : ''}`
  const body = shapes(world, extra, cam, W, H, o).map((e) => (e.k === 'p' ? `<path d="${e.d}" ${look(e)}/>` : e.k === 'o' ? `<circle cx="${f1(e.x)}" cy="${f1(e.y)}" r="${f1(Math.max(0.3, e.r))}" ${look(e)}/>` : `<text class="l" x="${f1(e.x)}" y="${f1(e.y)}" font-size="${e.z}"${e.a ? ` text-anchor="${e.a}"` : ''}${e.b ? ' font-weight="600"' : ''} fill="${e.f}">${esc(e.t)}</text>`)).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style>${STYLE(soft)}</style><defs>${[...balls].map(([c, i]) => `<radialGradient id="b${i}" cx=".36" cy=".32" r=".72">${LIGHT.map(([o, by]) => `<stop offset="${o}" stop-color="${shade(c, by)}"/>`).join('')}</radialGradient>`).join('')}</defs><rect width="${W}" height="${H}" fill="${BACK}"/>${body}</svg>`
  return svg.length > 126000 && tight > 0.2 ? paint(world, extra, cam, W, H, { ...o, tight: tight * 0.6 }) : svg
}
// What the moving half needs of all this, small enough to be handed over.
export function points(world, extra, lit, F) {
  const r1 = (v) => Math.round(v * 10) / 10, dim = (n) => lit !== null && !n.coil && !(lit.has(n.id) || (n.ids && n.ids.some((i) => lit.has(i)))), name = (id) => nameOf(F, id).slice(0, 40)
  const link = (l) => { const k = l.link && F.links.get(l.link); return l.tie ? [l.tie, l.name, l.sub + '\nPress to see who did what, and when'] : k ? ['k:' + k.id, name(k.a) + ' and ' + name(k.b), (k.list.length ? k.list.length + (k.list.length === 1 ? ' message' : ' messages') + ' between them' : 'No message between them is written down') + '\nPress to read'] : l.many ? [l.many, '', ''] : ['', '', ''] }
  const spine = world.thread.filter((_, i) => i % 4 === 0).map((p, i, a) => (a[i + 1] ? [p.map(r1), a[i + 1].map(r1), colorOf('thread'), lit !== null && !lit.has('lead') ? 1 : 0, 0] : null)).filter(Boolean)
  let long = 110; const all = [...world.pts, ...extra.pts].slice(-640), make = () => ({ pts: all.map((n) => [r1(n.p[0]), r1(n.p[1]), r1(n.p[2]), r1(n.r), colorOf(n.c), n.kind, n.id, String(n.name).slice(0, 64), String(n.sub || '').split('\n').map((l) => l.slice(0, long)).join('\n'), dim(n) ? 1 : 0, n.hollow ? 1 : 0, n.kind === 'lead' ? 5 : n.kind === 'stretch' || n.kind === 'bundle' ? 3 : n.kind !== 'mind' || n.tiny ? 0 : n.m.state === 'work' ? 5 : n.hollow ? 4 : n.tier2 ? 3 : 1]), lines: [...spine, ...[...extra.lines, ...world.lines].map((l) => [l.a.map(r1), l.b.map(r1), colorOf(l.tie ? 'warn' : l.live ? 'work' : 'thread'), lit !== null && !(l.link && lit.has('k:' + l.link)) && !(l.tie && lit.has(l.tie)) && !l.of?.some((i) => lit.has(i)) ? 1 : 0, l.bend, ...link(l)])].slice(0, 300) })
  let o = make(); while (JSON.stringify(o).length > 88000 && long > 20) { long -= 30; o = make() } if (JSON.stringify(o).length > 96000) o.pts = o.pts.slice(-300); return o
}
