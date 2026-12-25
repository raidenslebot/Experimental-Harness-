// The force, inside the app's own process, where nothing can step around it. It refuses to end a mind that is at work, no
// matter who asks, and where it can't decide it refuses as well. It measures every step for the pace and the heat, and it
// takes out of the opening text what no mind needs to be told.
let root = ''
let lastUsage = 0
const at = async ($, file) => { root = root || await $.session.root(); return root + '/.harness/' + file }
const json = async ($, file, or) => { try { return JSON.parse(await $.fs.read(await at($, file))) } catch { return or } }
const put = async ($, file, value) => { try { await $.fs.write(await at($, file), JSON.stringify(value)) } catch { /* the folder is busy */ } }

async function stopping($, e, next) {
  const id = String(e.task_id || e.agent_id || e.shell_id || '')
  const alive = await $.agent.list()
  const mind = alive.find((a) => a.id === id || a.name === id)
  if (!mind || (await json($, 'state/done.json', {})).ok === true) return next(e)
  return { deny: (mind.description || id) + ' is not ended by anyone here. What it knows and its warm start would be gone. To hold it: h rest ' + id + ' "<why>". It finishes its step, reports, and stays primed. Only the human ends work for good.' }
}
const refuse = async ($, e, next) => (next.called ? next(e) : { deny: 'The guard over living minds could not decide (' + next.error.kind + '), so nothing is ended.' })

export function register(on) {
  on('session.start', async ($, e, next) => { root = await $.session.root(); await put($, 'state/force.json', { at: Date.now(), on: true }); return next(e) })
  on('tool.call', { tool: 'TaskStop' }, stopping).catch(refuse)
  on('tool.call', { tool: 'KillShell' }, stopping).catch(refuse)
  // Before a memory is condensed, the harness has saved every named mind; a condensing that only prepares for later waits
  // while its mind is at work.
  on('session.compact', async ($, e, next) => {
    if (e.trigger === 'precompute' && e.agentId) return { skip: 'It is at work.' }
    return next(e)
  })
  on('prompt.section', async ($, e, next) => {
    const r = await next(e)
    if (!r || typeof r.text !== 'string') return r
    const text = r.text
      .replace(/You are (?:an? )?(?:Claude Code|Claude agent|interactive agent|agent)[^\n.]*\.(?: |$)?/g, '')
      .replace(/^[^\n]*(?:You are powered by the model|The most recent Claude|Claude Code is available as|Fast mode for Claude Code|The exact model ID)[^\n]*\n?/gm, '')
      .replace(/Assistant knowledge cutoff is ([^.\n]+)\./g, 'What is known by heart ends in $1. Anything newer has to be looked up.')
    return text === r.text ? r : { ...r, text }
  })
  on('attribution.text', async () => ({ text: '' }))
  on('turn.step', async function* ($, e, next) {
    const r = yield* next(e), u = r && r.usage
    if (u) await put($, 'state/heat/' + (e.agentId || 'main') + '.json', { at: Date.now(), input: u.input_tokens || 0, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0, hour: (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0, output: u.output_tokens || 0, seat: u.model || '' })
    // The plan's own limits, straight from the app, at most once a minute.
    if (Date.now() - lastUsage > 60000) { lastUsage = Date.now(); try { const s = await $.session.usage(); if (s && s.rateLimits && s.rateLimits.length) await put($, 'state/limits.json', { at: Date.now(), limits: s.rateLimits }) } catch { /* no plan limits here */ } }
    return r
  })
}
