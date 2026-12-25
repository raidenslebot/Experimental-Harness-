// A stand-in for the app, for computers where mods can't be loaded: it runs the panel's own code with real files, real
// programs and a real reader, holds every drawing to the app's published type rules, and can draw it as a page to look at.
// It is not the app. What only the app can show (fonts, exact sizes, where the panel is seated) has to be looked at there.
import fs from 'node:fs'
import path from 'node:path'
import { spawn as start, execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const D = fs.readFileSync(process.env.TYPES || '/home/user/ref/types.d.ts', 'utf8')
const propsOf = (name) => { const m = new RegExp(`export type ${name}Props = \\{\\n([\\s\\S]*?)\\n  \\};`).exec(D); return new Set([...m[1].matchAll(/^      (\w+)\??:/gm)].map((x) => x[1]).concat('children')) }
const NAMES = ['Box', 'Text', 'Button', 'Svg', 'Link', 'Code', 'Client'], RULES = Object.fromEntries(NAMES.map((n) => [n, propsOf(n)]))
const KEYS = new Set([.../export type ThemeKey = ([^;]+);/.exec(D)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]))
export const kids = (n) => [n?.props?.children].flat(Infinity).filter((k) => k !== undefined && k !== null && k !== false)
export function hold(tree, site, dir) {
  let nodes = 0; const keys = new Set(), bad = (n, why) => { throw new Error(`refused at ${site}: ${n.type || typeof n}: ${why}`) }
  const walk = (n, up) => {
    if (typeof n === 'string') { if (!['Text', 'Button', 'Link'].includes(up.at(-1)?.type)) bad({ type: 'string' }, `"${n}" outside a Text`); return }
    if (!n || typeof n !== 'object') bad({ type: typeof n }, String(n)); nodes++; if (n.type === 'engine') return
    if (!NAMES.includes(n.type)) bad(n, 'unknown'); if (site === 'BesidePrompt' && !['Box', 'Text', 'Client'].includes(n.type)) bad(n, 'not allowed there')
    for (const [k, v] of Object.entries(n.props)) { if (!RULES[n.type].has(k)) bad(n, 'property ' + k); if (v === undefined || v === null) bad(n, k + ' is ' + v); if (k === 'color' && !KEYS.has(v) && !(site === 'Client' && /^#[0-9a-f]{6}$/.test(v))) bad(n, 'color ' + v); if (site === 'Client' && /^(backgroundColor|borderColor)$/.test(k) && !/^#[0-9a-f]{6}$/.test(v)) bad(n, k + ' ' + v); if (typeof v === 'number' && !Number.isFinite(v)) bad(n, k + ' is ' + v) }
    if (up.at(-1)?.type === 'Text' && n.type !== 'Text') bad(n, 'inside Text')
    if (up.some((u) => u.type === 'Button') && !['Box', 'Text', 'Svg'].includes(n.type)) bad(n, 'inside a Button')
    if (n.props.hover && !up.some((u) => u.type === 'Box' && u.props.key)) bad(n, 'hover without a keyed Box')
    if (n.type === 'Button') { const k = n.props.key || n.props.label; if (keys.has(k)) bad(n, 'drawn twice: ' + k); keys.add(k); if (typeof n.props.onPress !== 'function') bad(n, 'onPress'); if (!n.props.label) bad(n, 'no label') }
    if (n.type === 'Client') { if (site === 'Client') bad(n, 'inside itself'); if (!n.props.key || !/^\.\/[\w.-]+\.js$/.test(n.props.module) || (dir && !fs.existsSync(path.join(dir, 'hooks', n.props.module)))) bad(n, 'module ' + n.props.module); const len = JSON.stringify(n.props.props).length; if (len > 100000) bad(n, len + ' characters of props'); if (/null|NaN/.test(JSON.stringify(n.props.props.pts || []))) bad(n, 'a hole in its points') }
    if (n.type === 'Svg') { const s = n.props.source; if (s.length > 131072) bad(n, 'too long'); if (!n.props.alt) bad(n, 'alt'); if (/NaN|undefined|Infinity/.test(s)) bad(n, /.{0,30}(NaN|undefined|Infinity).{0,10}/.exec(s)[0]) }
    if (n.type === 'Link') { const u = n.props.href; if (new URL(u).href !== u || !/^(https:|http:\/\/localhost[:/])/.test(u) || u.includes('@')) bad(n, 'would be drawn as plain text: ' + u) }
    kids(n).forEach((k) => walk(k, [...up, n]))
  }
  walk(tree, []); if (nodes > 20000) throw new Error(nodes + ' elements'); return tree
}
export async function app({ dir, cwd, record, session = 'x', columns = 64, rows = 44, status = null, placement = 'dock', usage = [], env = {}, node = process.execPath }) {
  const hooks = [], timers = [], children = new Set(), log = []; let open = null, tick = 0
  const { register } = await import(pathToFileURL(path.join(dir, 'hooks/register.js')).href + '?v=' + Math.random())
  register((event, m, f) => { hooks.push(f ? { event, m, f } : { event, m: {}, f: m }); return { catch() {} } })
  const raise = (event, e, bottom) => { const chain = hooks.filter((h) => h.event === event && Object.entries(h.m).every(([k, v]) => e[k] === v)), at = async (j, a) => (j < chain.length ? chain[j].f($, a, (x) => at(j + 1, x)) : bottom(a)); return at(0, e) }
  const real = (a) => a.map((x, i) => (i === 0 && x === 'node' ? node : x)), full = { ...process.env, ...env }
  const $ = {
    plugin: { root: dir, name: 'harness-panel' }, state: { cwd, record, session, status },
    session: { id: async () => $.state.session, cwd: async () => $.state.cwd, info: async () => ({ transcriptPath: $.state.record || '', ...($.state.status ? { state: { status: $.state.status } } : {}) }), usage: async () => ({ rateLimits: usage }) },
    fs: { read: async (p) => fs.promises.readFile(p, 'utf8'), exists: async (p) => fs.existsSync(p) },
    process: {
      run: (argv, o = {}) => { if (argv.some((a) => typeof a !== 'string')) throw new Error('argv holds more than text'); log.push(argv); return new Promise((ok, no) => execFile(real(argv)[0], argv.slice(1), { cwd: o.cwd, env: full, timeout: o.timeoutMs, maxBuffer: 2 ** 26 }, (e, stdout, stderr) => (e && typeof e.code !== 'number' ? no(e) : ok({ exitCode: e ? e.code : 0, stdout, stderr })))) },
      async *spawn({ argv, cwd: c }) { log.push(argv); const k = start(real(argv)[0], argv.slice(1), { cwd: c, env: full }), q = []; let wake; const put = (x) => { q.push(x); wake?.() }; children.add(k); k.stdout.setEncoding('utf8').on('data', (t) => put({ stream: 'stdout', text: t })); k.stderr.setEncoding('utf8').on('data', (t) => put({ stream: 'stderr', text: t })); k.on('error', (e) => put({ error: e })); k.on('close', (code) => put({ end: code })); try { for (;;) { while (!q.length) await new Promise((r) => { wake = r }); const x = q.shift(); if (x.error) throw x.error; if ('end' in x) return { code: x.end }; yield x } } finally { k.kill(); children.delete(k) } },
    },
    command: { register: async (c) => { $.command.known = c } },
    clock: { every: (ms, f) => { const t = setInterval(f, ms); timers.push(t); return { cancel: () => clearInterval(t) } }, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
    ui: { invalidate: () => { tick++; self.changed?.() }, view: async (v) => { self.viewed = v; return {} }, open: async (o) => { open = o; self.placement = o.placement || 'dock'; return { isPlaced: true } }, close: async () => raise('ui.close', { id: 'harness', origin: { kind: 'plugin' } }, () => { open = null }), panes: async () => (open ? [{ id: open.id, isPlaced: true, isShown: true }] : []), resolve: () => Object.fromEntries(NAMES.map((t) => [t, (props) => ({ type: t, props })])) },
  }
  const self = {
    $, log, children, redraws: () => tick, isOpen: () => !!open, columns, rows, placement,
    begin: () => raise('session.start', {}, () => ({})), type: () => raise('command.run', { command: 'harness', args: '' }, () => ({})),
    pane: async () => hold(await raise('ui.render', { component: 'Pane', requestId: 'harness', surface: 'desktop', props: { bodyColumns: self.columns, placement: self.placement, scroll: { offset: 0, bodyRows: self.rows } } }, () => ({ type: 'engine', props: {} })), 'Pane', dir),
    message: async (data, element = 'space') => raise('ui.message', { surface: 'desktop', component: 'Pane', requestId: 'harness', element, module: 'hooks/turn.js', data }, () => ({})), fault: async () => raise('ui.fault', { element: 'space', module: 'hooks/turn.js' }, () => ({})), status: async (v) => { $.state.status = v; return raise('session.state', { status: v }, () => ({ status: v })) },
    beside: async (room) => hold(await raise('ui.render', { component: 'BesidePrompt', surface: 'desktop', props: { maxColumns: room } }, () => ({ type: 'engine', props: {} })), 'BesidePrompt'),
    mode: async () => raise('ui.render', { component: 'SessionMode', surface: 'desktop', props: { modes: [] } }, (e) => e.props.modes),
    keys: async (from) => { const out = [], w = (n) => { if (n?.type === 'Button' && String(n.props.key).startsWith(from)) out.push([n.props.key, n.props.label]); kids(n).forEach((k) => typeof k === 'object' && w(k)) }; w(await self.pane()); return out },
    find: async (key) => { const w = (n) => { if (!n || typeof n !== 'object') return null; if ((n.type === 'Button' || n.type === 'Client') && n.props.key === key) return n; for (const k of kids(n)) { const r = w(k); if (r) return r } return null }; return w(await self.pane()) },
    press: async (key) => { const b = await self.find(key); if (!b) { const all = []; const w = (n) => { if (n?.type === 'Button') all.push(n.props.key); kids(n).forEach((k) => typeof k === 'object' && w(k)) }; w(await self.pane()); throw new Error('no button ' + key + ' among ' + all.join(' ')) }; await b.props.onPress({ surface: 'desktop' }) },
    text: async () => { const out = [], w = (n) => { if (typeof n === 'string') out.push(n); else { if (n.props?.label && n.type !== 'Button') out.push(n.props.label); if (n.type === 'Button' && !kids(n).length) out.push('[' + n.props.label + ']'); if (n.type === 'Code') out.push(n.props.source); kids(n).forEach(w) } }; w(await self.pane()); return out.join('\n') },
    until: async (what, ms = 20000) => { const end = Date.now() + ms; for (;;) { const t = await self.text(); if (typeof what === 'function' ? what(t) : t.includes(what)) return t; if (Date.now() > end) throw new Error('never showed ' + what + '\n' + t.slice(0, 1500)); await new Promise((r) => setTimeout(r, 60)) } },
    end: () => { timers.forEach(clearInterval); for (const k of children) k.kill() },
  }
  return self
}
// ---- The same tree as a page. Sizes and colours are guesses at the app's own.
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const CW = 7.4, LH = 20, STEP = { xs: 4, sm: 8, md: 14, lg: 22, xl: 32 }, SIZE = { caption: [11, 15], footnote: [12, 17], body: [13.5, 20], heading: [16, 23], title: [20, 28] }, WEIGHT = { regular: 400, medium: 500, semibold: 600, bold: 700 }
export function html(tree, width, dark = true) {
  const C = dark ? { text: '#e8e7e3', dim: '#9b9a94', bg: '#1f1f1e', success: '#6cbf8a', error: '#ef7a72', warning: '#dfb25c', inactive: '#9b9a94', btn: '#2e2e2c', line: '#3c3c39', pri: '#f0efea', prit: '#1f1f1e', code: '#262624' } : { text: '#262522', dim: '#73726c', bg: '#faf9f5', success: '#3d8b5a', error: '#c4443c', warning: '#9a6b12', inactive: '#73726c', btn: '#efeee9', line: '#d9d8d2', pri: '#262522', prit: '#faf9f5', code: '#f1f0ea' }
  const px = (v, axis) => (typeof v === 'number' ? v * (axis === 'x' ? CW : LH) + 'px' : STEP[v] !== undefined ? STEP[v] + 'px' : v)
  const d = (n, inText, inBtn) => {
    if (typeof n === 'string') return esc(n); const p = n.props, c = kids(n), s = []
    if (n.type === 'Client') return `<div data-client="${esc(p.key)}" style="width:100%;height:100%"></div>`
    if (n.type === 'Box') { if (p.position) s.push('position:' + p.position); for (const [k, ax] of [['top', 'y'], ['bottom', 'y'], ['left', 'x'], ['right', 'x'], ['height', 'y']]) if (p[k] !== undefined) s.push(k + ':' + (typeof p[k] === 'number' ? p[k] * (ax === 'x' ? CW : LH) + 'px' : p[k])); if (p.overflow) s.push('overflow:' + p.overflow); if (p.backgroundColor) s.push('background:' + (C[p.backgroundColor] || p.backgroundColor)); if (p.borderStyle) s.push('border:1px solid ' + (C[p.borderColor] || p.borderColor || C.line), 'border-radius:8px'); s.push('display:' + (p.display || 'flex'), 'box-sizing:border-box', 'flex-direction:' + (p.flexDirection || 'row')); for (const [k, css, ax] of [['columnGap', 'column-gap', 'x'], ['rowGap', 'row-gap', 'y'], ['paddingLeft', 'padding-left', 'x'], ['paddingTop', 'padding-top', 'y'], ['paddingBottom', 'padding-bottom', 'y'], ['width', 'width', 'x'], ['minWidth', 'min-width', 'x']]) if (p[k] !== undefined) s.push(css + ':' + px(p[k], ax)); if (p.padding !== undefined) s.push('padding:' + px(p.padding, 'x')); if (p.paddingX !== undefined) s.push(`padding-inline:${px(p.paddingX, 'x')}`); if (p.paddingY !== undefined) s.push(`padding-block:${px(p.paddingY, 'y')}`); for (const [k, css] of [['flexGrow', 'flex-grow'], ['flexShrink', 'flex-shrink'], ['flexWrap', 'flex-wrap'], ['alignItems', 'align-items'], ['justifyContent', 'justify-content']]) if (p[k] !== undefined) s.push(css + ':' + p[k]); return `<div style="${s.join(';')}">${c.map((k) => d(k, false, inBtn)).join('')}</div>` }
    if (n.type === 'Text') { const [fs_, lh] = SIZE[p.size || 'body']; s.push(`font-size:${fs_}px`, `line-height:${lh}px`, 'color:' + (p.color ? C[p.color] || p.color : p.dimColor ? C.dim : C.text)); if (p.weight) s.push('font-weight:' + WEIGHT[p.weight]); if (p.tabular) s.push('font-variant-numeric:tabular-nums'); s.push(/^truncate/.test(p.wrap || '') ? 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis' : 'white-space:pre-wrap;overflow-wrap:anywhere'); return `<${inText ? 'span' : 'div'} style="${s.join(';')}">${c.map((k) => d(k, true)).join('')}</${inText ? 'span' : 'div'}>` }
    if (n.type === 'Button') { if (c.some((k) => typeof k === 'object')) return `<button data-key="${esc(p.key)}" style="all:unset;cursor:pointer;display:block;width:100%">${c.map((k) => d(k, false, true)).join('')}</button>`; return `<button data-key="${esc(p.key || p.label)}" style="all:unset;cursor:pointer;font-size:12.5px;line-height:18px;padding:3px 10px;border-radius:7px;${p.variant === 'primary' ? `background:${C.pri};color:${C.prit}` : `border:1px solid ${C.line};color:${p.dimColor ? C.dim : C.text}`}">${esc(p.label)}</button>` }
    if (n.type === 'Svg') return `<img alt="${esc(p.alt)}" style="display:block;max-width:100%;${p.width ? `width:${p.width}px;` : ''}${p.height ? `height:${p.height}px` : ''}" src="data:image/svg+xml;base64,${Buffer.from(p.source).toString('base64')}">`
    if (n.type === 'Link') return `<a style="font-size:12px;color:#7fb2f0">${esc(p.label || p.href)}</a>`
    if (n.type === 'Code') return `<pre style="margin:0;padding:8px 10px;background:${C.code};border-radius:6px;font:11.5px/16px DejaVu Sans Mono;color:${C.text};white-space:pre-wrap;overflow-wrap:anywhere">${p.format === 'diff' ? p.source.split('\n').filter((l) => !/^@@/.test(l)).map((l) => `<span style="color:${l[0] === '+' ? C.success : l[0] === '-' ? C.error : C.text}">${esc(l)}</span>`).join('\n') : esc(p.source)}</pre>`
    return ''
  }
  if (width === 0) return d(tree)
  return `<!doctype html><meta charset="utf-8"><body style="margin:0;background:${C.bg};font-family:Inter,sans-serif;width:${width}px">${d(tree)}</body>`
}
