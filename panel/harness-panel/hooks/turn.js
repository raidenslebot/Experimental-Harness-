// The moving half of the space. The still half is a picture (space.js); this file lies exactly over it, invisible, and hears
// the pointer. While something moves (turned by hand, or flown to what was picked) it draws the space itself, frame by frame,
// out of points; once it rests, the picture shows again with everything in it. At rest it draws nothing and costs nothing.
// It has to be one file without imports, because the app runs it on its own, apart from the rest.
export const BACK = '#171716', DEEP = 350
export const INK = { node: '#c4c1b6', small: '#97948a', work: '#5fbf83', bad: '#e5675e', warn: '#dca94b', you: '#6aa6e8', text: '#eceae4', dim: '#a19f96', thread: '#7d7b73', faint: '#3a3936', card: '#262624' }
const COLORS = ['node', 'small', 'work', 'bad', 'warn', 'you', 'thread', 'faint']
export const colorAt = (i) => INK[COLORS[i]] || INK.node
export const colorOf = (name) => Math.max(0, COLORS.indexOf(name))
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
// From the space to the picture. Up is newer, the middle is tier 1, and the farther away something is, the smaller.
export function eye(cam, W, H) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), unit = (Math.min(W, H * 1.35) / 240) * cam.zoom, deep = DEEP / Math.max(0.35, Math.min(1, cam.zoom ** 0.35))
  return (x, y, z) => { const a = x - cam.x, b = y - cam.y, c = z - cam.z, u = a * cy - c * sy, w = a * sy + c * cy, v = b * cp - w * sp, d = b * sp + w * cp, near = d < -deep * 0.82, f = deep / Math.max(deep * 0.18, deep + d), s = unit * f; return { x: W / 2 + u * s, y: H / 2 - v * s, s, d, near } }
}
// 0 is close, 1 is far: far things fade towards the ground they stand on.
export const haze = (d, zoom) => clamp((d * Math.min(1.4, zoom ** 0.5) + 78) / 215, 0, 1)
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), MIXED = new Map()
export function mix(c, part, to = BACK) { const p = Math.round(part * 20) / 20, k = c + p + to; let m = MIXED.get(k); if (!m) { const a = hex(c), b = hex(to); m = '#' + a.map((v, i) => Math.round(v + (b[i] - v) * p).toString(16).padStart(2, '0')).join(''); MIXED.set(k, m) } return m }
// Lighter above 0, darker below: the light comes from the upper left, for everything alike.
export const shade = (c, by) => mix(c, Math.abs(by), by > 0 ? '#ffffff' : '#000000')
const turnTo = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d }
export const between = (a, b, t) => { const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, l = (p, q) => p + (q - p) * e; return { yaw: l(a.yaw, turnTo(a.yaw, b.yaw)), pitch: l(a.pitch, b.pitch), zoom: Math.exp(l(Math.log(a.zoom), Math.log(b.zoom))), x: l(a.x, b.x), y: l(a.y, b.y), z: l(a.z, b.z) } }
const FLY = 620, FRAME = 32, CELL = 2.7

