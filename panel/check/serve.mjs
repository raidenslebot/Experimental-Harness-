// The stand-in as a page that lives: the panel's own code answers every press, and its moving half (turn.js) runs in the
// page the way the app runs it, with a surface of its own. Only for looking and trying; it is not the app.
//   serve({ ...what app() takes, theme })  ->  { url, app, close }
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { app, hold, html } from './stand.mjs'
const PAGE = (dark, w, h) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:${dark ? '#1f1f1e' : '#faf9f5'};font-family:Inter,sans-serif}#pane{width:${w}px;height:${h}px;overflow:auto}img{user-select:none;-webkit-user-drag:none}</style><div id="pane"></div><script type="module">
import Turn from '/turn.js'
const CW = 7.4, LH = 20, pane = document.getElementById('pane'), hosts = new Map(), T = (type) => (props) => ({ type, props })
window.stats = { frames: 0, longest: 0, chars: 0, ms: 0, faults: [] }
const px = (v, a) => (typeof v === 'number' ? v * (a === 'x' ? CW : LH) + 'px' : v), SIZE = { caption: [11, 15], footnote: [12, 17], body: [13.5, 20] }, kids = (n) => [n.props.children].flat(Infinity).filter((k) => k !== undefined && k !== null && k !== false)
function dom(n) { if (typeof n === 'string') return document.createTextNode(n); const p = n.props, e = document.createElement('div'), s = e.style
  if (n.type === 'Box') { s.display = 'flex'; s.boxSizing = 'border-box'; s.flexDirection = p.flexDirection || 'row'; if (p.position) s.position = p.position; for (const [k, a] of [['top', 'y'], ['left', 'x'], ['width', 'x'], ['height', 'y']]) if (p[k] !== undefined) s[k] = px(p[k], a); if (p.overflow) s.overflow = p.overflow; if (p.backgroundColor) s.background = p.backgroundColor; if (p.borderStyle) { s.border = '1px solid ' + p.borderColor; s.borderRadius = '8px' } if (p.paddingX) s.paddingInline = px(p.paddingX, 'x'); if (p.paddingY) s.paddingBlock = px(p.paddingY, 'y') }
  else { const [f, l] = SIZE[p.size || 'body']; s.fontSize = f + 'px'; s.lineHeight = l + 'px'; s.color = p.color; if (p.weight) s.fontWeight = 600; s.whiteSpace = /^trunc/.test(p.wrap || '') ? 'nowrap' : 'pre-wrap'; if (/^trunc/.test(p.wrap || '')) { s.overflow = 'hidden'; s.textOverflow = 'ellipsis' } }
  for (const k of kids(n)) e.append(dom(k)); return e }
