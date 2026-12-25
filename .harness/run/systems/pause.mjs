// The human's stop is a stop for everybody. The app ends the turn and every mind with it, so nobody takes a step. But a program
// that still runs in the background wakes tier 1 when it ends, and the work would go on against the stop. So until the human
// writes again, such news waits and comes along with their next message. Nothing is ended here, and nothing is lost.
import path from 'node:path';
import { plural, readJson, STATE, withLock, writeJson } from '../../core/util.mjs';
import { isAutomatic } from '../../human/record.mjs';
import { halted } from '../../lead/bank.mjs';
import { off } from '../../lead/panel.mjs';

// session -> { t: since when, news: what came in and waits }
const FILE = path.join(STATE, 'paused.json'), NEWS = /^\s*<task-notification>/, all = () => readJson(FILE, {});
const change = (session, fn) => withLock('paused', () => { const p = all(), next = fn(p[session]); if (next) p[session] = next; else delete p[session]; writeJson(FILE, p); });
export function interrupt(e) { if (e.main && e.source === 'user') change(e.session_id, (p) => p || { t: Date.now(), news: [] }); return null; }
export function said(e) {
  const text = e.prompt || '', p = all()[e.session_id];
  if (!NEWS.test(text)) {
    // Another program's message is somebody's message too. It gets its answer, and the rest goes on waiting.
    if (!p || !text.trim() || isAutomatic(text)) return null;
    change(e.session_id, () => null);
    if (p.news.length) e.notes.push(`While everything was stopped, ${plural(p.news.length, 'thing')} ended in the background:\n${p.news.join('\n')}`);
    return null;
  }
  // Pressed while tier 1 only waited, the stop sends no event. The minds it ended show it.
  if (!p && off() === null && !halted({ session: e.session_id, transcript: e.transcript_path })) return null;
  change(e.session_id, (x) => ({ t: x?.t || Date.now(), news: [...(x?.news || []), text.trim()] }));
  return { kind: 'paused', block: `Everything is stopped, so this waits until you write: ${/<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1].trim() || 'something ended in the background'}` };
}
