// Times, amounts and the few sentences the panel says about everything at once.
const two = (n) => String(n).padStart(2, '0')
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// The zone comes from the computer the chat runs on, because the place this code runs in may not know it.
export const clock = (ms, zone, now) => {
  const d = new Date(ms + zone * 6e4), h = d.getUTCHours(), t = (h % 12 || 12) + ':' + two(d.getUTCMinutes()) + (h < 12 ? ' AM' : ' PM')
  return now === undefined || new Date(now + zone * 6e4).toISOString().slice(0, 10) === d.toISOString().slice(0, 10) ? t : DAYS[d.getUTCDay()] + ' ' + t
}
export const span = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' s'; const m = Math.round(s / 60); return m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : Math.round(m / 1440) + ' days' }
export const ago = (ms) => (ms < 5000 ? 'just now' : span(ms) + ' ago')
export const many = (n, one, more = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : more)
export const short = (n) => (n < 1000 ? String(Math.round(n)) : n < 1e6 ? (n < 1e4 ? (n / 1000).toFixed(1).replace(/\.0$/, '') : Math.round(n / 1000)) + 'k' : (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M')
export const LEVEL = { low: 'low', medium: 'medium', high: 'high', xhigh: 'extra high', max: 'maximum' }
export const CHECK = { works: 'success', quiet: 'inactive', off: 'warning', look: 'warning', wrong: 'error' }

// Within one window the used part only ever grows, so of several readings of it the highest is the newest. One whose window
// is over says nothing about now.
export function limit(readings, now) {
  const live = readings.filter((r) => r && r.percent !== null && (!r.resets || r.resets > now)), last = Math.max(0, ...live.map((r) => r.resets || 0))
  const same = live.filter((r) => !r.resets || !last || Math.abs(r.resets - last) < 6e5).sort((a, b) => b.percent - a.percent)
  return same.length ? { ...same[0], resets: last || null } : readings.length ? { over: true } : null
}
// How everything stands, in one word for the colour and one sentence for the person. At work is only who has a step running
// or an answer on its way; everything else is rest, and rest is no fault.
export function standing(s, now, zone) {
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
export const verdict = (p) => (!p ? null : p.failed ? { color: 'warning', say: 'The check could not run.' } : { fine: { color: 'success', say: 'Yes, it works.' }, partly: { color: 'warning', say: 'Yes, with parts switched off or in need of a look.' }, wrong: { color: 'error', say: 'Not fully.' }, deaf: { color: 'error', say: 'No, it does not hear everything.' }, off: { color: 'error', say: 'No, it is not connected to this project.' } }[p.verdict] || { color: 'warning', say: String(p.verdict) })