const size = (n) => 1 + (typeof n === 'string' ? 0 : kids(n).reduce((a, k) => a + size(k), 0))
class Host {
  constructor(key, el) { Object.assign(this, { key, el, state: undefined, timers: [], want: false, quiet: 0, dead: false, n: 0 }); el.tabIndex = 0; el.style.outline = 'none'; const me = this
    this.surface = { elements: { Box: T('Box'), Text: T('Text'), Button: T('Button'), Input: T('Input'), Select: T('Select'), Link: T('Link'), Code: T('Code'), Markdown: T('Markdown') }, get state() { return me.state }, setState(v) { me.state = v; me.ask(true) }, get columns() { return Math.round(me.el.clientWidth / CW) }, get rows() { return Math.round(me.el.clientHeight / LH) }, isWindowFocused: true, isMotionReduced: matchMedia('(prefers-reduced-motion:reduce)').matches, beneath: [], every: (ms, fn) => { const t = setInterval(() => { me.quiet = 0; fn() }, ms); me.timers.push(t); return () => clearInterval(t) }, onPointer: (f) => { me.pointer = f; return () => { me.pointer = null } }, onKey: (f) => { me.key_ = f; return () => {} }, post: (d) => { me.out = d; requestAnimationFrame(() => { if (me.out) { const b = JSON.stringify({ element: me.key, data: me.out }); me.out = null; fetch('/message', { method: 'POST', body: b }) } }) } }
    const send = (type) => (e) => { const r = me.el.getBoundingClientRect(), x = (e.clientX - r.left) / CW, y = (e.clientY - r.top) / LH; if (type === 'down') { me.el.setPointerCapture(e.pointerId); me.held = true } if (type === 'up') me.held = false; me.quiet = 0; me.pointer?.({ type, x: Math.floor(x), y: Math.floor(y), ...(type === 'enter' || type === 'leave' ? {} : { fine: { x, y } }), ...(type === 'down' || type === 'up' || me.held ? { button: 'left' } : {}) }) }
    el.onpointerdown = send('down'); el.onpointermove = send('move'); el.onpointerup = send('up'); el.onpointerenter = send('enter'); el.onpointerleave = send('leave'); el.onkeydown = (e) => { me.quiet = 0; me.key_?.({ key: { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key] || e.key }); e.preventDefault() } }
  ask(own) { if (own) this.quiet++; if (this.want || this.dead) return; this.want = true; requestAnimationFrame(() => { this.want = false; this.draw() }) }
  draw() { if (this.dead) return; const t = performance.now(); try { if (this.quiet > 12) throw new Error('a render loop'); const tree = Turn(this.props, this.surface), len = JSON.stringify(tree).length, n = size(tree); if (len > 100000 || n > 20000) throw new Error('the tree is too large: ' + len + ' characters, ' + n + ' elements'); stats.chars = Math.max(stats.chars, len); this.el.replaceChildren(dom(tree)) } catch (e) { this.dead = true; stats.faults.push(String(e.stack)); this.timers.forEach(clearInterval); this.el.replaceChildren(); fetch('/fault', { method: 'POST' }); return } const ms = performance.now() - t; stats.frames++; stats.ms += ms; stats.longest = Math.max(stats.longest, ms) }
  end() { this.dead = true; this.timers.forEach(clearInterval) }
}
function morph(a, b) { if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || (a.dataset?.client || '') !== (b.dataset?.client || '')) { a.replaceWith(b); return } if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return } for (const x of [...b.attributes]) if (a.getAttribute(x.name) !== x.value) { a.setAttribute(x.name, x.value); if (x.name === 'src') stats.pictures = (stats.pictures || 0) + 1 } for (const x of [...a.attributes]) if (!b.hasAttribute(x.name) && x.name !== 'tabindex') a.removeAttribute(x.name); if (a.dataset.client) return; const A = [...a.childNodes], B = [...b.childNodes]; B.forEach((k, i) => (A[i] ? morph(A[i], k) : a.append(k))); A.slice(B.length).forEach((k) => k.remove()) }
let at = -1, busy = false
async function pull() { const r = await (await fetch('/tree?at=' + at)).json(); at = r.at; if (r.html !== undefined) { const t = document.createElement('div'); t.innerHTML = r.html; if (!pane.firstChild) pane.append(...t.childNodes); else morph(pane.firstChild, t.firstChild); const live = new Set(); for (const el of pane.querySelectorAll('[data-client]')) { const k = el.dataset.client; live.add(k); let h = hosts.get(k); if (!h || h.el !== el) { h?.end(); h = new Host(k, el); hosts.set(k, h) } const s = JSON.stringify(r.clients[k]); if (h.was !== s) { h.was = s; h.props = r.clients[k]; h.quiet = 0; h.ask() } } for (const [k, h] of hosts) if (!live.has(k)) { h.end(); hosts.delete(k) } window.ready = (window.ready || 0) + 1 } setTimeout(pull, 100) }
pane.onclick = (e) => { const b = e.target.closest('[data-key]'); if (b) fetch('/press', { method: 'POST', body: b.dataset.key }) }
pull()
</script>`
export async function serve({ theme = 'dark', width, height = 900, port = 0, ...o }) {
  const a = await app({ ...o, rows: o.rows || Math.floor(height / 20) }), body = async (q) => { let t = ''; for await (const c of q) t += c; return t }, waiting = []; let at = 0; a.changed = () => { at++ }
  const errors = [], s = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x'); try {
    if (u.pathname === '/') return r.setHeader('content-type', 'text/html').end(PAGE(theme !== 'light', width || Math.round(a.columns * 7.4), height))
    if (u.pathname === '/turn.js') return r.setHeader('content-type', 'text/javascript').end(fs.readFileSync(path.join(o.dir, 'hooks/turn.js')))
    if (u.pathname === '/tree') { if (+u.searchParams.get('at') === at) return r.end(JSON.stringify({ at })); const now = at, tree = await a.pane(), clients = {}, w = (n) => { if (typeof n !== 'object') return; if (n.type === 'Client') clients[n.props.key] = n.props.props; [n.props.children].flat(Infinity).filter(Boolean).forEach(w) }; w(tree); return r.end(JSON.stringify({ at: now, html: html(tree, 0, theme !== 'light'), clients })) }
    if (u.pathname === '/press') { const k = await body(q); r.end(); at++; await a.press(k); return }
    if (u.pathname === '/message') { const m = JSON.parse(await body(q)); r.end(); await a.message(m.data, m.element); return }
    if (u.pathname === '/fault') { r.end(); await a.fault(); return }
    r.statusCode = 404; r.end()
  } catch (e) { errors.push(String(e.stack)); console.error('STAND', e.stack); if (!r.writableEnded) { r.statusCode = 500; r.end('{}') } } })
  await new Promise((ok) => s.listen(port, '127.0.0.1', ok)); await a.begin(); await a.type(); at++
  return { url: 'http://127.0.0.1:' + s.address().port + '/', app: a, errors, close: () => { a.end(); s.closeAllConnections(); s.close() } }
}
