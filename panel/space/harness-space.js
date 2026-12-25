/* The harness space, one drawing for every place. Made by build.mjs, not by hand; see README.md. */
const HarnessSpace = (() => {
const turn_ = (() => {
// The moving half of the space. The still half is a picture (space.js); this file lies exactly over it, invisible, and hears
// the pointer. While something moves (turned by hand, or flown to what was picked) it draws the space itself, frame by frame,
// out of points; once it rests, the picture shows again with everything in it. At rest it draws nothing and costs nothing.
// It has to be one file without imports, because the app runs it on its own, apart from the rest.
const BACK = '#171716', DEEP = 350
const INK = { node: '#c4c1b6', small: '#97948a', work: '#5fbf83', bad: '#e5675e', warn: '#dca94b', you: '#6aa6e8', text: '#eceae4', dim: '#a19f96', thread: '#7d7b73', faint: '#3a3936', card: '#262624' }
const COLORS = ['node', 'small', 'work', 'bad', 'warn', 'you', 'thread', 'faint']
const colorAt = (i) => INK[COLORS[i]] || INK.node
const colorOf = (name) => Math.max(0, COLORS.indexOf(name))
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
// From the space to the picture. Up is newer, the middle is tier 1, and the farther away something is, the smaller.
function eye(cam, W, H) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), unit = (Math.min(W, H * 1.35) / 240) * cam.zoom, deep = DEEP / Math.max(0.35, Math.min(1, cam.zoom ** 0.35))
  return (x, y, z) => { const a = x - cam.x, b = y - cam.y, c = z - cam.z, u = a * cy - c * sy, w = a * sy + c * cy, v = b * cp - w * sp, d = b * sp + w * cp, near = d < -deep * 0.82, f = deep / Math.max(deep * 0.18, deep + d), s = unit * f; return { x: W / 2 + u * s, y: H / 2 - v * s, s, d, near } }
}
// 0 is close, 1 is far: far things fade towards the ground they stand on.
const haze = (d, zoom) => clamp((d * Math.min(1.4, zoom ** 0.5) + 78) / 215, 0, 1)
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), MIXED = new Map()
function mix(c, part, to = BACK) { const p = Math.round(part * 20) / 20, k = c + p + to; let m = MIXED.get(k); if (!m) { const a = hex(c), b = hex(to); m = '#' + a.map((v, i) => Math.round(v + (b[i] - v) * p).toString(16).padStart(2, '0')).join(''); MIXED.set(k, m) } return m }
// Lighter above 0, darker below: the light comes from the upper left, for everything alike.
const shade = (c, by) => mix(c, Math.abs(by), by > 0 ? '#ffffff' : '#000000')
const turnTo = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d }
const between = (a, b, t) => { const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, l = (p, q) => p + (q - p) * e; return { yaw: l(a.yaw, turnTo(a.yaw, b.yaw)), pitch: l(a.pitch, b.pitch), zoom: Math.exp(l(Math.log(a.zoom), Math.log(b.zoom))), x: l(a.x, b.x), y: l(a.y, b.y), z: l(a.z, b.z) } }
const FLY = 620, FRAME = 32, CELL = 2.7

