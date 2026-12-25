import { OURS, VALUES } from './own.js'
import { listing, offeredIn, servers, skills, tools } from './texts.js'

// Used at nearly every step: these stay in the conversation whole. Every other tool loads on demand.
const STAY = new Set(['Agent', 'SendMessage', 'TaskStop', 'Workflow', 'Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Skill', 'ToolSearch',
  'WebSearch', 'WebFetch', 'SendUserFile', 'StructuredOutput', 'mcp__h__h', 'mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up'])
const KEEP = 'Keep word for word: what the human ordered and what they last said. Keep: every mind at work with name, id, task and last report; every step still open; decisions with their reason; measured numbers; full paths. Leave out how things were found.'
// The size at which condensing is cheapest, when the values file says nothing: the default of the harness value compact.main.
const CHEAPEST = 150000
// Who started whom, as far as this run of the hook has seen it, and the states in which a mind is at work.
const KIN = new Map(), WORKS = new Set(['pending', 'running', 'waiting'])
const S = { condensed: false, offered: null, busy: false, told: false, root: '' }
// What a mind reads when the app would have put a window in front of the human.
const NOBODY = 'Nobody sits at this computer to answer, so this call was declined at once instead of waiting. Leave exactly this step out and do not get it done another way. Do everything else to the end, and name in your report what was left out and why it was wanted. If it was only about removing your own scratch files: leave them where they are.'
// The install's root: the main working copy, which a second working copy made by git shares its state with.
async function home($) {
  if (S.root) return S.root
  const here = await $.session.root()
  let main = ''
  try { main = (/^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/]/.exec(await $.fs.read(here + '/.git')) || [])[1] || '' } catch { /* the main one */ }
  S.root = main || here
  return S.root
}
const files = async ($, name) => `${await home($)}/.harness/state/light/${name}`
const note = async ($, file, w) => { const old = await $.fs.read(file).catch(() => ''); await $.fs.write(file, `${old.split('\n').filter(Boolean).slice(-200).concat(`${new Date().toISOString().slice(0, 19)}Z ${w}`).join('\n')}\n`).catch(() => {}) }

