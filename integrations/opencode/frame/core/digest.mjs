// B1: a large tool result never enters an expensive conversation whole.
// Policy (judge fault 5): never codemode:true nested results; decide by RECEIVING model;
// Claude digests all large results (start N=3000), DeepSeek only shell/webfetch/execute (never read);
// asked-for slices (explicit read range, h more) are never re-digested, only capped with the next range named.
import { hash, short, estTokens } from './util.mjs';

export const DEFAULTS = { claudeN: 3000, deepseekN: 1500, digestTokens: 300, sliceMaxTokens: 8000 };

export function modelKind(model) {
  const p = String(model?.providerID ?? model?.provider ?? '').toLowerCase();
  const id = String(model?.id ?? model?.modelID ?? '').toLowerCase();
  if (p === 'anthropic' || id.startsWith('claude')) return 'claude';
  if (p === 'deepseek' || id.includes('deepseek')) return 'deepseek';
  return p || 'other';
}

export function isSlice(tool, input) {
  const t = String(tool ?? '');
  if (t === 'read' && input && (input.offset !== undefined || input.limit !== undefined)) return true;
  if (t === 'h' && /^\s*more\b/.test(String(input?.cmd ?? ''))) return true;
  return false;
}

export function shouldDigest({ model, tool, codemode, input, text, config = {} }) {
  const c = { ...DEFAULTS, ...config };
  if (codemode === true) return { digest: false, reason: 'codemode-never' };
  if (isSlice(tool, input)) return { digest: false, reason: 'slice' };
  const kind = modelKind(model);
  const tokens = estTokens(text);
  const N = kind === 'claude' ? c.claudeN : c.deepseekN;
  if (tokens <= N) return { digest: false, reason: 'below-threshold', tokens, N, kind };
  if (kind === 'claude') return { digest: true, tokens, N, kind };
  if (['shell', 'webfetch', 'execute'].includes(String(tool))) return { digest: true, tokens, N, kind };
  return { digest: false, reason: 'cheap-model-tool', tokens, N, kind };
}

const ERROR_LINE = /\b(?:error|exception|failed|fail(?:ed|ure)?|assert(?:ion)?|traceback|not ok|ERR!|panic)\b/i;

const MAX_LINE = 240;
function fitLine(line, budget) {
  const s = String(line ?? '');
  const cap = Math.max(0, Math.min(MAX_LINE, budget));
  return s.length > cap ? s.slice(0, Math.max(0, cap - 1)) + '…' : s;
}
function clipHead(lines, budget) {
  const out = []; let used = 0;
  for (const l of lines) {
    let seg = fitLine(l, budget);
    const n = seg.length + 1;
    if (used + n > budget) { if (out.length) break; seg = seg.slice(0, Math.max(0, budget - used)); if (!seg) break; }
    out.push(seg); used += seg.length + 1;
  }
  return out;
}
function clipTail(lines, budget) {
  const out = []; let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    let seg = fitLine(lines[i], budget);
    const n = seg.length + 1;
    if (used + n > budget) { if (out.length) break; seg = seg.slice(0, Math.max(0, budget - used)); if (!seg) break; }
    out.unshift(seg); used += seg.length + 1;
  }
  return out;
}

export function digest(text, { D = DEFAULTS.digestTokens, outPath, sha, tool = 'result', totalLines } = {}) {
  const s = String(text ?? '');
  const h = sha || hash(s);
  const lines = s.split(/\r?\n/);
  const allLines = totalLines ?? lines.length;
  const budget = D * 4;
  const errs = lines.filter((l) => ERROR_LINE.test(l)).slice(0, 6).map((l) => (l.length > 300 ? l.slice(0, 300) + '…' : l));
  const errBudget = Math.min(Math.floor(budget * 0.3), errs.join('\n').length + 80);
  const rest = budget - errBudget - 200;
  const half = Math.max(120, Math.floor(rest * 0.5));
  const head = clipHead(lines, half);
  const tail = clipTail(lines, half);
  const omitted = Math.max(0, allLines - head.length - tail.length);
  const parts = [`[frame digest ${tool}: ${allLines} lines, ${s.length} chars, sha256 ${short(h, 16)}]`];
  if (errs.length) parts.push('error lines:', ...errs);
  parts.push('head:', ...head);
  if (omitted > 0) parts.push(`... ${omitted} lines omitted ...`);
  if (tail.length) parts.push('tail:', ...tail);
  parts.push(`full output saved to ${outPath ?? `state/out/${h}.txt`} (redacted); slice with: h more ${h} <from>-<to> (1-${allLines})`);
  return parts.join('\n');
}

// Cap an explicitly requested slice and name the next range; never digest it.
export function capSlice(tool, input, text, { max = DEFAULTS.sliceMaxTokens } = {}) {
  const s = String(text ?? '');
  if (estTokens(s) <= max) return { capped: false, text: s };
  const maxChars = max * 4;
  const lines = s.split(/\r?\n/);
  const kept = []; let used = 0;
  for (const l of lines) { const n = l.length + 1; if (used + n > maxChars && kept.length) break; kept.push(l); used += n; }
  if (String(tool) === 'read') {
    const start = Number(input?.offset) || 1;
    const limit = Number(input?.limit) || kept.length;
    const nextOffset = start + kept.length;
    const nextLimit = Math.max(1, Math.min(limit, lines.length));
    return { capped: true, text: kept.join('\n') + `\n[frame slice capped at ${max} tokens; next: read offset=${nextOffset} limit=${nextLimit}]`, next: { offset: nextOffset, limit: nextLimit } };
  }
  const m = /^\s*more\s+(\S+)\s+(\d+)\s*-\s*(\d+)/.exec(String(input?.cmd ?? ''));
  const id = m?.[1] ?? '<sha>';
  const from = m ? Number(m[2]) : 1;
  const nextFrom = from + kept.length;
  const nextTo = m ? Math.min(Number(m[3]), nextFrom + Math.max(1, kept.length) - 1) : nextFrom + kept.length - 1;
  return { capped: true, text: kept.join('\n') + `\n[frame slice capped at ${max} tokens; next: h more ${id} ${nextFrom}-${nextTo}]`, next: { from: nextFrom, to: nextTo } };
}

export const readKey = (input) => `${String(input?.path ?? '')}|${input?.offset ?? ''}|${input?.limit ?? ''}`;