// props: W, H the picture's size; cam where the picture was drawn from; goal where to fly, if anywhere; pts everything that
// can be pressed or seen, [x, y, z, radius, colour, kind, id, name, what, dim]; lines [from, to, colour, dim, bend, link, name, what].
function Space(props, surface) {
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

return { BACK, INK, colorAt, colorOf, eye, haze, mix, shade, between, Space }
})();
const words_ = (() => {
// Times, amounts and the few sentences the panel says about everything at once.
const two = (n) => String(n).padStart(2, '0')
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// The zone comes from the computer the chat runs on, because the place this code runs in may not know it.
const clock = (ms, zone, now) => {
  const d = new Date(ms + zone * 6e4), h = d.getUTCHours(), t = (h % 12 || 12) + ':' + two(d.getUTCMinutes()) + (h < 12 ? ' AM' : ' PM')
  return now === undefined || new Date(now + zone * 6e4).toISOString().slice(0, 10) === d.toISOString().slice(0, 10) ? t : DAYS[d.getUTCDay()] + ' ' + t
}
const span = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' s'; const m = Math.round(s / 60); return m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : Math.round(m / 1440) + ' days' }
const ago = (ms) => (ms < 5000 ? 'just now' : span(ms) + ' ago')
const many = (n, one, more = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : more)
const short = (n) => (n < 1000 ? String(Math.round(n)) : n < 1e6 ? (n < 1e4 ? (n / 1000).toFixed(1).replace(/\.0$/, '') : Math.round(n / 1000)) + 'k' : (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M')
const LEVEL = { low: 'low', medium: 'medium', high: 'high', xhigh: 'extra high', max: 'maximum' }
const CHECK = { works: 'success', quiet: 'inactive', off: 'warning', look: 'warning', wrong: 'error' }

// Within one window the used part only ever grows, so of several readings of it the highest is the newest. One whose window
// is over says nothing about now.
function limit(readings, now) {
  const live = readings.filter((r) => r && r.percent !== null && (!r.resets || r.resets > now)), last = Math.max(0, ...live.map((r) => r.resets || 0))
  const same = live.filter((r) => !r.resets || !last || Math.abs(r.resets - last) < 6e5).sort((a, b) => b.percent - a.percent)
  return same.length ? { ...same[0], resets: last || null } : readings.length ? { over: true } : null
}
// How everything stands, in one word for the colour and one sentence for the person. At work is only who has a step running
// or an answer on its way; everything else is rest, and rest is no fault.
function standing(s, now, zone) {
  const h = s.harness, work = s.minds.filter((m) => m.state === 'work' && !m.elsewhere), lead = s.lead?.state === 'work', busy = work.length + (lead ? 1 : 0), last = Math.max(s.lead?.last || 0, ...s.minds.filter((m) => !m.elsewhere).map((m) => m.last || 0)), tail = last ? ', newest step ' + ago(now - last) + '.' : '.'
  const doing = s.lead?.state === 'wait' ? 'Tier 1 waits for your answer.' + (work.length ? ' ' + many(work.length, 'mind') + ' at work.' : '') : work.length ? many(busy, 'mind') + ' at work' + (lead ? '' : ' while tier 1 rests') + tail : lead ? 'Tier 1 is at work' + tail : last ? 'At rest since ' + clock(last, zone, now) + '. Nobody is at work.' : 'Nothing has happened in this chat yet.'
  if (!h) return { color: busy ? 'success' : 'inactive', busy, say: doing, more: 'This project has no harness, so you see only what the chat itself wrote down.' }
  if (h.silent) return { color: 'warning', busy, say: 'The harness is switched off here.', more: 'To switch it on again, write in the chat: harness on' }
  if (h.stopped) return { color: 'warning', busy, say: 'Everybody is stopped' + (h.stoppedAt ? ' since ' + clock(h.stoppedAt, zone, now) : '') + '.', more: busy ? many(busy, 'mind') + ' still finishing a step.' : 'Nobody starts anything until you let them.' }
  if (h.broken) return { color: 'error', busy, say: doing, more: 'The harness’s own status file is damaged, so its numbers are missing here.' }
  if (h.at === null) return { color: busy ? 'success' : 'inactive', busy, say: doing, more: 'The harness has not written its status yet. It does with the next step in this chat.' }
  if (h.leads === false) return { color: busy ? 'success' : 'inactive', busy, say: doing, more: 'Another chat leads this project. To lead from here, write: harness lead' }
  // The chat went on, but the harness has not spoken since. That is the one thing nobody would notice otherwise.
  if (last - h.at > 5 * 6e4) return { color: 'error', busy, say: doing, more: 'The harness has said nothing since ' + clock(h.at, zone, now) + ', although the chat went on.' }
  return { color: busy ? 'success' : 'inactive', busy, say: doing, more: null }
}
const verdict = (p) => (!p ? null : p.failed ? { color: 'warning', say: 'The check could not run.' } : { fine: { color: 'success', say: 'Yes, it works.' }, partly: { color: 'warning', say: 'Yes, with parts switched off or in need of a look.' }, wrong: { color: 'error', say: 'Not fully.' }, deaf: { color: 'error', say: 'No, it does not hear everything.' }, off: { color: 'error', say: 'No, it is not connected to this project.' } }[p.verdict] || { color: 'warning', say: String(p.verdict) })

return { clock, span, ago, many, short, LEVEL, CHECK, limit, standing, verdict }
})();
const space_ = (() => {
// The still half of the space: where everything stands, and the picture of it. One stretch of work is a tower that grows
// upwards: in the middle the steps of tier 1, wound around the axis, and around it whoever was given something, at the height
// of the moment it began, with those it handed on to beyond it. Earlier stretches lie below as plates, newer ones above.
const { BACK, eye, haze, INK, mix, colorOf, shade } = turn_;
const { clock, many, span } = words_;

const GOLD = Math.PI * (3 - Math.sqrt(5)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), TOP = 108
const keyOf = (r) => r[7] || 'l' + (r[5]?.[0] ?? r[0])
const isStep = (r) => r[2] !== 'you' && (r[2] !== 'says' || r[4])
const spell = (s, zone, now) => { const a = clock(s.from, zone, now), b = clock(s.to, zone, now), day = /^([A-Z][a-z]{2}) /; return (day.exec(a)?.[1] || '') === (day.exec(b)?.[1] || '') ? a.replace(/ [AP]M$/, (m) => (b.endsWith(m) ? '' : m)) + ' to ' + b.replace(day, '') : a + ' to ' + b }

// ---- What is known, put in order. minds: everybody. lead: the steps of tier 1. talks: every hand-off, message and answer,
// { id, t, from, to, kind: 'task' | 'message' | 'answer', text }. files: what more than one opened, { f, list: [who, t, 'r' or
// 'w', step] } in order. Two who told each other something have a link; two who met in a file have a tie, and those are never
// mixed up: 3 both changed the same file at the same time, 2 one after the other, 1 one read what the other had changed, 0 both only read it.
const TOLD = { task: 'Handed out', message: 'Wrote', answer: 'Answered' }
function gather({ minds: all, lead, talks = [], files = [] }) {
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
function common(F, a, b) {
  return F.files.map(({ f, list }) => {
    const own = list.filter((e) => e[0] === a || e[0] === b); if (!own.some((e) => e[0] === a) || !own.some((e) => e[0] === b)) return null
    let writer = null, rank = 0, blind = null; const seen = new Map(); for (const [who, t, w] of own) { const other = who === a ? b : a, theirs = own.findLast((e) => e[0] === other && e[2] === 'w' && e[1] < t); if (writer && writer !== who) rank = Math.max(rank, w === 'w' ? 2 : 1); if (w === 'w') { if (theirs && (seen.get(who) || 0) < theirs[1]) blind = { who, t }; writer = who } seen.set(who, t) }
    return { f, rank, blind, list: own }
  }).filter(Boolean).sort((x, y) => y.rank - x.rank || y.list.at(-1)[1] - x.list.at(-1)[1])
}
// The part of tier 1's steps that belongs to a message: from it on, until the next one.
const until = (lead, i) => { const n = lead.findIndex((r, j) => j > i && r[2] === 'you'); return n < 0 ? lead.length : n }
// Who and what belongs to what is picked. { who: 'lead' | a mind | 'b:' a group | 'k:' a link, from: one step or message in it }
function lights(F, w, p) {
  if (!p || (p.who === 'lead' && p.from === null)) return { lit: null }
  if (p.who === 'lead') { const i = F.where.get(p.from) ?? -1; if (i < 0) return { lit: null }; const you = F.lead[i][2] === 'you', end = you ? until(F.lead, i) : i + 1, part = F.lead.slice(i, end), a = part[0][0], b = F.lead[end]?.[0] ?? Infinity, lit = new Set(part.map((r) => 'lead|' + keyOf(r))); if (you) for (const m of F.minds) if (m.first >= a && m.first < b) { lit.add(m.id); for (const k of F.of.get(m.id) || []) if (F.links.get(k).own && F.links.get(k).b === m.id) lit.add('k:' + k) } return { lit, rows: new Set(part.map(keyOf)) } }
  const lit = new Set([p.who]); lit.first = p.who
  if (p.who.startsWith('k:')) { const l = F.links.get(p.who.slice(2)); if (l) { lit.add(l.a); lit.add(l.b); for (const t of l.list) lit.add(p.who + '|' + t.id) } return { lit } }
  if (p.who.startsWith('f:')) { const k = F.ties.get(p.who); if (k) { lit.add(k.a); lit.add(k.b) } return { lit } }
  if (p.who.startsWith('b:')) { const n = w.pts.find((q) => q.id === p.who); n?.ids.forEach((i) => { lit.add(i); lit.add('k:lead>' + i) }); return { lit } }
  for (const k of F.of.get(p.who) || []) { const l = F.links.get(k); lit.add('k:' + k); lit.add(l.a === p.who ? l.b : l.a); for (const t of l.list) lit.add('k:' + k + '|' + t.id) } for (const k of (F.met.get(p.who) || []).filter((k) => k.rank)) { lit.add(k.id); if (k.rank > 1) lit.add(k.a === p.who ? k.b : k.a) } return { lit }
}

// ---- Where everything stands. It depends on what happened only, never on what is picked, so nothing jumps under the hand.
function build({ facts: F, stretches, at, now, zone, wide, state, counting }) {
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
function strands(world, F, pick, zone, now) {
  if (!pick || pick.who === 'lead') return { lines: [], pts: [] }
  const spots = [], tied = new Set(world.lines.map((x) => x.tie)), pos = (id) => (id === 'lead' ? world.pts.find((p) => p.kind === 'lead') : world.pts.find((p) => p.kind === 'mind' && p.id === id)), ropes = (pick.who.startsWith('f:') ? [F.ties.get(pick.who)] : (F.met.get(pick.who) || []).filter((k) => k.rank).sort((a, b) => b.rank - a.rank || b.t - a.t).slice(0, 6)).filter((k) => k && !tied.has(k.id) && pos(k.a) && pos(k.b)).map((k) => knot(F, k, pos(k.a), pos(k.b), spots))
  const l = pick.who.startsWith('k:') ? F.links.get(pick.who.slice(2)) : null, group = pick.who.startsWith('b:') ? world.pts.find((p) => p.id === pick.who) : null, want = group ? group.ids.map((i) => 'lead>' + i) : l ? [l.id] : F.of.get(pick.who) || [], there = new Set(world.lines.map((x) => x.link)), node = (id) => (id === 'lead' ? null : world.pts.find((p) => p.kind === 'mind' && p.id === id)), lines = []
  for (const id of want) { if (there.has(id)) continue; const k = F.links.get(id), a = k && node(k.a), b = k && node(k.b); if (!k || !b || (k.a !== 'lead' && !a)) continue; const hub = !a && b.group ? world.pts.find((p) => p.id === b.group && p.kind === 'bundle') : null; lines.push({ a: a ? a.p : group && hub ? hub.p : world.spine(b.m.first || now), b: b.p, bend: group ? 0 : 5, ra: a?.r, rb: b.r, c: 'thread', live: b.m.state === 'work', link: id }) }
  return { lines: [...lines, ...ropes], pts: [...(group ? [] : lines.flatMap((x) => beads(F, x, zone, now))), ...spots] }
}
// The steps of one mind, wound around it when it is picked: the newest on top.
function coil(world, id, rows, zone, now) {
  const n = world.pts.find((p) => p.kind === 'mind' && p.id === id); if (!n) return []
  const list = rows.filter(isStep).slice(-150), tall = clamp(list.length * 0.5, 8, 46), r = n.r + 5.5
  return list.map((s, i) => { const a = i * 0.42 + 1, h = list.length > 1 ? -tall / 2 + (tall * i) / (list.length - 1) : 0; return { kind: 'step', id: id + '|' + keyOf(s), key: keyOf(s), p: [n.p[0] + Math.cos(a) * r, n.p[1] + h, n.p[2] + Math.sin(a) * r], r: s[4] ? 0.72 : 0.52, c: s[4] ? 'bad' : s[1] === null && now - s[0] < 36e5 && n.m.state === 'work' ? 'work' : s[2] === 'write' ? 'node' : 'small', name: s[3], sub: clock(s[0], zone, now) + (s[1] !== null && s[1] - s[0] > 1500 ? ', took ' + span(s[1] - s[0]) : '') + (s[4] ? ', failed' : '') + (s[8] ? '\n' + s[8] : ''), last: i === list.length - 1, coil: true } })
}
// ---- Where to look from
// Seen for the first time, it is turned to where the fewest things stand in front of each other.
function facing(world) { const list = world.pts.filter((p) => (p.kind === 'mind' && !p.tiny) || p.kind === 'bundle').map((p) => [p.p, p.kind === 'bundle' ? p.size : p.r + 2]); let best = 0.5, least = Infinity; for (let k = 0; k < 24; k++) { const a = 0.5 + (k * Math.PI) / 12, c = Math.cos(a), s = Math.sin(a), at = list.map(([p, r]) => [p[0] * c - p[2] * s, p[1], r]); let cost = k * 0.05; at.forEach((p, i) => { cost += Math.max(0, 16 + p[2] - Math.abs(p[0])) * 0.8; for (let j = i + 1; j < at.length; j++) { const q = at[j], d = Math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.2); cost += Math.max(0, p[2] + q[2] + 3 - d) } }); if (cost < least) { least = cost; best = a } } return best }
function whole(world, cam, W, H) {
  let zoom = 1; const c = { yaw: cam?.yaw ?? facing(world), pitch: cam?.pitch ?? 0.3, x: 0, y: 0, z: 0 }, ys = [TOP + (world.newest ? 0 : 20), -100, ...world.plates.map((p) => p.p[1])]; c.y = (Math.max(...ys) + Math.min(...ys)) / 2 + 2
  const far = Math.max(40, ...world.pts.filter((p) => p.kind === 'mind' || p.kind === 'bundle').map((p) => Math.hypot(p.p[0], p.p[2]) + (p.r || 0)))
  for (let k = 0; k < 6; k++) { const at = eye({ ...c, zoom }, W, H); let x = 0, y = 0; for (const p of world.pts) { const q = at(...p.p); y = Math.max(y, Math.abs(q.y - H / 2) + 12); x = Math.max(x, Math.abs(q.x - W / 2) + 16) } for (const a of [0, 1, 2, 3, 4, 5]) { const q = at(Math.cos(a) * far, 0, Math.sin(a) * far); x = Math.max(x, Math.abs(q.x - W / 2) + Math.min(70, W * 0.13)) } zoom = clamp(zoom * Math.min((W / 2 - 4) / x, (H / 2 - 8) / y), 0.3, 3) }
  return { ...c, zoom }
}
function aim(world, pick, cam, W, H, rows) {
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
function shapes(world, extra, cam, W, H, { lit, now, tight = 1, only = null }) {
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
const LIGHT = [[0, 0.22], [0.42, 0], [1, -0.52]]
const FONT = '"Segoe UI",Inter,system-ui,sans-serif'
const STYLE = (soft) => `text{font-family:${FONT}}.l{paint-order:stroke;stroke:${BACK};stroke-width:3.5px;stroke-linejoin:round}.f{stroke-dasharray:3 9;animation:f 1.1s linear infinite}.r{animation:r 3.2s linear infinite;transform-box:fill-box;transform-origin:center}.n{animation:n 1s ease-out both;transform-box:fill-box;transform-origin:center}${soft ? '.t{animation:t .32s ease-out both}' : ''}@keyframes f{to{stroke-dashoffset:-24}}@keyframes r{to{transform:rotate(360deg)}}@keyframes n{from{transform:scale(.4);opacity:.9}to{transform:scale(1.9);opacity:0}}@keyframes t{from{opacity:0}}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
// soft: the threads come in gently, after a movement.
function paint(world, extra, cam, W, H, o) {
  const { soft, now, tight = 1 } = o, late = { f: 1100, r: 3200 }, balls = new Map(), ball = (c) => { let i = balls.get(c); if (i === undefined) { i = balls.size; balls.set(c, i) } return `url(#b${i})` }, look = (e) => `fill="${e.ball ? ball(e.f) : e.f || 'none'}"${e.s ? ` stroke="${e.s}" stroke-width="${f1(e.w)}"` : ''}${e.under ? ' paint-order="stroke"' : ''}${e.round ? ' stroke-linecap="round"' : ''}${e.dash ? ` stroke-dasharray="${e.dash.map(f1).join(' ')}"` : ''}${e.c && (e.c !== 't' || soft) ? ` class="${e.c}"${e.c === 't' ? '' : ` style="animation-delay:-${Math.round(e.c === 'n' ? e.age : now % late[e.c])}ms"`}` : ''}`
  const body = shapes(world, extra, cam, W, H, o).map((e) => (e.k === 'p' ? `<path d="${e.d}" ${look(e)}/>` : e.k === 'o' ? `<circle cx="${f1(e.x)}" cy="${f1(e.y)}" r="${f1(Math.max(0.3, e.r))}" ${look(e)}/>` : `<text class="l" x="${f1(e.x)}" y="${f1(e.y)}" font-size="${e.z}"${e.a ? ` text-anchor="${e.a}"` : ''}${e.b ? ' font-weight="600"' : ''} fill="${e.f}">${esc(e.t)}</text>`)).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style>${STYLE(soft)}</style><defs>${[...balls].map(([c, i]) => `<radialGradient id="b${i}" cx=".36" cy=".32" r=".72">${LIGHT.map(([o, by]) => `<stop offset="${o}" stop-color="${shade(c, by)}"/>`).join('')}</radialGradient>`).join('')}</defs><rect width="${W}" height="${H}" fill="${BACK}"/>${body}</svg>`
  return svg.length > 126000 && tight > 0.2 ? paint(world, extra, cam, W, H, { ...o, tight: tight * 0.6 }) : svg
}
// What the moving half needs of all this, small enough to be handed over.
function points(world, extra, lit, F) {
  const r1 = (v) => Math.round(v * 10) / 10, dim = (n) => lit !== null && !n.coil && !(lit.has(n.id) || (n.ids && n.ids.some((i) => lit.has(i)))), name = (id) => nameOf(F, id).slice(0, 40)
  const link = (l) => { const k = l.link && F.links.get(l.link); return l.tie ? [l.tie, l.name, l.sub + '\nPress to see who did what, and when'] : k ? ['k:' + k.id, name(k.a) + ' and ' + name(k.b), (k.list.length ? k.list.length + (k.list.length === 1 ? ' message' : ' messages') + ' between them' : 'No message between them is written down') + '\nPress to read'] : l.many ? [l.many, '', ''] : ['', '', ''] }
  const spine = world.thread.filter((_, i) => i % 4 === 0).map((p, i, a) => (a[i + 1] ? [p.map(r1), a[i + 1].map(r1), colorOf('thread'), lit !== null && !lit.has('lead') ? 1 : 0, 0] : null)).filter(Boolean)
  let long = 110; const all = [...world.pts, ...extra.pts].slice(-640), make = () => ({ pts: all.map((n) => [r1(n.p[0]), r1(n.p[1]), r1(n.p[2]), r1(n.r), colorOf(n.c), n.kind, n.id, String(n.name).slice(0, 64), String(n.sub || '').split('\n').map((l) => l.slice(0, long)).join('\n'), dim(n) ? 1 : 0, n.hollow ? 1 : 0, n.kind === 'lead' ? 5 : n.kind === 'stretch' || n.kind === 'bundle' ? 3 : n.kind !== 'mind' || n.tiny ? 0 : n.m.state === 'work' ? 5 : n.hollow ? 4 : n.tier2 ? 3 : 1]), lines: [...spine, ...[...extra.lines, ...world.lines].map((l) => [l.a.map(r1), l.b.map(r1), colorOf(l.tie ? 'warn' : l.live ? 'work' : 'thread'), lit !== null && !(l.link && lit.has('k:' + l.link)) && !(l.tie && lit.has(l.tie)) && !l.of?.some((i) => lit.has(i)) ? 1 : 0, l.bend, ...link(l)])].slice(0, 300) })
  let o = make(); while (JSON.stringify(o).length > 88000 && long > 20) { long -= 30; o = make() } if (JSON.stringify(o).length > 96000) o.pts = o.pts.slice(-300); return o
}

return { keyOf, isStep, spell, TOLD, gather, common, until, lights, build, strands, coil, whole, aim, shapes, LIGHT, FONT, paint, points }
})();
const live_ = (() => {
// The space on a page of its own: the same places, the same picture and the same rules as in the panel, drawn on a canvas,
// so that it turns and flies as fast as the screen shows it. It knows nothing about the app or where its facts come from.
//   const space = mount(element, { data, onPick, onOpen, onStretch }); space.set(data); space.pick({ who, from }); space.end()
const { BACK, between, eye, INK, shade } = turn_;
const { aim, build, coil, FONT, LIGHT, gather, lights, shapes, strands, whole } = space_;

const FLY = 620, clamp = (v, a, b) => Math.max(a, Math.min(b, v))
function mount(el, { data, onPick = () => {}, onStretch = () => {}, still = matchMedia('(prefers-reduced-motion:reduce)').matches } = {}) {
  const box = document.createElement('div'), canvas = document.createElement('canvas'), card = document.createElement('div'), g = canvas.getContext('2d'), at = { cam: null, fly: null, down: null, spin: 0, hover: null, pick: null, moved: false, dirty: true, seen: null, dead: false, stamp: 0 }
  box.style.cssText = `position:relative;width:100%;height:100%;overflow:hidden;background:${BACK};touch-action:none;outline:none`; box.tabIndex = 0; box.setAttribute('role', 'application'); box.setAttribute('aria-label', 'The space of this chat. Arrow keys turn it, plus and minus zoom, 0 shows all of it.'); canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:grab'
  card.style.cssText = `position:absolute;display:none;max-width:300px;pointer-events:none;background:${INK.card};border:1px solid #4a4945;border-radius:8px;padding:7px 11px;font:12px/17px ${FONT};color:${INK.dim};box-sizing:border-box`; box.append(canvas, card); el.append(box)
  let D = null, F = null, w = null, W = 0, H = 0, extra = { lines: [], pts: [] }, l = { lit: null }
  const now = () => (D?.clock ? D.clock() : D?.now ?? Date.now()), which = () => { const s = D.stretches || []; return D.at ?? s.length - 1 }
  function lay() { if (!D || !W) return; w = build({ facts: F, stretches: D.stretches, at: which(), now: now(), zone: D.zone, wide: W / H, state: D.state, counting: D.counting }); light(); if (!at.cam) at.cam = whole(w, null, W, H); else if (!at.moved && !at.pick && !at.fly) at.cam = whole(w, at.cam, W, H); at.dirty = true }
  function light() { l = lights(F, w, at.pick); const more = strands(w, F, at.pick, D.zone, now()), rows = at.pick && D.steps?.get?.(at.pick.who); extra = { lines: more.lines, pts: [...more.pts, ...(rows ? coil(w, at.pick.who, rows, D.zone, now()) : [])] }; at.dirty = true }
  function go(cam) { if (still) { at.cam = cam; at.dirty = true } else at.fly = { from: { ...at.cam }, to: cam, t: performance.now() } }
  function pick(p, tell = true) { at.pick = p; at.moved = !!p; at.hover = null; show(); if (!w) return; light(); go(aim(w, p && (p.who !== 'lead' || p.from != null) ? { from: null, ...p } : null, at.cam, W, H, { part: l.rows, lines: extra.lines })); if (tell) onPick(p) }
  function set(d) { const old = D && which(); D = d; F = gather(d); if (old !== null && old !== which()) { at.cam = null; at.pick = null; at.moved = false } if (at.pick && /^[kf]:/.test(at.pick.who) && !(at.pick.who[0] === 'k' ? F.links.has(at.pick.who.slice(2)) : F.ties.has(at.pick.who))) at.pick = null; lay() }
  const size = () => { const r = box.getBoundingClientRect(), k = Math.min(2.5, devicePixelRatio || 1); if (!r.width || !r.height) return; W = Math.round(r.width); H = Math.round(r.height); canvas.width = W * k; canvas.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); if (!at.moved) at.cam = null; lay() }
  const watch = new ResizeObserver(size); watch.observe(box); size(); if (data) set(data)

  function draw(t) {
    const ms = now(), list = shapes(w, extra, at.cam, W, H, { lit: l.lit, only: at.pick?.from != null ? at.pick.who + '|' + at.pick.from : null, now: ms }); let alive = false; g.fillStyle = BACK; g.fillRect(0, 0, W, H); g.lineJoin = 'round'
    const h = at.hover; if (h?.line) { const see = eye(at.cam, W, H); g.strokeStyle = INK.text; g.lineWidth = 2.2; g.beginPath(); for (let i = 0; i <= 24; i++) { const a = see(...along(h.line, i / 24)); i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y) } g.stroke() }
    for (const e of list) {
      if (e.k === 't') { g.font = `${e.b ? '600 ' : ''}${e.z}px ${FONT}`; g.textAlign = e.a === 'end' ? 'right' : e.a === 'middle' ? 'center' : 'left'; g.strokeStyle = BACK; g.lineWidth = 3.5; g.strokeText(e.t, e.x, e.y); g.fillStyle = e.f; g.fillText(e.t, e.x, e.y); continue }
      const p = e.k === 'p' ? new Path2D(e.d) : new Path2D(); let a = 0, r = Math.max(0.3, e.r || 0), fade = 1
      if (e.c === 'n') { const u = clamp(e.age / 1000, 0, 1); alive = true; r *= 0.4 + 1.5 * u; fade = 0.9 * (1 - u) } if (e.c === 'r') { a = still ? 0 : (t / 3200) * 2 * Math.PI; alive = true }
      if (e.k === 'o') p.arc(e.x, e.y, r, a, a + 2 * Math.PI); g.setLineDash(e.c === 'f' ? [3, 9] : e.dash || []); g.lineDashOffset = e.c === 'f' && !still ? -((t / 1100) % 1) * 24 : 0; if (e.c === 'f') alive = true; g.lineCap = e.round ? 'round' : 'butt'; g.globalAlpha = fade
      const line = () => { if (e.s) { g.strokeStyle = e.s; g.lineWidth = e.w; g.stroke(p) } }; if (e.under) line(); if (e.f) { if (e.ball) { const b = g.createRadialGradient(e.x - r * 0.28, e.y - r * 0.36, 0, e.x - r * 0.28, e.y - r * 0.36, r * 1.44); for (const [o, by] of LIGHT) b.addColorStop(o, shade(e.f, by)); g.fillStyle = b } else g.fillStyle = e.f; g.fill(p) } if (!e.under) line(); g.globalAlpha = 1
    }
    g.setLineDash([]); if (h?.n) { const a = eye(at.cam, W, H)(...h.n.p); g.strokeStyle = INK.text; g.lineWidth = 1.5; g.beginPath(); g.arc(a.x, a.y, clamp(h.n.r * a.s, 3, 26) + 4, 0, 7); g.stroke() }
    return alive
  }
  function frame(t) {
    if (at.dead) return; requestAnimationFrame(frame); if (!w || !at.cam || document.hidden) return
    if (at.fly) { const k = Math.min(1, (t - at.fly.t) / FLY); at.cam = k >= 1 ? { ...at.fly.to } : between(at.fly.from, at.fly.to, Math.max(0, k)); at.dirty = true; if (k >= 1) at.fly = null } else if (at.spin) { at.cam = { ...at.cam, yaw: at.cam.yaw + at.spin }; at.spin *= 0.93; if (Math.abs(at.spin) < 0.001) at.spin = 0; at.dirty = true }
    if (at.dirty || at.alive) { at.dirty = false; at.alive = draw(t) && !still }
  }
  requestAnimationFrame(frame)

  // ---- The hand
  const along = (l, t) => { const s = 1 - t, m = [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2 - l.bend, (l.a[2] + l.b[2]) / 2]; return [0, 1, 2].map((i) => s * s * l.a[i] + 2 * s * t * m[i] + t * t * l.b[i]) }, dim = (n) => l.lit !== null && !n.coil && !(l.lit.has(n.id) || n.ids?.some((i) => l.lit.has(i)))
  function under(x, y) {
    const see = eye(at.cam, W, H); let best = null, least = 1; for (const n of [...w.pts, ...extra.pts]) { const a = see(...n.p); if (a.near) continue; const r = Math.max(n.kind === 'step' ? 7 : 11, clamp(n.r * a.s, 0, 26) + 4), d = Math.hypot(a.x - x, a.y - y) / r + (a.d > 0 ? 0.04 : 0) + (dim(n) ? 0.3 : 0); if (d < least) { least = d; best = { n, name: n.name, sub: n.sub } } } if (best) return best
    let close = 9; for (const e of [...extra.lines, ...w.lines]) { if (!e.link && !e.tie && !e.many) continue; if (e.tie && l.lit && !l.lit.has(e.tie)) continue; let last = null; for (let k = 0; k <= 14; k++) { const a = see(...along(e, k / 14)); if (a.near) { last = null; continue } if (last) { const dx = a.x - last.x, dy = a.y - last.y, u = clamp(((x - last.x) * dx + (y - last.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(last.x + dx * u - x, last.y + dy * u - y); if (d < close) { close = d; best = { line: e } } } last = a } }
    if (best) { const e = best.line, k = e.link && F.links.get(e.link), name = (i) => (i === 'lead' ? 'Tier 1' : F.by.get(i)?.name || 'A mind'), b = e.many && w.pts.find((n) => n.id === e.many); best.name = e.tie ? e.name : b ? b.name : name(k.a) + ' and ' + name(k.b); best.sub = e.tie ? e.sub + '\nPress to see who did what, and when' : b ? b.sub : (k.list.length ? k.list.length + (k.list.length === 1 ? ' message' : ' messages') + ' between them' : 'No message between them is written down') + '\nPress to read' } return best
  }
  function show(x, y) { const h = at.hover; canvas.style.cursor = h ? 'pointer' : at.down?.far ? 'grabbing' : 'grab'; if (!h) { card.style.display = 'none'; return } card.replaceChildren(); const b = document.createElement('div'); b.textContent = h.name; b.style.cssText = `font-weight:600;font-size:13px;color:${INK.text}`; card.append(b); for (const t of String(h.sub || '').split('\n').filter(Boolean)) { const d = document.createElement('div'); d.textContent = t; card.append(d) } card.style.display = 'block'; const c = card.getBoundingClientRect(); card.style.left = clamp(x + 16 + c.width > W ? x - 16 - c.width : x + 16, 6, Math.max(6, W - c.width - 6)) + 'px'; card.style.top = clamp(y - c.height / 2, 6, Math.max(6, H - c.height - 6)) + 'px' }
  const spot = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }, zoom = (f, x, y) => { const c = at.fly ? at.fly.to : at.cam; at.moved = true; at.fly = null; at.cam = { ...c, zoom: clamp(c.zoom * f, 0.3, 12) }; if (x !== undefined && at.cam.zoom > c.zoom && at.hover?.n) { const p = at.hover.n.p, k = 0.16; at.cam.x += (p[0] - c.x) * k; at.cam.y += (p[1] - c.y) * k; at.cam.z += (p[2] - c.z) * k } at.dirty = true }
  function press(h) { if (!h) return; const n = h.n, e = h.line; if (e) return pick({ who: e.tie || e.many || 'k:' + e.link, from: null }); if (n.kind === 'stretch') return onStretch(Number(n.id)); if (n.kind === 'lead') return pick({ who: 'lead', from: null }); if (n.kind === 'mind' || n.kind === 'bundle' || n.kind === 'file') return pick({ who: n.id, from: null }); const i = n.id.lastIndexOf('|'); pick({ who: n.id.slice(0, i), from: n.id.slice(i + 1), kind: n.kind }) }
  box.addEventListener('pointerdown', (e) => { if (e.button) return; const [x, y] = spot(e); box.setPointerCapture(e.pointerId); at.down = { x, y, yaw: at.cam.yaw, pitch: at.cam.pitch, far: false }; at.trail = []; at.spin = 0 })
  box.addEventListener('pointermove', (e) => { if (!w || !at.cam) return; const [x, y] = spot(e), d = at.down; if (d) { if (!d.far && Math.hypot(x - d.x, y - d.y) < 4) return; d.far = true; at.moved = true; at.fly = null; at.hover = null; at.cam = { ...at.cam, yaw: d.yaw - ((x - d.x) / Math.max(420, Math.min(W, 900))) * 4.4, pitch: clamp(d.pitch + ((y - d.y) / Math.max(360, H)) * 1.9, -0.25, 1.25) }; at.trail.push([performance.now(), at.cam.yaw]); at.trail = at.trail.slice(-8); at.dirty = true; show(); return } const h = under(x, y); if (h?.n !== at.hover?.n || h?.line !== at.hover?.line) { at.hover = h; at.dirty = true } show(x, y) })
  box.addEventListener('pointerup', (e) => { const d = at.down; at.down = null; if (!d) return; const [x, y] = spot(e); if (d.far) { const a = at.trail.find((q) => performance.now() - q[0] < 90); if (a && !still) at.spin = clamp(((at.cam.yaw - a[1]) / Math.max(1, performance.now() - a[0])) * 16, -0.09, 0.09); show(x, y); return } press(under(x, y)) })
  box.addEventListener('pointerleave', () => { if (!at.down) { at.hover = null; at.dirty = true; show() } }); box.addEventListener('dblclick', () => { if (!at.hover) zoom(1.6) })
  box.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = spot(e); zoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0016), x, y) }, { passive: false })
  box.addEventListener('keydown', (e) => { const t = { ArrowLeft: [-0.32, 0], ArrowRight: [0.32, 0], ArrowUp: [0, 0.16], ArrowDown: [0, -0.16] }[e.key], c = at.fly ? at.fly.to : at.cam; if (t) { at.moved = true; go({ ...c, yaw: c.yaw + t[0], pitch: clamp(c.pitch + t[1], -0.25, 1.25) }) } else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') all(); else if (e.key === 'Escape') pick(null); else return; e.preventDefault() })
  function all() { at.moved = false; go(whole(w, at.cam, W, H)) }
  return { set, pick: (p) => pick(p, false), zoom: (f) => zoom(f), all, facts: () => F, world: () => w, cam: () => ({ ...at.cam }), end() { at.dead = true; watch.disconnect(); box.remove() } }
}

return { mount }
})();
return { ...space_, eye: turn_.eye, INK: turn_.INK, BACK: turn_.BACK, clock: words_.clock, mount: live_.mount }
})();
if (typeof module !== "undefined") module.exports = HarnessSpace;
