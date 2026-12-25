// Real standing rules out of public instruction files: every list item or sentence that orders something.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const list = fs.readFileSync('/home/user/rules/list.txt', 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]), out = []
const ORDER = /\b(?:always|never|must|do not|don't|avoid|prefer|use|only|make sure|ensure|run|keep|should|shall|no|required?|before|after|write|add|update|follow|name|put)\b/i
for (const [repo, f] of list) {
  if (/awesome-(?:cursorrules|claude-code)/.test(repo) && !/rules-new|resources\/claude/i.test(f)) continue
  let t; try { t = execFileSync('git', ['-C', `/home/user/rules/${repo}`, 'show', `HEAD:${f}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { continue }
  if (t.length < 200) continue
  let head = '', fence = false
  for (const raw of t.replace(/^---[\s\S]*?\n---/, '').split('\n')) { if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue } if (fence) continue; const h = /^#+\s+(.*)/.exec(raw); if (h) { head = h[1]; continue } const m = /^\s*(?:[-*]|\d+\.)\s+(.*)/.exec(raw); const x = (m ? m[1] : '').trim(); if (x.length < 15 || x.length > 400 || !ORDER.test(x)) continue; out.push({ repo, f, head, text: x }) }
}
fs.writeFileSync('/home/user/rules/rules.jsonl', out.map((x) => JSON.stringify(x)).join('\n')); const by = {}; for (const x of out) by[x.repo] = (by[x.repo] || 0) + 1; console.log(out.length, Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '))
