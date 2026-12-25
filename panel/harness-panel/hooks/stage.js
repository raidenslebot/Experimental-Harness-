// Holds the space together between two drawings: which stretch is shown, from where, and what of it lights up. The same facts
// give the same picture, letter by letter, so that nothing is drawn anew while nothing has changed.
import { aim, build, coil, gather, isStep, keyOf, lights, paint, points, strands, whole } from './space.js'

const COLUMN = 7.8, plain = (c) => ({ yaw: c.yaw, pitch: c.pitch, zoom: c.zoom, x: c.x, y: c.y, z: c.z })
export const space = () => ({ at: null, cam: null, goal: null, asked: 0, n: 0, cell: 2.7, client: null, since: 0, memo: {}, world: null, soft: 0, size: [500, 430] })
// Everybody of this chat, and everything tier 1 did: the newer part comes with every look, the older one was told once.
const NONE = gather({ minds: [], lead: [] })
export function facts(S) {
  const s = S.scene, F = S.facts; if (!s) return NONE
  const a = S.steps.get('before') || [], b = S.steps.get('lead') || []; if (F && F.scene === s && F.old === S.oldTurn && F.a === a && F.b === b) return F
  const live = new Set(s.minds.map((m) => m.id)), lead = F && F.a === a && F.b === b ? F.lead : a.length ? a.concat(b) : b
  return (S.facts = { ...gather({ minds: [...s.minds, ...[...S.old.values()].filter((m) => !live.has(m.id))], lead, talks: [...S.talks.values()], files: [...S.files.values()] }), scene: s, old: S.oldTurn, a, b })
}
export function stretchOf(S) { const all = S.scene?.stretches || [], at = S.space.at; if (at === null) return all.length - 1; const i = all.findIndex((s) => s.from <= at && s.to > at); return i < 0 ? all.length - 1 : i }
function world(S, now) {
  const P = S.space, F = facts(S), s = S.scene, at = stretchOf(S), [W, H] = P.size, wide = Math.round((W / H) * 20) / 20, M = P.memo; if (!s || !s.stretches?.length) return null
  if (M.facts !== F || M.at !== at || M.wide !== wide || M.status !== s.lead?.state) { Object.assign(M, { facts: F, at, wide, status: s.lead?.state }); P.world = build({ facts: F, stretches: s.stretches, at, now, zone: s.zone, wide, state: s.lead?.state, counting: !!s.reading }) }
  return P.world
}
const threads = (S, w, now) => strands(w, facts(S), S.pick, S.scene.zone, now)
// Where to look from for what is picked now.
export function target(S, now) { const w = world(S, now); if (!w) return null; const [W, H] = S.space.size, l = lights(facts(S), w, S.pick); return aim(w, S.pick && (S.pick.who !== 'lead' || S.pick.from !== null) ? S.pick : null, S.space.cam || S.space.goal, W, H, { part: l.rows, lines: threads(S, w, now).lines }) }
export const go = (S, cam) => { const P = S.space, c = { ...plain(cam), id: ++P.n }; if (P.client?.ok && !P.client.failed) { P.goal = c; P.asked = Date.now() } else { P.cam = c; P.goal = null; P.soft = c.id } }
export const settle = (S, cam) => { const P = S.space; P.cam = { ...plain(cam), id: ++P.n }; P.goal = null; P.soft = P.cam.id }
export function stage(S, columns, rows, now) {
  const P = S.space, W = Math.round(columns * COLUMN), H = Math.round(rows * COLUMN * P.cell); if (P.size[0] !== W || Math.abs(P.size[1] - H) > 6) { P.size = [W, H]; if (P.cam && !P.moved) P.cam = null }
  const w = world(S, now); if (!w) return null
  // Nobody has turned anything yet: the view keeps showing the whole of it while it grows.
  if (!P.cam) settle(S, target(S, now)); else if (!P.moved && !P.goal && !S.pick) { const c = whole(w, P.cam, ...P.size); if (Math.abs(c.zoom / P.cam.zoom - 1) > 0.03 || Math.abs(c.y - P.cam.y) > 3) { P.cam = { ...plain(c), id: ++P.n } } }
  if (P.goal && now - P.asked > 2500) settle(S, P.goal)
  const F = facts(S), l = lights(F, w, S.pick), rowsOf = S.pick && S.pick.who !== 'lead' ? S.steps.get(S.pick.who) : null, more = threads(S, w, now), extra = { lines: more.lines, pts: [...more.pts, ...(rowsOf ? coil(w, S.pick.who, rowsOf, S.scene.zone, now) : [])] }, only = S.pick && S.pick.from !== null ? S.pick.who + '|' + S.pick.from : null, data = points(w, extra, l.lit, F), key = JSON.stringify([data, P.cam.id, P.size, w.S.from, w.plates.map((p) => p.name), S.pick])
  if (P.memo.key !== key) { P.memo.key = key; P.memo.svg = paint(w, extra, P.cam, P.size[0], P.size[1], { lit: l.lit, only, soft: P.soft === P.cam.id && P.memo.id !== P.cam.id, now }); P.memo.id = P.cam.id }
  return { svg: P.memo.svg, props: { W: P.size[0], H: P.size[1], cam: P.cam, goal: P.goal, ...data }, world: w }
}
export { isStep, keyOf }
