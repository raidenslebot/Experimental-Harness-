// Taking over. A conversation or a project that lived without the harness knows things no file says. They are drawn out
// before anything can fade, checked against the files, and kept; whoever is at work stays at work.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { follow } from '../core/transcript.mjs';
import { appendLine, HOME, now, plural, Problem, read, readJson, readLines, rel, STATE, words, write, writeJson } from '../core/util.mjs';
import { checkText } from '../prove/check.mjs';
import { decide, resume, setNow, start as openProblem } from '../prove/ledger.mjs';
import { add as addLesson } from '../prove/lessons.mjs';
import { leader } from '../lead/leader.mjs';
import { noteAgent } from '../lead/minds.mjs';
import { logError, seen } from '../run/memo.mjs';
import { typed } from '../run/systems/human.mjs';
import { hear } from './record.mjs';

const mark = (s) => path.join(STATE, 'conversations', `${s}.json`);
// A damaged mark still says that this conversation was met: taking it over a second time would bring all the orders again.
export const known = (s) => readJson(mark(s), null, () => ({ at: now(), how: 'began here' }));
// Called at every start and with every message. A conversation that began under the harness is only noted. "saying" is the
// message that is just coming in: the app may have written it down already, and it is recorded on its own way.
export function meet({ session, transcript, saying = '' }, started) {
  if (!session || known(session)) return '';
  const said = [], f = transcript ? follow(transcript, (x) => { const m = typed(x, session); if (m) said.push(m); }) : null;
  if (!f?.steps.size) { if (started) writeJson(mark(session), { at: now(), how: 'began here' }); return ''; }
  const last = said.at(-1); if (last && saying && last.text === saying.trim() && Date.now() - Date.parse(last.at) < 12e4) said.pop();
  return takeOver({ session, transcript, f, said });
}
export const orders = () => (read(path.join(import.meta.dirname, '..', 'host', 'style.md')) || '').replace(/^---[\s\S]*?---\s*/, '');
function takeOver({ session, transcript, f, said }) {
  // Everything the human ever said here, in order. These wait for a review without holding up the work. What comes after is
  // read from where this ended.
  const fresh = hear(said, { session, source: 'import' }); write(seen(session, 'scan'), String(f.from));
  // A second copy costs room, and there may be none: the app's own record stays where it is either way.
  const to = path.join(STATE, 'conversations', `${session}.jsonl`); let kept = transcript;
  try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(transcript, to, fs.constants.COPYFILE_FICLONE); kept = to; } catch (e) { fs.rmSync(to, { force: true }); logError(e, 'the copy of a conversation'); }
  // Whoever is at work stays at work, protected like everybody else.
  const dir = path.join(transcript.replace(/\.jsonl$/, ''), 'subagents'), minds = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.meta.json')) : []) {
    const meta = readJson(path.join(dir, f), {}), id = f.slice(6, -10), i = { agent_id: id, agent_type: meta.agentType || '?', session_id: session, transcript_path: transcript };
    if (!meta.finished && !meta.stoppedByUser) noteAgent('start', i, { task: meta.description });
    minds.push(`${id} (${meta.agentType}, "${meta.description || ''}", ${meta.finished ? 'finished, can go on' : meta.stoppedByUser ? 'stopped' : 'at work'}, ${plural(follow(path.join(dir, f.replace('.meta.json', '.jsonl'))).steps.size, 'step')})`);
  }
  const count = new Map();
  for (const c of f.calls) if (/^(?:Read|Edit|Write)$/.test(c.name) && c.input.file_path) { const k = rel(c.input.file_path), n = count.get(k) || { r: 0, w: 0 }; if (c.name === 'Read') n.r += 1; else n.w += 1; count.set(k, n); }
  const files = [...count].sort((a, b) => b[1].w * 3 + b[1].r - a[1].w * 3 - a[1].r), good = [...new Set(f.calls.filter((c) => /^(?:Bash|PowerShell)$/.test(c.name) && c.ok && /test|build|check|run|verify/i.test(c.input.command || '')).map((c) => String(c.input.command).split('\n')[0]))].slice(-12);
  writeJson(path.join(HOME, 'ledger', 'harvest', `${session}.json`), { at: now(), steps: f.steps.size, messages: said.length, minds, files: files.map(([p, n]) => ({ path: p, ...n })), commands: good, facts: 0 });
  writeJson(mark(session), { at: now(), how: 'taken over', harvested: false });
  return `This conversation is older than the harness that now runs this project, and from here on it leads: you are tier 1 of ${config().harness}. Nothing is lost by that. The whole conversation is kept word for word (${rel(kept)}), ${plural(fresh.length, 'message')} of the human are on record, and whoever is at work goes on.
Before this memory can fade, hand over what you learned here and what no file says. Draw on all of it, one line each, as the text of h harvest:
fact: what is true here | path:line, file or command that shows it
trap: what goes wrong and how to avoid it | what showed it
rule: what the human wants or never wants | their words
decision: what was settled | why
open: what is unfinished, and what perfect looks like
next: the very next step
Every line is checked against the files, because some of what was true has changed since. What no longer holds comes back to you.
${files.length ? `Files this conversation worked on most: ${files.slice(0, 12).map(([p]) => p).join(', ')}` : ''}
${minds.length ? `Minds from before, still reachable with SendMessage under their id: ${minds.join('; ')}. Give a name to those whose knowledge is worth keeping: h adopt <id> "<Name>" --tier <tier> --field "<what they know>"` : ''}

${orders()}`.trim();
}
export async function harvest(text, who) {
  // A command in a shell says itself whose it is; without that it is the conversation that leads, or the last one seen.
  const session = who.session || process.env.CLAUDE_CODE_SESSION_ID || leader()?.session || readLines(path.join(STATE, 'transcripts.jsonl')).at(-1)?.session, m = session ? known(session) : null;
  if (!text?.trim()) throw new Problem('Give the lines as the text: fact, trap, rule, decision, open, next. One per line, with " | " before the proof.');
  const good = [], bad = [];
  const id = (t) => words(t).slice(0, 5).join('-').slice(0, 60);
  for (const line of text.split('\n')) {
    const k = /^\s*(?:-\s*)?(fact|trap|rule|decision|open|next)\s*:\s*(.+)$/i.exec(line);
    if (!k) { if (line.trim()) bad.push(`Not understood: ${line.trim()}`); continue; }
    const [what, ...rest] = k[2].split(/\s+\|\s+/), proof = rest.join(' | '), kind = k[1].toLowerCase();
    try {
      if (kind === 'fact' || kind === 'trap') {
        if (!proof) throw new Problem('no proof after the " | "');
        const wrong = await checkText(`${what} (${proof})`, { hedges: false });
        if (wrong.length) throw new Problem(wrong.join(' '));
        addLesson(what.replace(/([.!?])\s+(?=\S)/g, '; '), { id: id(what), when: `${kind === 'trap' ? 'before ' : ''}${words(`${what} ${proof}`).slice(0, 14).join(' ')}`, proof, status: 'candidate' });
      } else if (kind === 'rule') addLesson(what.replace(/([.!?])\s+(?=\S)/g, '; '), { id: id(what), when: words(what).join(' '), proof: `the human: ${proof || 'said earlier in this conversation'}`, status: 'trusted', force: true });
      else if (kind === 'decision') decide(what, proof || 'settled before the harness came');
      else if (kind === 'open') openProblem(what, { target: proof || what, measure: 'the human says it is right' });
      else setNow(`${(resume() || '').split('\n')[0] ? '' : ''}Next: ${what}${proof ? ` (${proof})` : ''}\n`);
      good.push(what);
    } catch (e) { if (!(e instanceof Problem)) throw e; bad.push(`${k[1]}: ${what} -> ${e.message}`); }
  }
  if (session && m && good.length) writeJson(mark(session), { ...m, harvested: true, facts: (m.facts || 0) + good.length });
  appendLine(path.join(HOME, 'ledger', 'harvest', 'lines.jsonl'), { at: now(), session, good: good.length, bad });
  return `${plural(good.length, 'line')} kept${bad.length ? `. These no longer match the files or lack something. Look, correct, and hand them in again, or let them go:\n- ${bad.join('\n- ')}` : '.'}`;
}
export const due = (session) => { const m = known(session); return !!m && m.how === 'taken over' && !m.harvested; };