// props: W, H the picture's size; cam where the picture was drawn from; goal where to fly, if anywhere; pts everything that
// can be pressed or seen, [x, y, z, radius, colour, kind, id, name, what, dim]; lines [from, to, colour, dim, bend, link, name, what].
export default function Space(props, surface) {
  const { Box, Text } = surface.elements
  let me = surface.state
  if (!me) {
    me = { cam: { ...props.cam }, at: props.cam.id, hover: -1, down: null, moving: false, fly: null, spin: 0, hello: false, slow: 0, tick: 0, n: 0, clicked: 0, wait: 0 }
    me.say = (o) => surface.post({ ...o, n: ++me.n })
    me.draw = () => surface.setState({ ...me, me })
    me.settle = () => { me.moving = false; me.fly = null; me.spin = 0; me.wait = Date.now(); me.mine = true; me.say({ cam: plainCam(me.cam) }); me.draw() }
    surface.onPointer((e) => pointer(me, surface, e))
    surface.onKey((e) => key(me, surface, e))
    surface.every(FRAME, () => frame(me, surface))
    me.props = props; surface.setState({ ...me, me })
  } else me = me.me
  const was = me.props; me.props = props
  if (!me.hello && surface.columns > 0) { me.hello = true; me.say({ hello: true, columns: surface.columns, rows: surface.rows }) } else if (me.hello && (me.columns !== surface.columns || me.seen_ !== surface.rows)) me.say({ hello: true, columns: surface.columns, rows: surface.rows })
  // The region is told in whole cells, but the picture under it isn't cut to them, so the part of a row is worked out again.
  me.columns = surface.columns; me.rows = clamp((surface.columns * props.H) / props.W / CELL, surface.rows - 1, surface.rows + 1); me.seen_ = surface.rows
  // A new goal starts a flight from wherever this is now; without wish for movement it is simply there.
  if (props.goal && props.goal.id !== me.goal) { me.goal = props.goal.id; me.hover = -1; if (surface.isMotionReduced) { me.cam = { ...props.goal }; me.arrive = true } else { me.fly = { from: { ...me.cam }, to: props.goal, t: Date.now() }; me.moving = true } }
  // The picture has caught up: it was drawn from where this stands.
  if (props.cam.id !== me.at) { me.at = props.cam.id; me.mine = false; me.shown = Date.now(); if (!me.moving) me.cam = { ...props.cam } }
  if (was !== props && (me.hover >= props.pts.length || -me.hover - 2 >= props.lines.length)) me.hover = -1
  const C = me.columns, R = me.rows; if (!C || !R) return Box({ width: '100%', height: '100%', children: [] })
  const covered = me.moving || me.mine || Date.now() - (me.shown || 0) < 90
  return Box({ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', overflow: 'hidden', ...(covered ? { backgroundColor: BACK } : {}), children: covered ? points(me, props, C, R, Box, Text) : card(me, props, C, R, Box, Text) })
}
const plainCam = (c) => ({ yaw: c.yaw, pitch: c.pitch, zoom: c.zoom, x: c.x, y: c.y, z: c.z })
function frame(me, surface) {
  const now = Date.now(), gap = now - (me.tick || now); me.tick = now
  if (me.arrive) { me.arrive = false; me.settle(); return }
  if (me.fly) { const t = Math.min(1, (now - me.fly.t) / FLY); me.cam = { ...between(me.fly.from, me.fly.to, t) }; if (t >= 1) { me.cam = { ...me.fly.to }; me.settle(); return } me.slow = me.slow * 0.8 + gap * 0.2; me.draw(); return }
  if (me.spin) { me.cam.yaw += me.spin; me.spin *= 0.86; if (Math.abs(me.spin) < 0.0025) me.settle(); else me.draw(); return }
  if (me.moving) { if (me.dirty) { me.dirty = false; me.slow = me.slow * 0.8 + gap * 0.2; me.draw() } return }
  // The picture never came: better to see it as it was than to stay with the points.
  if (me.mine && now - me.wait > 4000) { me.mine = false; me.cam = { ...me.props.cam }; me.draw() } else if (me.shown && now - me.shown >= 90) { me.shown = 0; me.draw() }
}
function pointer(me, surface, e) {
  const x = e.fine?.x ?? e.x + 0.5, y = e.fine?.y ?? e.y + 0.5, p = me.props, now = Date.now()
  if (e.type === 'down') { if (e.button && e.button !== 'left') return; me.down = { x, y, yaw: me.cam.yaw, pitch: me.cam.pitch, far: false }; me.trail = []; if (me.spin) { me.spin = 0; me.moving = true } return }
  if (e.type === 'up') {
    const d = me.down; me.down = null; if (!d) return
    if (d.far) { const old = me.trail.find((q) => now - q.t < 90); const v = old && !surface.isMotionReduced ? (me.cam.yaw - old.yaw) / Math.max(1, (now - old.t) / FRAME) : 0; if (Math.abs(v) > 0.006) me.spin = clamp(v, -0.16, 0.16); else me.settle(); return }
    if (me.moving) return me.settle()
    const i = near(me, x, y), twice = now - me.clicked < 380; me.clicked = now
    if (i >= 0) { const q = p.pts[i]; me.hover = -1; me.say({ press: [q[5], q[6]] }); me.draw() } else if (i < -1) { me.hover = -1; me.say({ press: ['link', p.lines[-i - 2][5]] }); me.draw() } else if (twice) me.say({ zoom: 1.6 })
    return
  }
  if (e.type === 'leave') { if (me.hover !== -1 && !me.down) { me.hover = -1; me.draw() } return }
  if (me.down) {
    const d = me.down, dx = x - d.x, dy = y - d.y; if (!d.far && Math.hypot(dx * me.rows / me.columns * (p.W / p.H), dy) < 0.35) return
    d.far = true; me.fly = null; me.moving = true; me.hover = -1; me.cam.yaw = d.yaw - (dx / me.columns) * 4.4; me.cam.pitch = clamp(d.pitch + (dy / me.rows) * 1.9, -0.25, 1.25); me.trail.push({ t: now, yaw: me.cam.yaw }); if (me.trail.length > 12) me.trail.shift(); me.dirty = true; return
  }
  if (me.moving) return
  const i = near(me, x, y); if (i !== me.hover) { me.hover = i; me.px = x; me.py = y; me.draw() }
}
function key(me, surface, e) {
  const turn = { left: [-0.32, 0], right: [0.32, 0], up: [0, 0.16], down: [0, -0.16] }[e.key], c = me.fly ? me.fly.to : me.cam
  if (turn) { const to = { ...c, yaw: c.yaw + turn[0], pitch: clamp(c.pitch + turn[1], -0.25, 1.25) }; if (surface.isMotionReduced) { me.cam = to; me.settle() } else { me.fly = { from: { ...me.cam }, to, t: Date.now() - FLY * 0.35 }; me.moving = true; me.hover = -1 } } else if (e.key === '+' || e.key === '=') me.say({ zoom: 1.5 }); else if (e.key === '-') me.say({ zoom: 1 / 1.5 }); else if (e.key === '0') me.say({ whole: true })
}
// What lies under the pointer: the nearest thing, the closest to the eye where two are as near.
function near(me, x, y) {
  const p = me.props, at = eye(me.cam, p.W, p.H), px = (x / me.columns) * p.W, py = (y / me.rows) * p.H; let best = -1, least = 1
  p.pts.forEach((q, i) => { if (!q[5]) return; const a = at(q[0], q[1], q[2]); if (a.near) return; const r = Math.max(q[5] === 'step' ? 7 : q[5] === 'talk' ? 10 : 11, q[3] * a.s + 5), d = Math.hypot(a.x - px, a.y - py) / r + (a.d > 0 ? 0.04 : 0); if (d < least) { least = d; best = i } })
  if (best >= 0) return best
  // A thread is thin, so it is met from nine points away on both sides.
  let close = 9; p.lines.forEach((l, i) => { if (!l[5] || l[3]) return; let last = null; for (let k = 0; k <= 10; k++) { const a = at(...along(l, k / 10)); if (a.near) { last = null; continue } if (last) { const dx = a.x - last.x, dy = a.y - last.y, t = clamp(((px - last.x) * dx + (py - last.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(last.x + dx * t - px, last.y + dy * t - py); if (d < close) { close = d; best = -i - 2 } } last = a } })
  return best
}
const along = ([a, b, , , bend], t) => { const s = 1 - t, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - (bend || 0), (a[2] + b[2]) / 2]; return [0, 1, 2].map((i) => s * s * a[i] + 2 * s * t * m[i] + t * t * b[i]) }
const near2 = (v) => Math.round(v * 100) / 100
function disc(Box, x, y, r, color, me, hollow) { const p = me.props, w = (2 * r / p.W) * me.columns, h = (2 * r / p.H) * me.rows; return Box({ position: 'absolute', left: near2((x / p.W) * me.columns - w / 2), top: near2((y / p.H) * me.rows - h / 2), width: near2(w), height: near2(h), ...(hollow ? {} : { backgroundColor: color }), ...(r >= 2.4 ? { borderStyle: 'round', borderColor: color } : {}), children: [] }) }
function points(me, p, C, R, Box, Text) {
  const at = eye(me.cam, p.W, p.H), z = me.cam.zoom, out = [], seen = [], rough = me.slow > 48 ? 0.5 : 1, inside = (a) => !a.near && a.x > -20 && a.y > -20 && a.x < p.W + 20 && a.y < p.H + 20
  // The app takes a hundred thousand characters for one drawing. The small ones far away are the first to be left out.
  const near_ = p.pts.map((q) => [q, at(q[0], q[1], q[2])]).filter(([, a]) => inside(a)).map(([q, a]) => [q, a, clamp(q[3] * a.s, 0.9, 60)]).sort((m, n) => (m[0][9] || 0) - (n[0][9] || 0) || n[2] - m[2]).slice(0, Math.round(400 * rough))
  let left = Math.round(Math.max(90, 560 - near_.length) * 0.62 * rough)
  for (const [a, b, c, dim, bend] of p.lines) {
    if (left <= 0) break
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - (bend || 0), (a[2] + b[2]) / 2], A = at(...a), B = at(...b); if (!inside(A) && !inside(B)) continue
    const n = clamp(Math.round(Math.hypot(A.x - B.x, A.y - B.y) / (15 / rough)), 2, 9)
    for (let i = 1; i < n && left > 0; i++) { const t = i / n, s = 1 - t, q = at(s * s * a[0] + 2 * s * t * m[0] + t * t * b[0], s * s * a[1] + 2 * s * t * m[1] + t * t * b[1], s * s * a[2] + 2 * s * t * m[2] + t * t * b[2]); if (!inside(q)) continue; left--; out.push([q.d, disc(Box, q.x, q.y, 0.8, mix(colorAt(c), Math.max(dim ? 0.75 : 0.2, haze(q.d, z) * 0.7)), me)]) }
  }
  for (const [q, a, r] of near_) { const h = Math.max(q[9] ? 0.72 : 0, haze(a.d, z) * 0.62); const own = mix(colorAt(q[4]), h); out.push([a.d, disc(Box, a.x, a.y, r, q[10] || r < 6 ? own : shade(own, -0.24), me, q[10])]); if (!q[10] && r >= 6 && !q[9]) out.push([a.d - 0.01, disc(Box, a.x - r * 0.2, a.y - r * 0.22, r * 0.66, shade(own, 0.1), me)]); if (q[11] && !q[9]) seen.push([a, r, q]) }
  const free = [], names = []
  for (const [a, r, q] of seen.sort((m, n) => n[2][11] * 40 - m[2][11] * 40 + n[1] * 3 - n[0].d / 6 - m[1] * 3 + m[0].d / 6)) { if (names.length >= 14) break; const t = q[7].slice(0, 26), w = t.length * 6.4 + 8, l = a.x + r + 5, y = a.y - 9; if (l + w > p.W || l < 0 || y < 0 || y > p.H - 18 || free.some((f) => l < f[0] + f[2] && l + w > f[0] && y < f[1] + 18 && y + 18 > f[1])) continue; free.push([l, y, w]); names.push(Box({ position: 'absolute', left: near2((l / p.W) * C), top: near2((y / p.H) * R), children: [Text({ size: 'footnote', color: mix(INK.text, haze(a.d, z) * 0.6), wrap: 'truncate-end', children: [t] })] })) }
  return [...out.sort((a, b) => b[0] - a[0]).map((x) => x[1]), ...names]
}
// Whatever the pointer rests on says who or what it is.
function card(me, p, C, R, Box, Text) {
  const line = me.hover < -1 ? p.lines[-me.hover - 2] : null, group = line && !line[6] ? p.pts.find((x) => x[6] === line[5]) : null, q = line ? [0, 0, 0, 0, 0, 'link', '', group ? group[7] : line[6], group ? group[8] : line[7]] : p.pts[me.hover]; if (!q) return []
  const see = eye(me.cam, p.W, p.H), a = line ? { x: (me.px / C) * p.W, y: (me.py / R) * p.H, s: 0 } : see(q[0], q[1], q[2]), r = clamp(q[3] * a.s, 2, 60) + 4, w = Math.min(C - 2, Math.max(16, Math.min(46, Math.max(q[7].length, ...String(q[8] || '').split('\n').map((l) => l.length)) * 0.92 + 3))), rows = String(q[8] || '').split('\n').filter(Boolean), cx = (a.x / p.W) * C, cy = (a.y / p.H) * R, dx = ((r + 6) / p.W) * C, left = cx + dx + w < C - 0.5 ? cx + dx : cx - dx - w > 0.5 ? cx - dx - w : clamp(cx - w / 2, 0.5, C - w - 0.5), under = left < cx && left + w > cx, tall = 1.9 + rows.length * 0.95, top = under ? (cy + tall + 2 < R ? cy + (r / p.H) * R + 0.4 : cy - tall - (r / p.H) * R - 0.4) : clamp(cy - tall / 2, 0.3, Math.max(0.3, R - tall - 0.3))
  const mark = line ? Array.from({ length: 25 }, (_, i) => see(...along(line, i / 24))).filter((d) => !d.near).map((d) => disc(Box, d.x, d.y, 1.1, INK.text, me)) : [disc(Box, a.x, a.y, r, INK.text, me, true)]
  return [...mark, Box({ position: 'absolute', left: near2(left), top: near2(top), width: near2(w), flexDirection: 'column', backgroundColor: INK.card, borderStyle: 'round', borderColor: '#4a4945', paddingX: 1, paddingY: 0.25, children: [Text({ weight: 'semibold', color: INK.text, wrap: 'wrap', children: [q[7]] }), ...rows.map((l) => Text({ size: 'footnote', color: INK.dim, wrap: 'truncate-end', children: [l] }))] })]
}
