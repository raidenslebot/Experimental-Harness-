// Cuts long command output down to what matters: the start, the end, and every line that looks like an error or a result.
// The whole output is kept in a file that the shortened version names.
import fs from 'node:fs';
import path from 'node:path';
import { rel, sha, STATE, tokens, write } from './util.mjs';
import { value } from './values.mjs';

const OUT = path.join(STATE, 'out');
const HOT = /\b(?:error|exception|fail(?:ed|ure|s)?|fatal|panic|traceback|assert|warning|warn|denied|cannot|can't|undefined|unresolved|not found|missing|conflict|passed|total|summary|succeeded|elapsed)\b|\b(?:CS|TS|MSB|NU|E)\d{3,5}\b|✗|✖|✘/i;
const COLD = /\b(?:0 errors?|0 warnings?|0 failed|no errors?)\b/i;
const SOURCE = /^\s*(?:cat|type|sed|head|tail|less|more|awk|Get-Content|gc|git\s+(?:show|diff|log|blame)|rg|grep|Select-String)\b/i;

const clean = (t) => t.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').split('\n').map((l) => { const parts = l.replace(/\r$/, '').split('\r'); return parts.at(-1) || parts.at(-2) || ''; });
const shape = (l) => l.replace(/0x[0-9a-f]+|\b[0-9a-f]{8,}\b|\d+(?:[.,:]\d+)*/gi, '#').trim();

export function saveOutput(text) {
  const file = path.join(OUT, `${sha(text)}.txt`);
  if (!fs.existsSync(file)) write(file, text);
  const most = value('outputs.megabytes');
  if (most !== null) try {
    let sum = 0;
    const all = fs.readdirSync(OUT).map((f) => { const s = fs.statSync(path.join(OUT, f)); return { f, t: s.mtimeMs, size: s.size }; }).sort((a, b) => b.t - a.t);
    for (const { f, size } of all) { sum += size; if (sum > most * 1e6 && path.join(OUT, f) !== file) fs.rmSync(path.join(OUT, f), { force: true }); }
  } catch { /* cleaning up is optional */ }
  return rel(file);
}

export function trim(text, { max = value('output.keep'), command = '' } = {}) {
  if (max === null || tokens(text) <= max) return null;
  const lines = clean(text);
  const isSource = SOURCE.test(command);
  const width = value('answer.line') || Infinity;
  const short = (l) => (l.length > width * 2 ? `${l.slice(0, width)} [...] ${l.slice(-width)}` : l);
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const hot = !isSource && HOT.test(lines[i]) && !COLD.test(lines[i]);
    let same = 0;
    if (!isSource && lines[i].trim()) { const s = shape(lines[i]); while (i + same + 1 < lines.length && shape(lines[i + same + 1]) === s) same += 1; }
    // Folding similar lines pays only when the remark is shorter than the lines it replaces.
    const remark = `   [and ${same} more lines like this]`;
    if (same && tokens(remark) < tokens(lines.slice(i + 1, i + 1 + same).join('\n'))) { rows.push({ n: i + 1, text: short(lines[i]) + remark, hot }); i += same; } else rows.push({ n: i + 1, text: short(lines[i]), hot });
  }
  const cost = (i) => tokens(rows[i].text) + 1;
  const keep = new Set();
  let left = max;
  const take = (i) => { if (i < 0 || i >= rows.length || keep.has(i)) return true; if (cost(i) > left) return false; left -= cost(i); keep.add(i); return true; };
  // Results and errors with the lines around them, the end, and the start take turns until the room is used.
  const seen = new Set();
  const hot = rows.flatMap((r, i) => { if (!r.hot) return []; const s = shape(r.text); if (seen.has(s)) return []; seen.add(s); return [i]; });
  let head = 0, tail = rows.length - 1, h = 0;
  while (left > 0 && (head <= tail || h < hot.length)) {
    const before = left;
    if (h < hot.length) { const i = hot[h]; h += 1; if (take(i)) { take(i + 1); take(i - 1); } }
    if (tail >= head) { while (tail >= head && keep.has(tail)) tail -= 1; if (!isSource || h >= hot.length) { if (take(tail)) tail -= 1; } }
    if (head <= tail) { while (head <= tail && keep.has(head)) head += 1; if (take(head)) head += 1; }
    if (left === before && h >= hot.length) break;
  }
  const out = [];
  let hidden = 0, from = 0;
  const gap = () => { if (hidden) out.push(`[${hidden} lines left out, from line ${from}]`); hidden = 0; };
  rows.forEach((r, i) => { if (keep.has(i)) { gap(); out.push(r.text); } else { if (!hidden) from = r.n; hidden += 1; } });
  gap();
  const body = out.join('\n');
  const file = saveOutput(text);
  const result = `${body}\n[Shortened from about ${tokens(text)} tokens. All ${lines.length} lines: ${file}]`;
  return tokens(result) < tokens(text) ? result : null;
}
