// The few things that are drawn. Every colour here has to hold on a light and on a dark window, because a picture can't ask
// which one it is on. Nothing moves without a reason: a dot breathes while its mind is at work, a bar grows by what was added.
const INK = { success: '#4fa36c', error: '#e0635c', warning: '#d9a441', inactive: '#8c8b86', you: '#5f9fe0', write: '#d9a441', plain: '#8c8b86', faint: 'rgba(140,139,134,.26)' }
const STILL = '@media (prefers-reduced-motion:reduce){*{animation:none!important}}'
const svg = (w, h, body, style = '', more = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ${more}>${style ? `<style>${style}${STILL}</style>` : ''}${body}</svg>`
export const dot = (color, alive) => svg(10, 10, `<circle cx="5" cy="5" r="3.5" fill="${INK[color] || INK.plain}"${alive ? ' class="a"' : ''}/>`, alive ? '.a{animation:b 1.8s ease-in-out infinite}@keyframes b{50%{opacity:.35}}' : '')
// Someone who waits, ready, is there but not filled.
export const ring = (color) => svg(10, 10, `<circle cx="5" cy="5" r="3" fill="none" stroke="${INK[color] || INK.plain}" stroke-width="1.4"/>`)
export const mark = (color) => (color === 'success' ? svg(14, 14, `<path d="M2.5 7.6 5.7 10.6 11.6 3.8" fill="none" stroke="${INK.success}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`) : color === 'error' ? svg(14, 14, `<path d="M3.4 3.4 10.6 10.6M10.6 3.4 3.4 10.6" stroke="${INK.error}" stroke-width="1.9" stroke-linecap="round"/>`) : color === 'warning' ? svg(14, 14, `<path d="M7 2.4V8.2" stroke="${INK.warning}" stroke-width="2" stroke-linecap="round"/><circle cx="7" cy="11.4" r="1.2" fill="${INK.warning}"/>`) : svg(14, 14, `<path d="M3.4 7H10.6" stroke="${INK.plain}" stroke-width="1.7" stroke-linecap="round"/>`))
export const arrow = (open) => svg(10, 10, `<path d="${open ? 'M2 3.6 5 6.8 8 3.6' : 'M3.6 2 6.8 5 3.6 8'}" fill="none" stroke="${INK.plain}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`)
// Which way something was told: there, or back as an answer. A sheet: two met in a file, in full where both changed it.
export const way = (there) => svg(12, 12, `<path d="${there ? 'M2.5 2.2 10 6 2.5 9.8 4.4 6Z' : 'M9.5 2.2 2 6 9.5 9.8 7.6 6Z'}" fill="${there ? '#c4c1b6' : INK.plain}"/>`)
export const paper = (both) => svg(12, 12, `<path d="M2.4 1.2H7L9.6 3.8V10.8H2.4Z" fill="${both ? 'rgba(217,164,65,.35)' : 'none'}" stroke="${INK.warning}" stroke-width="1.2" stroke-linejoin="round"/>`)
export const rule = () => svg(4000, 1, `<rect width="4000" height="1" fill="${INK.faint}"/>`, '', 'preserveAspectRatio="none" viewBox="0 0 4000 1"')
// A limit: how much is used, where it should end, and by how much it grew since it was last drawn.
export function bar(percent, target, was, wide = 4000) {
  const x = (v) => (Math.max(0, Math.min(100, v)) * 10).toFixed(1), high = target !== null && percent >= target
  return svg(wide, 6, `<rect y="1" width="1000" height="4" fill="${INK.faint}"/><rect y="1" height="4" width="${x(percent)}" fill="${high ? INK.error : INK.plain}"${was !== null && was < percent ? ' class="g"' : ''}/>${target === null ? '' : `<rect x="${x(target)}" width="3" height="6" fill="${INK.plain}"/>`}`, was !== null && was < percent ? `.g{animation:g .7s ease-out}@keyframes g{from{width:${x(was)}px}}` : '', 'preserveAspectRatio="none" viewBox="0 0 1000 6"')
}
// Steps over time: how many in each stretch, and how many of them failed.
export function steps(rows, from, to, count, h = 30) {
  const good = new Array(count).fill(0), bad = new Array(count).fill(0), each = (to - from) / count || 1
  for (const r of rows) { const i = Math.min(count - 1, Math.floor((r[0] - from) / each)); if (i < 0) continue; if (r[2] !== 'you' && (r[2] !== 'says' || r[4])) (r[4] ? bad : good)[i] += 1 }
  return bars(good, bad, h)
}
export function bars(good, bad, h = 30) {
  const top = Math.max(4, ...good.map((g, i) => g + bad[i])), w = 1000 / good.length, y = (n) => (n / top) * (h - 2)
  return svg(4000, h, good.map((g, i) => { const a = y(g), b = y(bad[i]), l = (i * w + w * 0.14).toFixed(2), wide = (w * 0.72).toFixed(2); return (g ? `<rect x="${l}" y="${(h - 1 - a).toFixed(2)}" width="${wide}" height="${a.toFixed(2)}" fill="${INK.plain}"/>` : '') + (bad[i] ? `<rect x="${l}" y="${(h - 1 - a - b).toFixed(2)}" width="${wide}" height="${b.toFixed(2)}" fill="${INK.error}"/>` : '') }).join('') + `<rect y="${h - 1}" width="1000" height="1" fill="${INK.faint}"/>`, '', `preserveAspectRatio="none" viewBox="0 0 1000 ${h}"`)
}
