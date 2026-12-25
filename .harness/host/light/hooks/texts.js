// What the app puts back into a conversation after condensing, as names instead of whole texts.
// Nothing is taken away: every skill, server and tool named here still loads the moment it is needed.
const SKILL = /^### Skill: (.+)\nPath: (.+)$/gm
const LINE = /^- ([^\s:][^\n]*?): (.*)$/

export const offeredIn = (text) => new Set(String(text).split('\n').map((l) => LINE.exec(l)?.[1]).filter(Boolean))

// Skills used earlier: only those the install still offers, and only by name.
export function skills(text, offered) {
  const all = [...String(text).matchAll(SKILL)].map((m) => ({ name: m[1].trim(), path: m[2].trim() }))
  if (!all.length) return text
  const on = all.filter((s) => (offered?.size ? offered.has(s.name) : !s.path.startsWith('userSettings:'))).map((s) => s.name)
  return on.length ? `Skills used earlier in this conversation: ${on.join(', ')}. Their texts are not here; load one again with the Skill tool when it is needed.` : null
}

// The list of skills: the install's own with what they are for, all others by name.
export function listing(text, ours, file) {
  const lines = String(text).split('\n'), first = lines.findIndex((l) => LINE.test(l)); if (first < 0) return text
  const mine = [], rest = []
  for (const l of lines.slice(first)) { const m = LINE.exec(l); if (m) (ours.includes(m[1]) ? mine : rest).push(m) }
  if (rest.length < 20) return text
  return `${lines.slice(0, first).join('\n').trim()}\n\n${mine.map((m) => m[0]).join('\n')}\n\nAlso there, by name; what each is for stands in ${file}: ${rest.map((m) => m[1]).join(', ')}.`
}

// Instructions of connected servers: by name, whole in a file.
export function servers(text, file) {
  const parts = String(text).split(/^## /m); if (parts.length < 3) return text
  const names = parts.slice(1).filter((p) => !/^[A-Z][a-z]+\s*\n/.test(p)).map((p) => { const id = p.split('\n')[0].trim(), said = /named "([^"]+)"/.exec(p)?.[1]; return said ? `${said} (${id})` : id })
  return `# MCP Server Instructions\n\nThese connected servers brought instructions of their own. They stand whole in ${file}; read the part of a server there before the first use of its tools: ${names.join(', ')}.`
}

// Names of tools that load on demand: one line for each server.
export function tools(text) {
  const out = [], at = new Map()
  for (const l of String(text).split('\n')) {
    const m = /^(mcp__.+?__)([A-Za-z0-9_-]+)(: .*)?$/.exec(l)
    if (!m) { out.push(l); if (!l.trim() || /:$/.test(l)) at.clear(); continue }
    if (!at.has(m[1])) { at.set(m[1], []); out.push(at.get(m[1])); at.get(m[1]).head = m[1] }
    at.get(m[1]).push(m[2])
  }
  return out.map((x) => (Array.isArray(x) ? (x.length > 1 ? `${x.head}{${x.join(', ')}}` : x.head + x[0]) : x)).join('\n')
    .replace(/(to load tool schemas before calling them):/, '$1. Names in braces share what stands before them:')
}
