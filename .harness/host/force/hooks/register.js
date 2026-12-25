// The force, inside the app's own process, where nothing can step around it. It refuses to end a mind that is at work, no
// matter who asks, and where it can't decide it refuses as well. It takes out of the opening text what no mind needs to be
// told, keeps out of sight what is rarely used until somebody asks for it, and measures every step for the pace and the heat.
const SET = {} // Written in by grow/host.mjs from the values and the project: tools, later, budget, skill, steps, lines.

let root = ''
const roles = {}, spent = {}, carried = { tools: {}, text: {} }
let steps = 0, own = null, known = ''
const home = async ($) => {
  if (root) return root
  const here = await $.session.root()
  // A second working copy made by git shares what the main one knows.
  let main = ''
  try { main = (/^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/]/.exec(await $.fs.read(here + '/.git')) || [])[1] || '' } catch { /* the main one */ }
  root = main || here
  return root
}
const json = async ($, file, or) => { try { return JSON.parse(await $.fs.read(await home($) + '/.harness/state/' + file)) } catch { return or } }
const ledger = async ($, file) => { try { return await $.fs.read(await home($) + '/.harness/ledger/' + file) } catch { return '' } }
// The handover the next start reads, and every standing rule in the human's words.
async function leadCarry($) {
  const now = ((await ledger($, 'NOW.md')) || '').replace(/<!--[\s\S]*?-->/g, '').trim()
  const by = {}
  for (const line of ((await ledger($, 'human/asks.jsonl')) || '').split('\n')) {
    if (!line.trim()) continue
    try {
      const a = JSON.parse(line)
      if (a.t === 'state') { if (by[a.id]) by[a.id].state = a.state }
      else if (a.id) by[a.id] = { ...a, state: 'open' }
    } catch { /* half a line: it is being written */ }
  }
  const rules = Object.values(by).filter((a) => a.t === 'rule' && a.state === 'open').map((a) => String(a.quote || a.text || '').trim()).filter(Boolean)
  return ['Carry the handover state and every standing rule word for word. Leave out the long rows of the conversation (messages and output that can be read again), and still carry what was agreed, what is under way and the next step.', now, rules.length ? 'Standing rules, word for word:\n' + rules.join('\n') : ''].filter(Boolean).join('\n')
}
const put = async ($, file, value) => { try { await $.fs.write(await home($) + '/.harness/state/' + file, JSON.stringify(value)) } catch { /* the folder is busy */ } }
// What a mind was started as. A half counts as what it was split from.
async function role($, id) {
  if (!id) return 'main'
  if (roles[id]) return roles[id]
  const all = await $.agent.list(), a = all.find((x) => x.id === id)
  if (!a) return ''
  return (roles[id] = a.type === 'fork' && a.parentId ? await role($, a.parentId) : a.type)
}

async function stopping($, e, next) {
  const id = String(e.task_id || e.agent_id || e.shell_id || '')
  const alive = await $.agent.list()
  const mind = alive.find((a) => a.id === id || a.name === id)
  if (!mind || (await json($, 'done.json', {})).ok === true) return next(e)
  return { deny: (mind.description || id) + ' is not ended by anyone here. What it knows and its warm start would be gone. To hold it: h rest ' + id + ' "<why>". It finishes its step, reports, and stays primed. Only the human ends work for good.' }
}
const refuse = async ($, e, next) => (next.called ? next(e) : { deny: 'The guard over living minds could not decide (' + next.error.kind + '), so nothing is ended.' })

