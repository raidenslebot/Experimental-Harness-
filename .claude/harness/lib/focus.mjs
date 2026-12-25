// What the tokens go to: improving the harness, or the work the user wants. Tier 1 says what it is working on, and the
// real use is counted from the transcripts, so the share it set after the last review can be kept.
import path from 'node:path';
import { config } from './config.mjs';
import { transcriptDirs, transcripts } from './meter.mjs';
import { lastReview } from './tier0.mjs';
import { events } from './transcript.mjs';
import { appendLine, Problem, readLines, STATE } from './util.mjs';
import fs from 'node:fs';

const LOG = path.join(STATE, 'focus.jsonl');
// In the Agnostic Harness's own folder all work is work on the harness.
export const isHarnessProject = () => config().harness === 'Agnostic Harness' && !config().agnostic;
const log = () => readLines(LOG);
export const focus = () => (isHarnessProject() ? 'harness' : log().at(-1)?.to || 'work');
export function setFocus(to, what) {
  if (!['harness', 'work'].includes(to)) throw new Problem('Write: h focus harness "<what>" or h focus work "<what>"');
  appendLine(LOG, { at: Date.now(), to, what: what || '' });
  return `Tokens count as ${to === 'harness' ? 'improving the harness' : 'the user\'s work'} from now on. ${shareText()}`;
}
const at = (ms, rows) => { let f = 'work'; for (const r of rows) { if (r.at > ms) break; f = r.to; } return f; };

// Tokens since the last review by what they went to. An agent counts as what it was started for.
export function shares(since = Date.parse(lastReview()?.at || 0) || 0) {
  const out = { harness: 0, work: 0 };
  const all = isHarnessProject(), rows = log();
  for (const dir of transcriptDirs()) for (const f of transcripts(dir)) {
    if (fs.statSync(f).mtimeMs < since) continue;
    const agent = /[\\/]subagents[\\/]|[\\/]agent-/.test(f);
    let begun = 0;
    const byId = new Map();
    for (const e of events(f)) {
      const t = Date.parse(e.timestamp);
      if (!begun && t) begun = t;
      const u = e.type === 'assistant' && e.message?.usage;
      if (!u || t < since) continue;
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
  return `Since the last review ${got}% of ${Math.round(sum / 1000)}k new tokens went to the harness${r ? `; you set ${r.share}%, with the ${r.first} first` : ''}.`;
}
// Why no more work agents may start right now, or an empty string.
export function behind() {
  const r = lastReview();
  if (!r || isHarnessProject() || focus() === 'harness' || !r.share) return '';
  const s = shares(), sum = s.harness + s.work;
  if (r.first === 'harness' && !s.harness) return `After the last message you decided that the harness comes first: ${r.next}. Start there: node .claude/h.mjs focus harness "<what>", then node .claude/h.mjs improve`;
  if (sum && (s.harness / sum) * 100 < r.share) return `${shareText(s)} Improve the harness until the share is met: node .claude/h.mjs focus harness "<what>", then node .claude/h.mjs improve. If the user has said otherwise since, review that message; it sets a new share.`;
  return '';
}