export const register = (on) => {
  // Rows that are already in the conversation stay as they are, or everything behind them would be paid for again.
  // From the next condensing on they come back light.
  // The sign that the app loaded this mode: doctor shows when it last ran. Nothing is written when the state folder is not there.
  on('session.start', async ($, e, next) => { await $.fs.write(`${await home($)}/.harness/state/light.json`, JSON.stringify({ at: Date.now(), on: true })).catch(() => {}); return next(e) })
  on('session.compact', async ($, e, next) => { if (!e.agentId) S.condensed = true; return next(e.agentId || e.instructions ? e : { ...e, instructions: KEEP }) })
  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    const r = await next(e); if (e.agentId || !r.text) return r
    const there = offeredIn(r.text); if (there.size < 20) return r
    S.offered = there; if (!S.condensed) return r
    const file = await files($, 'skills.md')
    await $.fs.write(file, r.text).catch(() => {})
    return { text: listing(r.text, OURS, file) }
  })
  on('prompt.attachment', { type: 'invoked_skills' }, async ($, e, next) => {
    const r = await next(e)
    return e.agentId || !r.text || !S.condensed ? r : { text: skills(r.text, S.offered) }
  })
  on('prompt.attachment', { type: 'mcp_instructions_delta' }, async ($, e, next) => {
    const r = await next(e); if (e.agentId || !r.text || !S.condensed || r.text.length < 3000) return r
    const file = await files($, 'servers.md')
    await $.fs.write(file, r.text).catch(() => {})
    return { text: servers(r.text, file) }
  })
  on('prompt.attachment', { type: 'deferred_tools_delta' }, async ($, e, next) => {
    const r = await next(e)
    return e.agentId || !r.text || !S.condensed ? r : { text: tools(r.text) }
  })
  on('tool.describe', async ($, e, next) => { const r = await next(e); return STAY.has(e.tool) ? r : { ...r, isDeferred: true } })

  // A window that asks for leave would hold a mind until somebody comes. It is declined at once, never allowed, and written down,
  // so that the guard learns which lines lead there.
  on('classic.PermissionRequest', async ($, e, next) => {
    const r = await next(e); if (r?.decision) return r
    void note($, await files($, 'windows.log'), `${e.agent_id ? `mind ${e.agent_id}` : 'the lead'} ${e.tool_name} ${JSON.stringify(e.tool_input ?? {}).slice(0, 500)}`)
    return { ...r, decision: { behavior: 'deny', message: NOBODY } }
  })

  // A mind that starts others stays reachable. Left alone, every start holds its starter until the slowest of them has ended: it hears
  // no correction, answers no question and leaves finished work unread. The reports come to it by themselves.
  on('agent.spawn', async ($, e, next) => {
    if (!e.parentAgentId || e.background || e.fork || e.workflow || e.resume) return next(e)
    const r = await next({ ...e, background: true })
    if (r?.agentId) KIN.set(r.agentId, e.parentAgentId)
    void note($, await files($, 'spawns.log'), `${e.parentAgentId} started ${JSON.stringify(e.description ?? '').slice(0, 80)} in the background`)
    return r
  })

  // A mind that leads others rests while they work, and costs nothing meanwhile. The app wants its report as soon as it pauses, and from then on
  // brings the reports of its people to the lead. So a report over people who are still at work is kept back (its words go into a file), and
  // each of their reports wakes the one who started them. The lead hears one report, the last.
  on('agent.report', async ($, e, next) => {
    const r = await next(e); if (r?.consumed) return r
    const all = await $.agent.list().catch(() => null); if (!all) return r
    const by = new Map(all.map((a) => [a.id, a])), up = (id) => by.get(id)?.parentId ?? KIN.get(id)
    const people = (id) => all.filter((a) => a.id !== e.agentId && WORKS.has(a.status) && up(a.id) === id).map((a) => a.description)
    const mine = people(e.agentId), rests = await files($, 'rests.log')
    if (mine.length && e.status === 'completed') {
      await note($, rests, `${e.agentId} rests until these report: ${mine.join('; ')} | said: ${r.text.replace(/\s+/g, ' ').slice(0, 1500)}`)
      return { consumed: `rests until its people report: ${mine.join('; ')}` }
    }
    const leader = up(e.agentId)
    if (!leader || (e.parentAgentId && WORKS.has(by.get(leader)?.status))) return r
    const left = people(leader), what = by.get(e.agentId)?.description ?? e.subagentType
    const text = `Report of "${what}" (${e.agentId}), which you started; the run ${e.status}.${r.warning ? `\n${r.warning}` : ''}\n\n${r.text}\n\n${left.length
      ? `Still at work for you: ${left.join('; ')}. Do what this report calls for. With nothing left to do meanwhile, hand in the one line "PARTIAL: resting until they report"; it goes to nobody, and each report wakes you.`
      : 'Nobody works for you any more. Check, correct, start what comes next, or hand in your own whole report.'}`
    const sent = await $.session.send({ to: leader, text }).catch((x) => ({ isDelivered: false, reason: String(x) }))
    void note($, rests, sent.isDelivered ? `${e.agentId} "${what}" woke ${leader}` : `${e.agentId} "${what}" could not reach ${leader}: ${sent.reason}; it went to the lead`)
    return sent.isDelivered ? { consumed: `it went to ${leader}, who started it` } : r
  })

  // Whenever the conversation has grown past the size at which condensing is cheapest: at the end of a turn, the one moment the app allows it.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e); if (!S.told) { S.told = true; void note($, await files($, 'light.log'), 'running: windows of the app are declined, the size is watched') }
    if (!e.agentId && !S.busy) { S.busy = true; try { await condense($) } finally { S.busy = false } }
    return r
  })
}

// The cheapest size is a value of the harness (compact.main). It is read each time, so a change holds at once.
async function cheapest($) {
  let n = CHEAPEST
  const file = VALUES || `${await home($)}/.harness/state/values.jsonl`
  for (const l of (await $.fs.read(file).catch(() => '')).split('\n')) if (l.includes('"compact.main"')) try { n = Number(JSON.parse(l).value) || n } catch { /* half a line: it is being written */ }
  return n
}

async function condense($) {
  const { context } = await $.session.usage(), size = context?.tokens ?? 0, at = await cheapest($)
  if (size < at) return
  // One that changed nothing isn't tried again at once.
  const key = `light.${await $.session.id()}`; if (Date.now() - (Number(await $.store.get(key).catch(() => 0)) || 0) < 15 * 60000) return
  const log = await files($, 'light.log'), say = (w) => note($, log, w)
  // This app condenses only through its own command, once the turn is really over.
  await $.store.set(key, Date.now()); await say(`${size} tokens, cheapest is ${at}: asked for it`)
  void $.clock.sleep(700).then(() => $.command.run({ command: 'compact', args: KEEP })).then(async (r) => say(`done, now ${(await $.session.usage()).context?.tokens ?? 'unknown'} ${String(r?.text ?? '').slice(0, 200)}`))
    .catch((x) => say(`by command: ${String(x?.message || x).slice(0, 300)}`).then(() => $.prompt.submit({ text: `/compact ${KEEP}` })).catch((y) => say(`by prompt: ${String(y?.message || y).slice(0, 300)}`)))
}
