// What the panel shows. It gets facts and hands back a drawing; it knows nothing by itself and makes nothing up. Whatever
// the person picks, in the space or in a list (a mind, a message, a step), decides what everything shows, and one button
// leads back to the whole.
import { arrow, bar, bars, dot, mark, paper, ring, rule, steps as chart, way } from './art.js'
import { common, isStep, keyOf, spell, until } from './space.js'

import { ago, CHECK, clock, LEVEL, limit, many, short, span, standing, verdict } from './words.js'

const PAGE = 30, LINES = 22
const RANK = ['wrong', 'off', 'look', 'quiet', 'works']
const STATE = { work: 'At work', rest: 'Primed, waits for work', done: 'Finished', gone: 'Stopped without an answer', bank: 'In the bank' }

// el: the elements of the place it is drawn in. m: the facts. act: what the buttons do.
export function draw(el, m, act) {
  const { Box, Text, Button, Svg, Link, Code, Client } = el, s = m.scene, now = m.now
  const say = (t, o = {}) => Text({ ...o, children: [String(t)] }), dim = (t, o = {}) => say(t, { dimColor: true, ...o }), head = (t) => say(t, { weight: 'semibold' })
  const col = (children, o = {}) => Box({ flexDirection: 'column', ...o, children: children.filter(Boolean) }), line = (children, o = {}) => Box({ flexDirection: 'row', alignItems: 'center', columnGap: 'sm', ...o, children: children.filter(Boolean) })
  const pic = (source, alt, width, height) => Svg({ source, alt, width, height }), wide = (source, alt, height) => Svg({ source, alt, height }), hair = () => wide(rule(), 'line', 1)
  const icon = (color, alive, alt) => pic(dot(color, alive), alt || 'dot', 10, 10), button = (key, label, onPress, o = {}) => Button({ key, label, onPress, ...o })
  const grow = (children) => Box({ flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0, children: children.filter(Boolean) })
  // A row that can be pressed anywhere on it. What it is stands left, when it was stands right.
  const row = (key, o) => Box({ key: 'row-' + key, flexDirection: 'column', alignItems: 'stretch', ...(o.indent ? { paddingLeft: o.indent * 2 } : {}), children: [Button({ key, label: o.name || o.text, plain: true, onPress: o.press, children: [Box({ flexDirection: 'row', width: '100%', columnGap: 'sm', alignItems: o.sub ? 'flex-start' : 'center', children: [
    ...(o.icon ? [Box({ flexShrink: 0, ...(o.sub ? { paddingTop: 0.25 } : {}), children: [o.icon] })] : []),
    grow([say(o.text, { wrap: o.whole ? 'wrap' : 'truncate-end', ...(o.strong ? { weight: 'semibold' } : {}), ...(o.color ? { color: o.color } : {}), hover: { underline: true } }), o.sub && dim(o.sub, { wrap: o.subWhole ? 'wrap' : 'truncate-end', size: 'footnote' })]),
    ...(o.right ? [Box({ flexShrink: 0, children: [dim(o.right, { size: 'footnote', tabular: true })] })] : []),
    ...(o.open === undefined ? [] : [Box({ flexShrink: 0, children: [pic(arrow(o.open), o.open ? 'open' : 'closed', 10, 10)] })]),
  ] })] })] })
  const fold = (id) => m.open.has(id), more = (key, label, press) => Box({ flexDirection: 'row', children: [button(key, label, press, { dimColor: true })] })
  const at = (t) => clock(t, s.zone, now), notice = () => m.notice && line([pic(mark(m.notice.ok ? 'success' : 'error'), m.notice.ok ? 'done' : 'failed', 14, 14), grow([say(m.notice.text, { wrap: 'wrap' })])], { alignItems: 'flex-start' })

  if (!s) return col([say('Harness', { size: 'title', weight: 'semibold' }), m.failed ? say(m.failed, { wrap: 'wrap' }) : dim('Reading this chat…'), m.failed && more('again', 'Try again', act.again)], { rowGap: 'sm', padding: 'md' })
  const h = s.harness, st = standing(s, now, s.zone), title = h?.name || h?.project || s.folder, lead = m.facts.lead, people = m.facts.minds, byId = m.facts.by, cut = s.stretches[m.at] || null, newest = m.at >= s.stretches.length - 1
  const here = (r) => (r ? [{ ...r, resets: r.resets ? r.resets - (h?.off || 0) : null }] : []), five = h || m.app.five ? limit([...here(m.app.five), ...(h?.five || [])], now) : null, week = h || m.app.week ? limit([...here(m.app.week), ...(h?.week || [])], now) : null
  if (m.placement === 'widget') return col([line([icon(st.color, st.busy > 0), say(st.say, { wrap: 'truncate-end' })]), dim([five?.percent !== undefined && Math.round(five.percent) + '% of five hours', week?.percent !== undefined && Math.round(week.percent) + '% of the week'].filter(Boolean).join(', ') || title, { size: 'footnote' })], { padding: 'sm' })

  // ---- The top, always in view: what this is and how it stands
  const big = m.columns >= 104, full = m.placement === 'full'
  const top = col([
    line([grow([say(title, { size: 'title', weight: 'semibold', wrap: 'truncate-end' })]), !full && m.placement !== 'inline' && Box({ flexShrink: 0, children: [button('full', 'Full window', act.full)] })], { justifyContent: 'space-between' }),
    line([Box({ flexShrink: 0, paddingTop: 0.25, children: [icon(st.color, st.busy > 0, st.busy ? 'at work' : 'at rest')] }), grow([say(st.say, { wrap: 'wrap' }), st.more && dim(st.more, { wrap: 'wrap' }), s.copy && dim('This is a separate working copy. What you see belongs to its main project.', { wrap: 'wrap' })])], { alignItems: 'flex-start' }),
    m.failed && say(m.failed, { color: 'error', wrap: 'wrap' }), notice(),
  ], { rowGap: 'xs' })
  if (m.placement === 'inline') return col([top], { paddingX: 'md', paddingY: 'xs' })

  // ---- The space
  const inner = m.columns - 4, columns = big ? Math.floor(inner * 0.58) : inner, rows = big ? Math.max(20, Math.min(full ? 60 : 40, m.rows - 11, (columns * 1.02) / m.cell)) : Math.max(16, Math.min((columns * 0.92) / m.cell, m.rows * 0.62)), sight = m.stage(columns, rows), seen = cut ? people.filter((x) => x.first >= cut.from && x.first < cut.to) : [], p_ = m.pick
  const about = !cut ? null : [spell({ from: cut.from, to: newest && st.busy ? now : cut.to }, s.zone, now), many(seen.length, 'mind'), s.reading && !newest ? null : many(cut.steps, 'step')].filter(Boolean).join(', ')
  const key = (pic_, t) => line([pic_, dim(t, { size: 'caption' })], { columnGap: 0.75, flexShrink: 0 })
  const stage = sight && col([
    Box({ position: 'relative', flexDirection: 'column', children: [Svg({ source: sight.svg, alt: 'The space of this chat: ' + about + '. Everything in it is also in the lists below.' }), ...(m.turnable && Client ? [Box({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, children: [Client({ key: 'space', module: './turn.js', props: sight.props, width: '100%', height: '100%' })] })] : [])] }),
    line([grow([dim(about, { size: 'footnote', wrap: 'wrap' }), s.reading && dim('Still counting the older part, ' + many(s.reading.left, 'record') + ' to go.', { size: 'caption', wrap: 'wrap' })]), ...(m.bare ? [button('left', '‹', act.turn(-0.5)), button('right', '›', act.turn(0.5))] : []), button('minus', '−', act.zoom(1 / 1.5)), button('plus', '+', act.zoom(1.5)), button('whole', 'Whole view', act.whole)], { columnGap: 'xs' }),
    line([key(icon('success', false, 'green'), 'at work'), key(pic(ring('success'), 'ring', 10, 10), 'primed'), key(icon('plain', false, 'grey'), 'finished'), key(icon('error', false, 'red'), 'failed or stopped'), key(icon('you', false, 'blue'), 'your message'), key(pic(way(true, 'task'), 'arrow', 12, 12), 'handed over'), key(pic(paper(true), 'sheet', 12, 12), 'both changed a file at once')], { columnGap: 'md', rowGap: 'xs', flexWrap: 'wrap' }),
    !m.bare && dim('Newer is higher up. Drag to turn it, press a mind, a thread or an arrow on it to follow it.', { size: 'caption', wrap: 'wrap' }),
  ], { rowGap: 'xs' })

  // ---- Is it working?
  const p = s.proof, v = verdict(p), checks = p && !p.failed ? [...p.checks].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state)) : [], amiss = checks.filter((c) => c.state === 'wrong')
  const checked = h && col([
    row('checks', { text: 'Is it working?', name: 'Is it working', strong: true, icon: pic(mark(v ? v.color : 'inactive'), v ? v.say : 'not checked yet', 14, 14), subWhole: true, sub: !p ? 'The first check is running…' : p.failed ? v.say + ' ' + p.failed : v.say + (amiss.length ? ' ' + amiss[0].line + (amiss.length > 1 ? ' And ' + many(amiss.length - 1, 'more finding') + '.' : '') : ' ' + checks.filter((c) => c.state === 'works').length + ' of ' + checks.length + ' checks found it working.'), press: act.fold('checks'), open: fold('checks') }),
    fold('checks') && col([
      ...checks.map((c) => col([row('check-' + c.id, { text: c.title, icon: pic(mark(CHECK[c.state]), c.state, 14, 14), right: c.at ? at(c.at) : null, press: act.fold('check-' + c.id), ...(c.more.length ? { open: fold('check-' + c.id) } : {}) }), Box({ flexDirection: 'column', paddingLeft: 3, children: [dim(c.line, { wrap: 'wrap', size: 'footnote' }), ...(fold('check-' + c.id) ? c.more.map((x) => say(x, { wrap: 'wrap', size: 'footnote' })) : [])] })])),
      p && !p.failed && dim('Read at ' + at(p.at) + ' from the app’s own records, not from what the harness says about itself.', { wrap: 'wrap', size: 'footnote' }), Box({ flexDirection: 'row', children: [button('check-now', m.checking ? 'Checking…' : 'Check again', act.check)] }),
    ], { rowGap: 'sm', paddingLeft: 'md', paddingTop: 'sm' }),
  ])

  // ---- The numbers
  const own = people.filter((x) => !x.elsewhere), done = (s.lead?.steps || 0) + own.reduce((a, x) => a + (x.steps || 0), 0), failed = (s.lead?.bad || 0) + own.reduce((a, x) => a + (x.failed || 0), 0), hour = s.minutes && s.minutes[0].some((n, i) => n || s.minutes[1][i])
  const figure = (n, t, color) => col([say(n, { size: 'title', weight: 'semibold', tabular: true, ...(color ? { color } : {}) }), dim(t, { size: 'caption', wrap: 'wrap' })], { flexGrow: 1, flexShrink: 1, minWidth: 9 })
  const numbers = col([
    Box({ flexDirection: 'row', columnGap: 'md', rowGap: 'sm', flexWrap: 'wrap', children: [figure(st.busy, 'at work now'), ...(h ? [figure(h.score ?? '–', h.score === null ? 'no score yet' : 'score, of 1,000')] : []), figure(own.length.toLocaleString('en-US'), own.length === 1 ? 'mind so far' : 'minds so far'), figure(done.toLocaleString('en-US'), done === 1 ? 'step taken' : 'steps taken'), figure(failed.toLocaleString('en-US'), failed === 1 ? 'step failed' : 'steps failed')] }),
    hour && col([wide(bars(s.minutes[0], s.minutes[1]), 'Steps in each minute of the last hour, failed ones in red', 30), line([dim('an hour ago', { size: 'caption' }), dim('now', { size: 'caption' })], { justifyContent: 'space-between' })]),
    s.first && dim(s.reading ? 'The older part of this chat is still being counted, so the sums keep growing.' : 'All of this chat, since ' + at(s.first) + '.', { size: 'caption', wrap: 'wrap' }),
    h && h.why && row('score', { text: 'Why the score is ' + h.score, ...(fold('score') ? {} : { sub: h.why }), press: act.fold('score'), open: fold('score') }),
    h && h.why && fold('score') && col([say(h.why, { wrap: 'wrap' }), h.next && say('Next: ' + h.next, { wrap: 'wrap' }), h.waits !== null && dim('A second reader still has to confirm ' + h.waits + '.', { wrap: 'wrap' }), h.scoredAt && dim('Reviewed at ' + at(h.scoredAt) + '.', { size: 'footnote' })], { paddingLeft: 'md' }),
    h && h.waiting > 0 && dim(many(h.waiting, 'message') + ' of yours ' + (h.waiting === 1 ? 'waits' : 'wait') + ' for a review.', { wrap: 'wrap' }),
  ], { rowGap: 'sm' })

  // ---- Both limits of the account
  const pace = /Too fast: go down to (\d+)%/.exec(h?.pace || '')?.[1], room = /Room for ([\d.]+) times/.exec(h?.pace || '')?.[1]
  const meter = (name, l, target, tail) => col([
    line([dim(name), say(l?.percent === undefined ? '–' : Math.round(l.percent) + '%', { weight: 'semibold', tabular: true })], { justifyContent: 'space-between' }),
    l?.percent === undefined ? null : wide(bar(l.percent, target, m.was[name] ?? null), Math.round(l.percent) + '% used, ' + name, 6),
    dim(!l ? 'No reading yet. It comes with the next answer in this chat.' : l.over ? 'It has started again. The next answer brings the new number.' : [l.resets && 'Starts again ' + (l.resets - now > 864e5 ? '' : 'at ') + at(l.resets), target !== null && 'goal ' + target + '%'].filter(Boolean).join(', ') + '.', { size: 'footnote', wrap: 'wrap' }),
    tail && dim(tail, { size: 'footnote', wrap: 'wrap' }),
  ], { rowGap: 'xs', flexGrow: 1, flexShrink: 1, minWidth: 22 })
  m.drawn['This 5-hour window'] = five?.percent; m.drawn['This week'] = week?.percent
  const limits = col([head('Usage'), Box({ flexDirection: 'row', columnGap: 'lg', rowGap: 'sm', flexWrap: 'wrap', children: [meter('This 5-hour window', five, h?.target ?? null, five?.percent === undefined ? null : pace ? 'Too fast for the goal: ' + pace + '% of this pace would fit.' : room ? 'There is room for ' + room + ' times this pace.' : null), meter('This week', week, null, null)] })], { rowGap: 'sm' })

  // ---- Who is at work, and on what
  const active = (x) => x.state === 'work', since = (x) => (x.last ? ago(now - x.last) : null)
  const person = (x, indent) => row('mind-' + x.id, { text: x.name + (x.task && x.task !== x.name && !String(x.task).startsWith(x.called || x.name) ? ': ' + x.task : ''), name: x.name, indent, strong: active(x) || p_?.who === x.id, icon: x.state === 'rest' ? pic(ring('success'), 'primed', 10, 10) : icon(active(x) ? (x.trouble ? 'warning' : 'success') : x.state === 'gone' ? 'error' : 'plain', active(x), STATE[x.state]), sub: x.trouble || (active(x) ? x.now : x.state === 'rest' ? 'Primed' + (x.now ? ', last: ' + x.now : '') : null), right: active(x) || x.state === 'rest' ? since(x) : x.first ? at(x.first) : since(x), press: act.pick(x.id, null) })
  const family = (rows, x, depth = 0) => [person(x, depth), ...rows.filter((y) => y.parent === x.id).flatMap((y) => family(rows, y, depth + 1))]
  const tree = (rows) => { const ids = new Set(rows.map((x) => x.id)); return rows.filter((x) => !x.parent || !ids.has(x.parent)).flatMap((x) => family(rows, x)) }
  const up = people.filter((x) => active(x)), ids = new Set(up.map((x) => x.id)); for (const x of up) for (let y = byId.get(x.parent); y && !ids.has(y.id); y = byId.get(y.parent)) ids.add(y.id)
  const rest = people.filter((x) => x.state === 'rest' && !ids.has(x.id)), over = seen.filter((x) => (x.state === 'done' || x.state === 'gone') && !ids.has(x.id)).sort((a, b) => b.last - a.last), bank = people.filter((x) => x.state === 'bank'), group = (id, name, rows) => rows.length > 0 && col([row(id, { text: name, right: rows.length.toLocaleString('en-US'), press: act.fold(id), open: fold(id) }), ...(fold(id) ? rows.slice(0, m.long.has(id) ? 500 : 12).map((x) => person(x, 1)) : []), fold(id) && rows.length > 12 && !m.long.has(id) && more('long-' + id, 'Show ' + (rows.length > 500 ? 'the newest 500 of ' : 'all ') + rows.length.toLocaleString('en-US'), act.long(id))])
  const L = s.lead, crowd = col([
    head(newest ? 'Who is at work' : 'Who worked then'),
    newest && L && row('mind-lead', { text: 'Tier 1: this chat', name: 'Tier 1', strong: L.state === 'work', icon: icon(L.state === 'work' ? 'success' : L.state === 'wait' ? 'warning' : 'plain', L.state === 'work', L.state === 'work' ? 'at work' : 'at rest'), sub: L.failed || (L.state === 'work' ? L.now : L.state === 'wait' ? 'Waits for you' : L.says ? 'At rest. Last answer: ' + L.says : 'At rest'), right: L.last ? ago(now - L.last) : null, press: act.pick('lead', null) }),
    ...(newest ? tree(people.filter((x) => ids.has(x.id))) : []), newest && !up.length && dim('Nobody else is at work right now.'),
    newest && group('rest', 'Primed', rest), group('over', newest ? 'Finished in this stretch' : 'Finished then', over), newest && group('bank', 'In the bank' + (h?.bank.places ? ', of ' + h.bank.places + ' places' : ''), bank),
  ], { rowGap: 'xs' })

  // ---- What you wrote. Each message leads to what was done after it.
  const mine = lead.map((r, i) => [r, i]).filter(([r]) => r[2] === 'you'), tally = (i) => { const part = lead.slice(i + 1, until(lead, i)).filter(isStep), bad = part.filter((r) => r[4]).length; return (part.length ? many(part.length, 'step') : 'no step after it') + (bad ? ', ' + bad + ' failed' : '') }, inside = mine.filter(([r]) => cut && r[0] >= cut.from && r[0] < cut.to), listed = m.long.has('mine') ? mine.slice(-200) : inside.slice(-5)
  const wrote = mine.length > 0 && col([head('Your messages'), ...[...listed].reverse().map(([r, i]) => row('said-' + keyOf(r), { text: r[3], strong: p_?.who === 'lead' && p_.from === keyOf(r), icon: icon('you', false, 'you'), sub: tally(i), right: at(r[0]), press: act.pick('lead', keyOf(r)) })), !listed.length && dim('None in this stretch.'), mine.length > listed.length && !m.long.has('mine') && more('long-mine', 'Show all ' + mine.length + ' of this chat', act.long('mine'))], { rowGap: 'xs' })
  // ---- The whole chat, stretch by stretch
  const most = Math.max(1, ...s.stretches.map((x) => x.steps)), days = s.stretches.length > 1 && col([
    row('days', { text: 'The whole chat', strong: true, sub: many(s.stretches.length, 'stretch', 'stretches') + ' of work since ' + at(s.stretches[0].from), press: act.fold('days'), open: fold('days') }),
    ...(fold('days') ? s.stretches.map((x, i) => [x, i]).reverse().slice(0, m.long.has('days') ? 200 : 12).map(([x, i]) => { const n = people.filter((y) => y.first >= x.from && y.first < x.to).length; return row('stretch-' + i, { text: spell(x, s.zone, now) + (i === s.stretches.length - 1 ? ', the newest' : ''), indent: 1, strong: i === m.at, icon: pic(bar((x.steps / most) * 100, null, null, 44), Math.round((x.steps / most) * 100) + '% of the busiest', 44, 6), right: many(n, 'mind') + (s.reading ? '' : ', ' + many(x.steps, 'step')), press: act.stretch(i) }) }) : []), fold('days') && s.stretches.length > 12 && !m.long.has('days') && more('long-days', 'Show all ' + s.stretches.length, act.long('days')),
  ], { rowGap: 'xs' })

  // ---- What the harness stepped in for
  const kinds = p && !p.failed ? p.kinds || [] : [], total = kinds.reduce((a, k) => a + k.n, 0)
  const stepped = kinds.length > 0 && col([
    row('stepped', { text: 'What the harness stopped', strong: true, sub: many(total, 'time') + ' in the last ' + p.hours + ' hours, last: ' + kinds[0].what.toLowerCase(), press: act.fold('stepped'), open: fold('stepped') }),
    ...(fold('stepped') ? [...kinds.map((k, i) => row('kind-' + i, { text: k.what, indent: 1, right: (k.n > 1 ? k.n + ' times, ' : '') + (k.at ? at(k.at) : ''), press: act.fold('kind-' + i), ...(p.refused.some((r) => r.what === k.what) ? { open: fold('kind-' + i) } : {}) })).flatMap((r, i) => [r, ...(fold('kind-' + i) ? p.refused.filter((x) => x.what === kinds[i].what).slice(0, 8).map((x) => Box({ flexDirection: 'column', paddingLeft: 4, children: [dim(x.who + ', ' + at(x.at), { size: 'footnote' }), say(x.why, { size: 'footnote', wrap: 'wrap' })] })) : [])])] : []),
  ], { rowGap: 'xs' })

  // ---- What the person can do
  const can = h && !h.silent ? h.can || [] : [], places = (kind, name, t) => t && t.slots !== null && line([grow([say(name), dim(people.filter((x) => active(x) && x.tier === (kind === 'manager' ? 2 : 3)).length + ' at work' + (t.primed ? ', ' + t.primed + ' primed' : ''), { size: 'footnote' })]), button('fewer-' + kind, '−', act.places(kind, t.slots - 1)), say(many(t.slots, 'place'), { tabular: true }), button('more-' + kind, '+', act.places(kind, t.slots + 1))])
  const hands = (can.includes('slots') || can.includes('off')) && col([
    head('Controls'), can.includes('slots') && places('manager', 'Tier 2', h.two), can.includes('slots') && places('worker', 'Tier 3', h.three),
    can.includes('off') && (h.stopped ? Box({ flexDirection: 'row', children: [button('go', 'Let everybody go on', act.go, { variant: 'primary' })] }) : m.armed ? col([say('Everybody finishes the step they are in and is saved. Nobody starts again until you let them.', { wrap: 'wrap' }), line([button('stop-now', 'Yes, stop everybody', act.stop, { variant: 'primary' }), button('stop-no', 'No, go on', act.arm(false))])], { rowGap: 'xs' }) : Box({ flexDirection: 'row', children: [button('stop', 'Stop everybody', act.arm(true))] })),
    m.busy && dim('The harness is doing it…'),
  ], { rowGap: 'sm' })

  // ---- The details of whatever was picked
  const steps = (id, list, first) => { const most = m.long.has('steps') ? 600 : PAGE, color = (r) => (r[4] ? 'error' : r[2] === 'you' ? 'you' : r[2] === 'write' ? 'write' : 'plain'), running = (r) => r[1] === null && now - r[0] < 36e5 && (id === 'lead' ? L.state === 'work' : byId.get(id)?.state === 'work'), took = (r) => (r[1] !== null && r[1] - r[0] > 2000 ? span(r[1] - r[0]) + ', ' : running(r) ? 'running, ' : '')
    // The same step several times in a row is one line that says how often and how it ended.
    const runs = []; for (const r of list) { const z = runs.at(-1); if (z && z[0][3] === r[3] && z[0][2] === r[2] && !['you', 'says'].includes(r[2]) && keyOf(r) !== first) z.push(r); else runs.push([r]) }
    const one = (r, inner) => { const k = keyOf(r), open = m.content?.key === id + '|' + k; return [row('step-' + k, { text: inner ? r[8] || r[3] : r[3], indent: inner ? 1 : 0, strong: r[2] === 'you' || open || k === first, whole: open || k === first, ...(r[4] ? { color: 'error' } : {}), icon: icon(color(r), running(r), r[4] ? 'failed' : r[2]), ...(!inner && r[8] ? { sub: r[8] } : {}), right: took(r) + at(r[0]), press: act.step(id, k) }), open && content()].filter(Boolean) }
    return [...runs.slice(0, most).flatMap((g) => { if (g.length === 1) return one(g[0]); const k = 'same-' + keyOf(g.at(-1)), bad = g.filter((r) => r[4]).length, a = Math.min(g[0][0], g.at(-1)[0]), b = Math.max(g[0][0], g.at(-1)[0]), last_ = g.find((r) => r[0] === b), held = g.some((r) => m.content?.key === id + '|' + keyOf(r)); return [row(k, { text: g[0][3], icon: icon(bad === g.length ? 'error' : color(last_[4] ? [0, 0, g[0][2], '', 0] : last_), running(last_), 'steps'), sub: g.length + ' times, ' + (bad ? bad + ' failed' : 'none failed') + (last_[8] ? '. Last: ' + last_[8] : ''), right: at(a) + (b - a > 6e4 ? ' to ' + at(b) : ''), press: act.fold(k), open: fold(k) || held }), ...(fold(k) || held ? g.slice(0, 40).flatMap((r) => one(r, true)) : [])] }), runs.length > most && more('long-steps', 'Show ' + (list.length > 600 ? 'the first 600 of ' + list.length.toLocaleString('en-US') : 'all ' + list.length), act.long('steps'))] }
  const content = () => { const d = m.content; if (!d.parts && !d.failed) return Box({ paddingLeft: 3, children: [dim('Reading it…')] }); if (d.failed) return say(d.failed, { wrap: 'wrap' })
    return col([d.file && dim(d.file, { wrap: 'wrap', size: 'footnote' }), ...d.parts.flatMap((q, n) => { const ls = q.text.split('\n'), cut = !m.long.has('text') && ls.length > LINES; return [dim(q.title, { size: 'footnote' }), q.look === 'text' ? say(cut ? ls.slice(0, LINES).join('\n') : q.text, { wrap: 'wrap' }) : Code({ source: cut ? ls.slice(0, LINES).join('\n') : q.text, ...(q.look === 'diff' ? { format: 'diff' } : {}), wrap: 'wrap' }), (cut || q.more > 0) && dim(cut ? many(ls.length - LINES, 'more line') : q.more.toLocaleString('en-US') + ' more characters are in the record.', { size: 'footnote' }), cut && more('text-' + n, 'Show all of it', act.long('text'))].filter(Boolean) }), !d.parts.length && dim('Nothing more was written down about it.')], { rowGap: 'xs', paddingLeft: 3, paddingBottom: 'sm' }) }
  const fact = ([a, b]) => line([dim(a), b && say(b, { tabular: true, wrap: 'truncate-end' })], { justifyContent: 'space-between' })
  const details = (pick) => {
    const id = pick.who, x = byId.get(id)
    const nameOf = (i) => (i === 'lead' ? 'Tier 1' : byId.get(i)?.name || 'A mind'), side = (i) => { const x = byId.get(i); return i === 'lead' ? row('to-lead', { text: 'Tier 1', strong: true, icon: icon(L?.state === 'work' ? 'success' : 'plain', L?.state === 'work', 'tier 1'), sub: 'This chat itself', press: act.pick('lead', null) }) : x ? row('to-' + i, { text: x.name, strong: true, icon: icon(active(x) ? 'success' : x.state === 'gone' ? 'error' : 'plain', active(x), STATE[x.state]), sub: 'Tier ' + x.tier + (x.task ? '. ' + x.task : ''), press: act.pick(i, null) }) : null }, both = (a, b) => col([side(a), side(b)], { rowGap: 'xs' })
    // Two who told each other something: every hand-off, message and answer in order, and what became of it.
    if (id.startsWith('k:')) {
      const l = m.facts.links.get(id.slice(2)); if (!l) return col([dim('Nothing is known between these two.')])
      const rowsOf = (who) => (who === 'lead' ? lead : m.steps.get(who)), got = (who) => (m.facts.of.get(who) || []).flatMap((k) => m.facts.links.get(k).list).filter((t) => t.to === who).map((t) => t.t).concat(who === 'lead' ? mine.map(([r]) => r[0]) : []).sort((a, b) => a - b)
      const after = (t) => { const rows = rowsOf(t.to); if (!rows) return null; const end = got(t.to).find((x) => x > t.t + 1) ?? Infinity, part = rows.filter((r) => r[0] >= t.t && r[0] < end && isStep(r)), wrote_ = [...new Set(part.filter((r) => r[2] === 'write' && !r[4]).map((r) => r[3].replace(/^(?:Wrote|Changed) /, '')))]; return { part, wrote: wrote_, say: part.length ? nameOf(t.to) + ' then took ' + many(part.length, 'step') + (part.some((r) => r[4]) ? ', ' + part.filter((r) => r[4]).length + ' failed' : '') + (wrote_.length ? ', and changed ' + (wrote_.length > 2 ? many(wrote_.length, 'file') : wrote_.join(' and ')) : '') + '.' : 'Nothing was done after it' + (t.kind === 'answer' ? ' yet.' : '.') } }
      return col([
        col([say('What these two told each other', { size: 'heading', weight: 'semibold', wrap: 'wrap' }), dim(l.list.length ? many(l.list.length, 'message') + ', oldest first.' : 'No message between them is written down.', { wrap: 'wrap' })]), both(l.a, l.b), hair(),
        ...l.list.slice(m.long.has('talks') ? 0 : -24).flatMap((t) => { const open = m.content?.key === 'talk|' + t.id, a = after(t), name = nameOf(t.from) + (t.kind === 'task' ? ' handed out to ' : t.kind === 'answer' ? ' answered ' : ' wrote to ') + nameOf(t.to); return [row('talk-' + t.id, { text: name, strong: open || pick.from === t.id, icon: pic(way(t.to === l.b, t.kind), t.to === l.b ? 'there' : 'back', 12, 12), sub: (t.text || 'Without words in the record.') + (t.bad ? ' It failed.' : ''), subWhole: open, right: at(t.t), press: act.talk(id, t), open }), !open && a && Box({ flexDirection: 'column', paddingLeft: 3, children: [dim(a.say, { size: 'footnote', wrap: 'wrap' })] }), open && content(), open && a && col([head('What came of it'), say(a.say, { wrap: 'wrap' }), ...a.wrote.slice(0, 12).map((f) => dim('Changed ' + f, { size: 'footnote', wrap: 'truncate-end' })), a.part.length > 0 && row('after-' + t.id, { text: 'These steps, one by one', press: act.fold('after-' + t.id), open: fold('after-' + t.id) }), ...(fold('after-' + t.id) ? a.part.slice(0, 60).map((r) => row('did-' + keyOf(r), { text: r[3], indent: 1, ...(r[4] ? { color: 'error' } : {}), icon: icon(r[4] ? 'error' : r[2] === 'write' ? 'write' : 'plain', false, r[2]), right: at(r[0]), press: act.pick(t.to, null) })) : [])], { rowGap: 'xs', paddingLeft: 3, paddingBottom: 'sm' })].filter(Boolean) }),
        l.list.length > 24 && !m.long.has('talks') && more('long-talks', 'Show all ' + l.list.length, act.long('talks')), ...(m.facts.ties.get('f:' + [l.a, l.b].sort().join('~'))?.rank ? [hair(), row('tie', { text: 'They also met in the same files', press: act.pick('f:' + [l.a, l.b].sort().join('~'), null) })] : []),
      ], { rowGap: 'sm' })
    }
    // Two who met in the same files: who read or changed which one, and when.
    if (id.startsWith('f:')) {
      const k = m.facts.ties.get(id); if (!k) return col([dim('Nothing is known between these two.')])
      const list = common(m.facts, k.a, k.b), clash = list.filter((f) => f.rank === 2).length
      return col([
        col([say('Where these two met', { size: 'heading', weight: 'semibold', wrap: 'wrap' }), dim(many(list.length, 'file') + ' in common' + (clash ? list.length === 1 ? ', and both changed it' : ', and both changed ' + (clash === 1 ? 'one of them' : clash + ' of them') : '') + '. Nobody handed anything over here.', { wrap: 'wrap' })]), both(k.a, k.b),
        ...list.slice(0, m.long.has('files') ? 200 : 8).flatMap((f) => { const parts = f.f.split('/'), runs = []; for (const e of f.list) { const z = runs.at(-1); if (z && z.who === e[0] && z.w === e[2]) { z.n++; z.to = e[1]; z.id = e[3] } else runs.push({ who: e[0], w: e[2], n: 1, from: e[1], to: e[1], id: e[3] }) }
          return [hair(), col([line([f.rank === 2 && Box({ flexShrink: 0, children: [pic(mark('warning'), 'both changed it', 14, 14)] }), grow([say(parts.at(-1), { weight: 'semibold', wrap: 'truncate-end' })])], { columnGap: 'xs' }), parts.length > 1 && dim(parts.slice(0, -1).join('/'), { size: 'footnote', wrap: 'truncate-end' }), say(f.rank === 2 ? 'Both changed it.' : f.rank === 1 ? 'One read what the other had changed.' : 'Both only read it.', { wrap: 'wrap', ...(f.rank === 2 ? { color: 'warning' } : {}) }), f.blind && say(nameOf(f.blind.who) + ' changed it at ' + at(f.blind.t) + ' without having read the other’s change first.', { wrap: 'wrap', color: 'error' })]),
            ...runs.slice(-14).flatMap((r) => { const key = r.who + '|' + r.id; return [row('touch-' + f.f + r.id, { text: nameOf(r.who) + (r.w === 'w' ? ' changed it' : ' read it') + (r.n > 1 ? ' ' + r.n + ' times' : ''), icon: icon(r.w === 'w' ? 'write' : 'plain', false, r.w === 'w' ? 'changed' : 'read'), right: at(r.from) + (r.to - r.from > 6e4 ? ' to ' + at(r.to) : ''), press: act.touch(r.who, r.id), open: m.content?.key === key }), m.content?.key === key && content()].filter(Boolean) })] }),
        list.length > 8 && !m.long.has('files') && more('long-files', 'Show all ' + list.length, act.long('files')),
      ], { rowGap: 'xs' })
    }
    if (id.startsWith('b:')) { const n = sight?.world.pts.find((q) => q.id === id), list = n ? n.ids.map((i) => byId.get(i)).filter(Boolean) : []; return col([col([say(n ? n.name : 'These minds', { size: 'heading', weight: 'semibold' }), n && dim('Begun close together: ' + n.sub.split('\n').join(', '), { wrap: 'wrap' })]), ...list.slice(0, m.long.has('bundle') ? 500 : PAGE).map((y) => person(y)), list.length > PAGE && !m.long.has('bundle') && more('long-bundle', 'Show all ' + list.length, act.long('bundle'))], { rowGap: 'xs' }) }
    if (id === 'lead') {
      const i = pick.from === null ? -1 : m.facts.where.get(pick.from) ?? -1, r = lead[i], you = r?.[2] === 'you', end = you ? until(lead, i) : lead.length, begun = you ? people.filter((y) => y.first >= r[0] && y.first < (lead[end]?.[0] ?? Infinity)) : [], heads = begun.filter((y) => !begun.some((z) => z.id === y.parent))
      if (r) return col([
        col([say(you ? 'Your message' : 'A step of tier 1', { size: 'heading', weight: 'semibold' }), dim(at(r[0]) + (you ? ', ' + tally(i) + (lead[end] ? ' until your next message' : ' so far') : ''), { wrap: 'wrap' })]),
        begun.length > 0 && col([head('Handed out after it'), ...heads.slice(0, m.long.has('heads') ? 300 : 8).map((y) => person(y)), heads.length > 8 && !m.long.has('heads') && more('long-heads', 'Show all ' + heads.length, act.long('heads'))], { rowGap: 'xs' }), hair(),
        head(you ? 'What was done after it' : 'From this step on'), ...steps('lead', lead.slice(i, end), pick.from), Box({ flexDirection: 'row', children: [button('all-lead', 'Everything tier 1 did', act.pick('lead', null))] }),
      ], { rowGap: 'sm' })
      const part = cut ? lead.filter((q) => q[0] >= cut.from && q[0] < cut.to) : lead
      return col([col([say('Tier 1', { size: 'heading', weight: 'semibold' }), dim('This chat itself. It plans, hands out and answers you.', { wrap: 'wrap' })]), ...[[L.state === 'work' ? 'At work' : L.state === 'wait' ? 'Waits for you' : 'At rest', L.last ? 'last step ' + ago(now - L.last) : null], ['Steps', many(L.steps, 'step') + (L.bad ? ', ' + L.bad + ' failed' : '')], L.written && ['Tokens written', short(L.written)], L.effort && ['Effort', LEVEL[L.effort] || String(L.effort)]].filter(Boolean).map(fact),
        L.says && L.state !== 'work' && col([dim('Its last answer', { size: 'footnote' }), say(L.says, { wrap: 'wrap' })]), hair(), head('What it did in this stretch, newest first'), ...steps('lead', [...part].reverse(), null)], { rowGap: 'sm' })
    }
    if (!x) return col([dim('This mind is no longer known here.', { wrap: 'wrap' })])
    const owner = x.parent ? byId.get(x.parent) : null, kids = people.filter((y) => y.parent === id), list = m.steps.get(id) || [], extra = m.more.get(id) || {}, written = x.written ?? extra.written, effort = x.effort || extra.effort, answer = x.says || extra.says
    const facts = [[STATE[x.state], x.last ? since(x) : null], owner && ['Works for', owner.name], x.field && ['Knows', x.field], x.first && ['Began', at(x.first)], x.first && x.last && ['Time at it', span(x.last - x.first)], x.steps !== null && ['Steps', many(x.steps, 'step') + (x.failed ? ', ' + x.failed + ' failed' : '')], written && ['Tokens written', short(written) + (x.budget ? ' of ' + short(x.budget) : '')], effort && ['Effort', LEVEL[effort] || String(effort)]].filter(Boolean)
    return col([
      col([say(x.name, { size: 'heading', weight: 'semibold', wrap: 'wrap' }), dim('Tier ' + x.tier + (x.task && x.task !== x.name ? '. ' + x.task : ''), { wrap: 'wrap' }), x.trouble && say(x.trouble, { color: 'warning', wrap: 'wrap' })]),
      active(x) && x.now && col([dim('Doing now', { size: 'footnote' }), say(x.now, { wrap: 'wrap' })]),
      list.length > 1 && wide(chart(list, list[0][0], Math.max(list.at(-1)[0], list[0][0] + 6e4), 60), 'Its steps over time, failed ones in red', 30), col(facts.map(fact), { rowGap: 'xs' }), answer && col([dim('Its answer', { size: 'footnote' }), say(answer, { wrap: 'wrap' })]),
      (active(x) || (x.named && can.some((c) => c === 'rest' || c === 'wake'))) && line([active(x) && button('transcript', 'Open its own chat', act.transcript(id)), x.named && x.state !== 'bank' && can.includes('rest') && button('rest', 'Let it rest', act.rest(x.named)), x.named && x.state !== 'bank' && can.includes('wake') && button('wake', 'Let it go on', act.wake(x.named))], { flexWrap: 'wrap' }),
      ways(id), hair(), head('What it did, newest first'),
      ...(x.elsewhere ? [dim('It works outside this chat’s record, so its single steps can’t be seen from here.', { wrap: 'wrap' })] : list.length ? steps(id, [...list].reverse(), null) : [dim(m.loading.has(id) ? 'Reading its steps…' : 'No step is written down.')]),
    ], { rowGap: 'sm' })
  }
  // Whom it had to do with: a press leads to everything the two told each other, or to the files they met in.
  const ways = (id) => {
    const ls = (m.facts.of.get(id) || []).map((k) => m.facts.links.get(k)), ks = (m.facts.met.get(id) || []).filter((k) => k.rank).sort((a, b) => b.rank - a.rank || b.t - a.t), other = (l) => { const i = l.a === id ? l.b : l.a; return i === 'lead' ? 'Tier 1' : byId.get(i)?.name || 'A mind' }, most = m.long.has('ways') ? 200 : 6
    return (ls.length > 0 || ks.length > 0) && col([
      ls.length > 0 && head('Told and answered'), ...ls.slice(0, most).map((l) => row('way-' + l.id, { text: other(l), icon: pic(way(l.a === id, 'task'), 'link', 12, 12), sub: l.list.length ? (l.list.at(-1).from === id ? 'Last: it wrote ' : 'Last: it got ') + '“' + (l.list.at(-1).text || 'no words') + '”' : 'No message is written down', right: l.list.length ? many(l.list.length, 'message') : null, press: act.pick('k:' + l.id, null) })),
      ls.length > most && more('long-ways', 'Show all ' + ls.length, act.long('ways')),
      ks.length > 0 && head('Met in the same file'), ...ks.slice(0, most).map((k) => row('tie-' + k.id, { text: other(k), icon: pic(paper(k.rank > 1), 'file', 12, 12), sub: k.rank === 3 ? 'Both changed the same file at the same time' : k.rank === 2 ? 'Both changed the same file, one after the other' : 'One read what the other had changed', right: at(k.t), press: act.pick(k.id, null) })),
    ], { rowGap: 'xs' })
  }
  const back = Box({ flexDirection: 'row', children: [button('back', '‹ Everything', act.pick(null, null))] })
  // The page of its own in the browser stays as a small way out, for a second screen.
  const page = m.page, outside = page.home && line([Box({ flexShrink: 0, children: [button('page', page.busy ? 'Opening…' : 'Open it in the browser', act.page, { dimColor: true })] }), page.failed ? grow([say(page.failed, { color: 'error', wrap: 'wrap', size: 'footnote' })]) : page.url ? Link({ href: page.url, label: 'It is open there' }) : dim('for a second screen', { size: 'footnote' })], { flexWrap: 'wrap' })
  const sections = (list) => list.filter(Boolean).flatMap((x, i) => (i ? [hair(), x] : [x])), gap = { rowGap: 'md' }
  if (big) return col([top, Box({ flexDirection: 'row', columnGap: 'xl', alignItems: 'flex-start', children: [col([stage, hair(), ...sections([wrote, days, outside])], { ...gap, width: '58%', flexShrink: 0 }), Box({ flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0, rowGap: 'md', children: p_ ? [back, details(p_)] : sections([crowd, checked, numbers, (h || five || week) && limits, stepped, hands]) })] })], { ...gap, padding: 'md' })
  return col([top, stage, hair(), ...(p_ ? [back, details(p_)] : sections([crowd, wrote, days, checked, numbers, (h || five || week) && limits, stepped, hands, outside]))], { ...gap, padding: 'md' })
}
