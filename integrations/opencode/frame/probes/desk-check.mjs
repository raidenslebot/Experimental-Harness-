// Desk check on a capture dir: per request (grouped by session header), how many FRAME DESK messages and where
// (E = last message, M = in the middle); and whether the conversation (desks excluded) of the previous request
// of the same session is still a prefix of this one.
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).sort();
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((b) => (b?.type === 'text' ? b.text : '')).join('') : '');
const isDesk = (m) => m?.role === 'user' && /^FRAME DESK/.test(text(m).trimStart());
let reqs = 0, maxDesk = 0;
const bad = [], hist = [], prevBy = new Map();
for (const f of files) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const msgs = c.body?.messages;
  if (!Array.isArray(msgs) || !Array.isArray(c.body?.tools) || !c.body.tools.length) continue;
  reqs++;
  const idx = msgs.map((m, i) => (isDesk(m) ? i : -1)).filter((i) => i >= 0);
  maxDesk = Math.max(maxDesk, idx.length);
  hist.push(`${idx.length}${idx.length && idx[idx.length - 1] === msgs.length - 1 ? 'E' : idx.length ? 'M' : ''}`);
  const core = msgs.filter((m) => !isDesk(m)).map((m) => JSON.stringify(m, (k, v) => (k === 'cache_control' ? undefined : v)));
  const sid = String(c.headers?.['x-opencode-session-id'] || '?');
  const prev = prevBy.get(sid);
  if (prev && !(prev.length <= core.length && prev.every((s, i) => s === core[i]))) bad.push(f + ':' + sid.slice(-6));
  prevBy.set(sid, core);
}
console.log(JSON.stringify({ requests: reqs, maxDeskPerRequest: maxDesk, desksPerRequest: hist.join(' '), earlierChanged: bad }));
