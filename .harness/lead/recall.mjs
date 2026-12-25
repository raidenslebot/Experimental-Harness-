// Word for word out of everything a conversation or a mind ever read, did and said, straight from its record and without
// waking anybody or taking it in again.
import { parseLines, linesFrom } from '../core/transcript.mjs';
import { cost, escapeRe, words } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

const texts = (e) => (Array.isArray(e.message?.content) ? e.message.content : [{ type: 'text', text: e.message?.content }]).map((b) => ({ id: b.type === 'tool_use' ? b.id : b.tool_use_id, name: b.name, text: b.type === 'text' ? b.text : b.type === 'tool_use' ? JSON.stringify(b.input) : b.type === 'tool_result' ? (typeof b.content === 'string' ? b.content : (b.content || []).map((c) => c.text || '').join('\n')) : '' }));
// The part of a long line around the words that were looked for.
function near(line, re, width) {
  if (line.length <= width) return line;
  const at = Math.max(0, Math.min(line.length - width, line.search(re) - Math.floor(width / 3)));
  return `${at ? '...' : ''}${line.slice(at, at + width)}${at + width < line.length ? '...' : ''}`;
}
const MOST = 20000, KEPT = 2000;
export function look(files, query, { budget, nothing = 'That never came up.' } = {}) {
  const most = need('answer.size', budget), want = [...new Set(words(query))], width = value('answer.line') || 300;
  const each = want.map((w) => new RegExp(`(?<![\\p{L}\\d])${escapeRe(w)}`, 'iu')), any = new RegExp(want.map(escapeRe).join('|'), 'i'), order = (a, b) => b.n - a.n || b.at.localeCompare(a.at);
  let rows = []; const own = new Set(), seen = new Set();
  for (const file of files) for (const line of linesFrom(file)) {
    // Most lines are never opened: a long record is searched as fast as it can be read.
    if (!any.test(line) && !line.includes('"mcp__h__h"')) continue;
    for (const e of parseLines([line])) for (const b of texts(e)) {
      // What the harness itself answered would only bring the same finds again.
      if (b.name === 'mcp__h__h') own.add(b.id);
      if (!b.text || own.has(b.id)) continue;
      for (const l of String(b.text).split('\n')) { const n = any.test(l) ? each.filter((re) => re.test(l)).length : 0; if (n) rows.push({ n, line: l.trim(), at: (e.timestamp || '').slice(0, 16) }); }
      if (rows.length > MOST) rows = rows.sort(order).slice(0, KEPT);
    }
  }
  rows.sort(order);
  const out = []; let hits = 0, used = 0;
  for (const r of rows) { if (seen.has(r.line)) continue; seen.add(r.line); hits += 1; if (used > most) continue; const t = `${r.at} ${near(r.line, any, width)}`; used += cost(t); if (used <= most || !out.length) out.push(t); }
  return out.length ? `${out.join('\n')}${hits > out.length ? `\nINCOMPLETE: ${out.length} shown, more match. Add a word, or raise --budget.` : ''}` : nothing;
}
