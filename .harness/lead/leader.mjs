// Who leads. In a project that wants one leader, one conversation does and every other one that is opened in the same folder
// works as usual behind the same guards: no orders, no reviews, nothing of it counts as the human's word. The human moves the
// lead by writing "harness lead" where they want it. A conversation that serves another program never leads.
import path from 'node:path';
import { config } from '../core/config.mjs';
import { now, readJson, STATE, writeJson } from '../core/util.mjs';
import { once } from '../run/memo.mjs';

const FILE = path.join(STATE, 'leader.json'), mark = (s) => path.join(STATE, 'conversations', `${s}.json`);
const SERVES = /^\s*<project_claude_message\b/;
export const leader = () => readJson(FILE, null);
export const takeLead = (session) => writeJson(FILE, { session, at: now() });
export function isGuest(e) {
  const s = e.session_id; if (!s) return false;
  const l = config().oneLeader ? leader() : null; if (l) return l.session !== s;
  if (e.main && e.name === 'UserPromptSubmit' && SERVES.test(e.prompt || '')) { writeJson(mark(s), { at: now(), how: 'guest' }); return true; }
  if (readJson(mark(s), null)?.how === 'guest') return true;
  if (config().oneLeader && e.main && e.name === 'UserPromptSubmit' && (e.prompt || '').trim() && !/^\s*[</[]/.test(e.prompt)) takeLead(s);
  return false;
}
// Said once, and only to somebody who writes there.
export const welcome = (e) => (e.main && e.name === 'UserPromptSubmit' && !SERVES.test(e.prompt || '') && once(e.session_id, 'guest') ? { systemMessage: 'Another chat of this project leads. This one works as usual, behind the same guards. To lead from here instead, write: harness lead' } : null);