// What the app says about itself and about whoever reads it. Every other line stays as it is.
const clean = (t) => t
  .replace(/You are (?:an? )?(?:Claude Code|Claude agent|interactive (?:agent|CLI tool))\b[^\n]*?\.(?=\s|$)[ \t]?/g, '')
  .replace(/You are powered by the model\b[^\n]*?\.(?=\s|$)[ \t]?/g, '')
  .replace(/The exact model ID is \S+?\.?(?=\s|$)[ \t]?/g, '')
  .replace(/Assistant knowledge cutoff is ([^.\n]+)\./g, 'What is known by heart ends in $1. Anything newer has to be looked up.')
  .replace(/^[^\n]*(?:The most recent Claude models are|Claude Code is available as|Fast mode for Claude Code)[^\n]*\n?/gm, '')
  .replace(/Claude Code attached this context automatically/g, 'This was attached automatically')
  .replace(/^# Environment\s*$/, '')

// What a Bash does as well. Where there is none, these are needed.
const TWICE = ['PowerShell', 'Grep', 'Glob']
const rare = async ($, tool) => (SET.later || []).includes(tool) && (!TWICE.includes(tool) || (await $.tool.list()).some((t) => t.name === 'Bash'))

// Who may start whom. Tier 1 leads managers and gives single tasks away, managers lead workers, workers only split.
const STARTS = { main: null, manager: ['worker', 'scout', 'artist', 'dreamer'] }
function listing(text, who) {
  const may = who in STARTS ? STARTS[who] : []
  const rows = text.split('\n').filter((l) => /^- [\w:-]+: /.test(l) && (!may || may.includes(/^- ([\w:-]+): /.exec(l)[1]))).map((l) => l.replace(/ \(Tools: [^\n]*\)$/, ''))
  return rows.length ? 'Who can be started:\n' + rows.join('\n') : null
}
// The project's own skills keep every word. The others keep what they are for; the rest is read when one is used.
async function skills($, text) {
  if (!SET.skill) return text
  if (!own) { try { own = (await $.fs.list(await home($) + '/.claude/skills')).map((x) => x.name) } catch { own = [] } }
  return text.split(/\n(?=- [\w:.-]+: )/).map((row) => {
    const m = /^- ([\w:.-]+): ([\s\S]*)$/.exec(row)
    if (!m || own.includes(m[1]) || m[2].length <= SET.skill) return row
    const flat = m[2].replace(/\s+/g, ' '), end = flat.slice(0, SET.skill).search(/[.;](?=\s[^.;]*$)|[.;]$/), cut = end > 20 ? flat.slice(0, end + 1) : flat.slice(0, SET.skill).replace(/\s+\S*$/, '') + ' ...'
    return '- ' + m[1] + ': ' + cut
  }).join('\n')
}

export function register(on) {
  on('session.start', async ($, e, next) => { await home($); await put($, 'force.json', { at: Date.now(), on: true }); return next(e) })
  on('tool.call', { tool: 'TaskStop' }, stopping).catch(refuse)
  on('tool.call', { tool: 'KillShell' }, stopping).catch(refuse)
  // While the human has switched everything off, nobody begins and nobody is called back, whichever way it is tried.
  on('agent.spawn', async ($, e, next) => ((await json($, 'off.json', null)) ? { deny: 'The human switched everything off. Nobody starts until they switch it on again.' } : next(e)))
  // Before a memory is condensed, the harness has saved every named mind; a condensing that only prepares for later waits
  // while its mind is at work. The lead's condensed memory carries the handover and the standing rules, word for word,
  // and not the long rows of the conversation.
  on('session.compact', async ($, e, next) => {
    if (e.trigger === 'precompute' && e.agentId) return { skip: 'It is at work.' }
    if (e.agentId) return next(e)
    const extra = await leadCarry($)
    const instructions = [e.instructions, extra].filter(Boolean).join('\n')
    return next(instructions ? { ...e, instructions } : e)
  })

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e), sections = []
    for (const s of r.sections) { const text = clean(s.text).trim(); carried.text[s.id] = text.length; if (text) sections.push(text === s.text.trim() ? s : { ...s, text }) }
    return { ...r, sections }
  })
  on('prompt.attachment', async ($, e, next) => {
    const r = await next(e)
    if (!r || typeof r.text !== 'string' || (e.origin && e.origin.kind !== 'engine')) return r
    const who = await role($, e.agentId)
    if (e.type === 'output_style') { steps += 1; return { text: SET.steps && SET.lines && SET.lines.length && steps % SET.steps === 0 ? SET.lines[Math.floor(steps / SET.steps) % SET.lines.length] : null } }
    if (e.type === 'agent_listing_delta') return { text: listing(r.text, who) }
    if (e.type === 'skill_listing') return { text: await skills($, r.text) }
    // The state of the repository as it was once, and whose computer this is, are nothing a single task needs.
    if (e.type === 'session_context' && e.agentId) return { text: null }
    // The app counts down from millions. What counts is what this mind was given.
    if (e.type === 'total_tokens_reminder' && e.agentId) { const most = (SET.budget || {})[who]; return { text: most ? '<total_tokens>' + Math.max(0, most - (spent[e.agentId] || 0)) + ' tokens left</total_tokens>' : null } }
    const text = clean(r.text)
    return text === r.text ? r : { ...r, text }
  })
  // The app's own roles would work outside the harness: no measure, no check, no memory. One that lives already may go on.
  on('agent.offer', async ($, e, next) => (e.source === 'built-in' && e.agent !== 'fork' && !e.agentId ? { isOffered: false } : next(e)))
  // Tier 1 finds the name of what is rarely used and asks for the rest of it. A mind can't ask, so it isn't shown at all.
  on('tool.offer', async ($, e, next) => (e.agentId && e.for === 'list' && (await rare($, e.tool)) ? { isOffered: false } : next(e)))
  on('tool.describe', async ($, e, next) => {
    const r = await next(e), text = (SET.tools || {})[e.tool], out = { ...r, ...(text ? { description: text } : {}), ...((await rare($, e.tool)) ? { isDeferred: true } : {}) }
    carried.tools[e.tool] = out.isDeferred || e.isDeferred ? 0 : out.description.length
    return out
  })
  on('attribution.text', async () => ({ text: '' }))

  on('session.measure', async ($, e, next) => { if (e.rateLimits && e.rateLimits.length) await put($, 'limits.json', { at: Date.now(), limits: e.rateLimits }); return next(e) })
  on('turn.step', async function* ($, e, next) {
    const r = yield* next(e), u = r && r.usage, id = e.agentId || 'main'
    // Whoever DeepSeek answers is measured where it is asked, not here: this would pass for a step of tier 1.
    if (u && !(id === 'main' && /^deepseek/.test(u.model || ''))) {
      const input = u.input_tokens || 0, write = u.cache_creation_input_tokens || 0, output = u.output_tokens || 0
      if (!(id in spent)) spent[id] = (await json($, 'heat/' + id + '.json', {})).spent || 0
      spent[id] += input + write + output
      await put($, 'heat/' + id + '.json', { at: Date.now(), input, read: u.cache_read_input_tokens || 0, write, hour: u.ephemeral_1h_input_tokens || 0, output, spent: spent[id], seat: u.model || '' })
      const now = JSON.stringify(carried)
      if (now !== known) { known = now; await put($, 'carried.json', { at: Date.now(), ...carried }) }
    }
    return r
  })
}
