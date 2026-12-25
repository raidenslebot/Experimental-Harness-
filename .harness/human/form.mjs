// Reads what tier 1 writes about a message, however it is set: with bullets, bold keys, wrapped lines, several quotes in one
// field. It is lenient about the form and strict about the words: what stands in quotation marks has to be theirs.
export const norm = (t) => t.toLowerCase().replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

const WORD = /[\p{L}\p{N}]+(?:['‘’ʼ][\p{L}\p{N}]+)*/gu, bare = (w) => w.toLowerCase().replace(/['‘’ʼ]/g, '');
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/u;
// Where the message holds these words, in this order and without a gap, from a place on: [start, end], or null. What stands
// between the words does not matter, so a corrected apostrophe or a missing comma is no other quote.
function place(text, quote, from) {
  const want = [...quote.matchAll(WORD)].map((m) => bare(m[0]));
  if (!want.length || UNSPACED.test(quote)) { const at = text.toLowerCase().indexOf(quote.toLowerCase(), from); return at < 0 ? null : [at, at + quote.length]; }
  const has = [...text.matchAll(WORD)].filter((m) => m.index >= from);
  for (let i = 0; i + want.length <= has.length; i += 1) if (want.every((w, k) => bare(has[i + k][0]) === w)) { const last = has[i + want.length - 1]; return [has[i].index, last.index + last[0].length]; }
  return null;
}
// One quote as they wrote it. Where tier 1 left something out ("a ... b"), it comes back whole, so that no quote says what
// they did not.
function passage(text, quote) {
  if (!quote) return '';
  const whole = place(text, quote, 0); if (whole) return text.slice(...whole);
  let start = -1, end = 0;
  for (const p of quote.split(/\s*\[?(?:\.{3}|…)\]?\s*/).filter((x) => x.trim())) { const f = place(text, p.trim(), end); if (!f) return ''; if (start < 0) [start] = f; [, end] = f; }
  return start < 0 ? '' : text.slice(start, end);
}
const strip = (t) => t.trim().replace(/^["“”']+|["“”']+$/g, '').trim();
// Their words out of one field: one quote or several ("a", "b"), each as they wrote it, or { wrong } with the first one that is
// not theirs.
export function theirs(text, field) {
  const whole = passage(text, strip(field)); if (whole) return { quote: whole };
  const out = []; for (const m of field.matchAll(/["“]([^"“”]+)["”]/g)) { const f = passage(text, m[1].trim()); if (!f) return { wrong: m[1].trim() }; out.push(f); }
  return out.length ? { quote: out.join(' ... ') } : { wrong: strip(field) };
}
// The fields of one line. A "|" inside quotation marks belongs to the quote.
export function fields(line) {
  const out = ['']; let open = false; const even = (line.match(/["“”]/g) || []).length % 2 === 0;
  for (let i = 0; i < line.length; i += 1) { const c = line[i]; if (even && (c === '"' || c === '“' || c === '”')) open = c === '"' ? !open : c === '“'; if (c === '|' && !open && (/\s/.test(line[i - 1] || ' ') || /\s/.test(line[i + 1] || ' '))) out.push(''); else out[out.length - 1] += c; }
  return out.map((x) => x.trim());
}
const EMPTY = /^(?:[-–—]+|n\/?a|none|nothing|no|no one|nobody|leave out|left out|\(none\))[.\s]*$/i;
// The lines of the form as { key, text }. A line without a key goes on where the one before it stopped; under a key that stands
// alone, each bullet is a line of its own. What is said to be empty is left out.
export function entries(text, keys) {
  const out = []; let alone = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || /^(?:```\w*|-{3,}|#+\s*(?:the )?review.*)$/i.test(line)) continue;
    const bullet = /^(?:[-*•>]|\d+[.)])\s+/.exec(line)?.[0] || '', m = /^[*_`]{0,3}([a-z]+)[*_`]{0,3}\s*:[*_`]{0,3}\s*(.*)$/i.exec(line.slice(bullet.length)), said = m?.[1].toLowerCase(), key = keys.includes(said) ? said : keys.includes(said?.replace(/s$/, '')) ? said.replace(/s$/, '') : '';
    if (key) { alone = m[2].trim() ? '' : key; if (m[2].trim()) out.push({ key, text: m[2].trim() }); } else if (alone) { out.push({ key: alone, text: line.slice(bullet.length) }); if (!bullet) alone = ''; } else if (m && /^[a-z]/.test(m[1]) && !/^\/\//.test(m[2])) out.push({ key: said, text: m[2], unknown: true }); else if (out.length) out.at(-1).text += ` ${line}`;
  }
  return out.filter((e) => e.unknown || !EMPTY.test(e.text));
}
// Which statement is what: "1-2 ask, 3 complaint and rule, 4: context". A number may be several things.
export function cover(text, most, kinds) {
  const out = new Map(); let waiting = [];
  const range = (a, b) => { const n = []; for (let i = +a; i <= Math.min(+(b || a), most); i += 1) if (i >= 1) n.push(i); return n; };
  if (/^\W*all\b/i.test(text)) text = text.replace(/^\W*all\b/i, `1-${most}`);
  for (const m of text.matchAll(/(\d+)(?:\s*(?:[-–—]|to)\s*(\d+))?|[a-z]+/gi)) {
    if (m[1]) { if (waiting.done) waiting = []; waiting.push(...range(m[1], m[2])); for (const n of range(m[1], m[2])) if (!out.has(n)) out.set(n, new Set()); continue; }
    const w = m[0].toLowerCase(), kind = kinds.find((k) => w === k || w === `${k}s`); if (!kind) continue;
    for (const n of waiting) out.get(n).add(kind); waiting.done = true;
  }
  return out;
}
