// What the tokens go to: improving the harness, or the work the human wants. Tier 1 says what it is working on, and the
// real use is counted from the transcripts, so the share it set after the last review can be kept.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { isForeign, transcriptDirs, transcripts } from './meter.mjs';
import { lastReview } from '../human/score.mjs';
import { begunAt, events, placeOf } from '../core/transcript.mjs';
import { appendLine, Problem, readLines, short, STATE } from '../core/util.mjs';

const LOG = path.join(STATE, 'focus.jsonl');
// In the Agnostic Harness's own folder all work is work on the harness.
export const isHarnessProject = () => config().harness === 'Agnostic Harness' && !config().agnostic;
const log = () => readLines(LOG);
export const focus = () => (isHarnessProject() ? 'harness' : log().at(-1)?.to || 'work');
export function setFocus(to, what) {
  if (!['harness', 'work'].includes(to)) throw new Problem('Write: h focus harness "<what>" or h focus work "<what>"');
  appendLine(LOG, { at: Date.now(), to, what: what || '' });
  return `From now on tokens count as ${to === 'harness' ? 'improving the harness' : 'the human\'s work'}. ${shareText()}`;
}
const at = (ms, rows) => { let f = 'work'; for (const r of rows) { if (r.at > ms) break; f = r.to; } return f; };

// Tokens since the last review by what it went to. Whoever was started counts as what they were started for.
export function shares(since = Date.parse(lastReview()?.at || 0) || 0) {
  const out = { harness: 0, work: 0 };
  const all = isHarnessProject(), rows = log();
  for (const dir of transcriptDirs()) for (const f of transcripts(dir)) {
    if (fs.statSync(f).mtimeMs < since) continue;
    const agent = /[\\/]subagents[\\/]|[\\/]agent-/.test(f);
    const byId = new Map(), begun = agent ? begunAt(f) : 0;
    for (const e of events(f, { from: placeOf(f, since) })) {
      const t = Date.parse(e.timestamp);
      const u = e.type === 'assistant' && e.message?.usage;
      if (!u || t < since || isForeign(e.message.model)) continue;
      const n = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
      const old = byId.get(e.message.id);
      if (!old || n > old.n) byId.set(e.message.id, { n, t: old?.t || t });
    }
    for (const { n, t } of byId.values()) out[all ? 'harness' : at(agent ? begun : t, rows)] += n;
  }
  return out;
}
export function shareText(s = shares()) {
  const r = lastReview(), sum = s.harness + s.work;
  const got = sum ? Math.round((s.harness / sum) * 100) : 0;
  return `Since the last review ${got}% of ${short(sum)} tokens went to the harness${r ? `; you set ${r.share}%, with the ${r.first} first` : ''}.`;
}
// Why nobody new may start on the human's work right now, or an empty string.
export function behind() {
  const r = lastReview();
  if (!r || isHarnessProject() || focus() === 'harness' || !r.share) return '';
  const s = shares(), sum = s.harness + s.work;
  if (r.first === 'harness' && !s.harness) return `After the last message you decided that the harness comes first: ${r.next}. Start there: h focus harness "<what>", then h improve`;
  if (sum && (s.harness / sum) * 100 < r.share) return `${shareText(s)} Improve the harness until the share is met: h focus harness "<what>", then h improve. If the human has said otherwise since, review that message; it sets a new share.`;
  return '';
}
