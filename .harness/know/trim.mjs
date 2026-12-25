// Cuts long command output down to what matters: the start, the end, and every line that looks like an error or a result.
// The whole output is kept word for word, and the shortened version says how to get any part of it back.
import fs from 'node:fs';
import path from 'node:path';
import { cost, plural, Problem, read, rel, sha, short as brief, STATE, write } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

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
  return file;
}

export function trim(text, { max = value('output.keep'), command = '' } = {}) {
  if (max === null || cost(text) <= max) return null;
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
    if (same && cost(remark) < cost(lines.slice(i + 1, i + 1 + same).join('\n'))) { rows.push({ n: i + 1, text: short(lines[i]) + remark, hot }); i += same; } else rows.push({ n: i + 1, text: short(lines[i]), hot });
  }
  const size = (i) => cost(rows[i].text) + 1;
  const keep = new Set();
  let left = max;
  const take = (i) => { if (i < 0 || i >= rows.length || keep.has(i)) return true; if (size(i) > left) return false; left -= size(i); keep.add(i); return true; };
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
  const id = path.basename(saveOutput(lines.join('\n')), '.txt');
  const result = `${body}\n[INCOMPLETE: shortened from ${brief(cost(text))} tokens. All ${lines.length} lines, word for word: h more ${id} <from>-<to>, or h more ${id} "<text to find>"]`;
  return cost(result) < cost(text) ? result : null;
}

// Any part of an output that was shortened, word for word: a range of lines, or the lines around a text.
export function more(id, what, options = {}) {
  if (!/^[0-9a-f]+$/.test(id || '')) throw new Problem('Write: h more <id> <from>-<to>, or h more <id> "<text to find>"');
  const file = path.join(OUT, `${id}.txt`), text = read(file);
  if (text === null) throw new Problem(`The output ${id} is no longer kept. Run the command again.`);
  const lines = text.split('\n'), budget = need('answer.size', options.budget), range = /^(\d+)(?:-(\d+))?$/.exec(what || '1-');
  let picked;
  if (range || !what) { const from = Math.max(1, +(range?.[1] || 1)), to = Math.min(lines.length, +(range?.[2] || lines.length)); picked = lines.slice(from - 1, to).map((l, i) => [from + i, l]); } else {
    const low = what.toLowerCase(), hit = new Set();
    lines.forEach((l, i) => { if (l.toLowerCase().includes(low)) for (let k = i - 2; k <= i + 2; k += 1) if (k >= 0 && k < lines.length) hit.add(k); });
    if (!hit.size) return `"${what}" is in none of the ${plural(lines.length, 'line')}.`;
    picked = [...hit].map((i) => [i + 1, lines[i]]);
  }
  const out = [];
  let used = 0;
  for (const [n, l] of picked) { const row = `${n}\t${l}`; used += cost(row) + 1; if (out.length && used > budget) break; out.push(row); }
  return `${rel(file)}, ${plural(lines.length, 'line')}\n${out.join('\n')}${out.length < picked.length ? `\nINCOMPLETE: ${out.length} of ${picked.length} lines shown. Go on from line ${picked[out.length][0]}, or raise --budget.` : ''}`;
}
