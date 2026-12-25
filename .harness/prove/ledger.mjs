// The project's memory of its own work: problems with every attempt at them, their causes, and guesses.
// Append-only files that live in git, so nothing is rewritten and branches merge cleanly.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { touch } from './guard.mjs';
import { appendLine, cost, LEDGER, newId, now, Problem, read, readLines, ROOT, sha, STATE, withLock, write } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

const WORK = path.join(LEDGER, 'work.jsonl');
export const NOW = path.join(LEDGER, 'NOW.md');
const fresh = (kind) => newId(kind, readLines(WORK).flatMap((e) => [e.id, e.cid]));
const put = (e) => { withLock('ledger', () => appendLine(WORK, { at: now(), ...e })); return e; };
const pct = (n) => `${Math.round(n * 10) / 10}%`;
const git = (...args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim(); } catch { return ''; } };

// Everything in the ledger, put together per problem and per guess.
export function load() {
  const problems = new Map(), guesses = new Map(), decisions = [];
  for (const e of readLines(WORK)) {
    if (e.t === 'problem') problems.set(e.id, { id: e.id, title: e.title, target: e.target, measure: e.measure, from: e.from, at: e.at, tries: [], causes: new Map(), done: null });
    const p = problems.get(e.id);
    if (e.t === 'try' && p) p.tries.push(e);
    if (e.t === 'cause' && p) p.causes.set(e.cid, { cid: e.cid, of: e.of || '', text: e.text, proof: e.proof || '', state: 'open' });
    if (e.t === 'cause-state' && p?.causes.has(e.cid)) Object.assign(p.causes.get(e.cid), { state: e.state, stateProof: e.proof });
    if (e.t === 'done' && p) p.done = e;
    if (e.t === 'reopen' && p) p.done = null;
    if (e.t === 'guess') guesses.set(e.id, { ...e, state: 'open' });
    if (e.t === 'guess-state' && guesses.has(e.id)) Object.assign(guesses.get(e.id), { state: e.state, evidence: e.evidence });
    if (e.t === 'decision') decisions.push(e);
  }
  return { problems, guesses, decisions };
}
const pick = (mapOf, id, what) => {
  const key = String(id || '');
  const hit = mapOf.get(key) || [...mapOf.values()].filter((x) => x.id.toLowerCase().endsWith(key.toLowerCase()) && key.length >= 4)[0];
  if (!hit) throw new Problem(`No ${what} "${id}". Open: ${[...mapOf.values()].filter((x) => !x.done && x.state !== 'dead').map((x) => x.id).join(', ') || 'none'}.`);
  return hit;
};
const best = (p) => p.tries.reduce((b, t) => (!b || t.score >= b.score ? t : b), null);

export function start(title, { target, measure } = {}) {
  if (!title) throw new Problem('Give the problem in one line.');
  if (!target || !measure) throw new Problem('Say what perfect looks like (--target "...") and how closeness to it is measured (--measure "a command, a count or a comparison"). Without a measure, no attempt can be judged.');
  const open = [...load().problems.values()].find((p) => !p.done && p.title.toLowerCase() === title.toLowerCase());
  if (open) return `${open.id} is already open for this. ${status(open)}`;
  const id = fresh('P');
  const e = put({ t: 'problem', id, title, target, measure, from: keepState(`${id}/0`) });
  return `${e.id} opened. After every attempt: h try log ${e.id} "<what you changed>" --score <0-100> --by "<how you measured it>" --gaps "<what is still wrong; next gap>"`;
}

// Records an attempt and answers with what to do next. The state is kept, never thrown away.
export function log(id, change, { score, by, gaps = '', better = '' } = {}) {
  const p = pick(load().problems, id, 'problem');
  if (!change) throw new Problem('Say what this attempt changed.');
  const s = Number(score);
  if (score === undefined || score === true || Number.isNaN(s) || s < 0 || s > 100) throw new Problem(`Give --score from 0 to 100: how close this came to "${p.target}", measured by ${p.measure}.`);
  if (!by || by === true) throw new Problem('Give --by: the command, count or comparison that produced the score. A score without one is a guess.');
  const list = String(gaps === true ? '' : gaps).split(/\s*;\s*/).filter(Boolean);
  // A folder that is a git repository always keeps its state; when git fails to write it, the attempt is refused, not logged without it.
  // Retries are bounded by time as well: a commit of a large folder takes long, and the ledger lock is not held meanwhile.
  let snap = commitState(p.id);
  const until = Date.now() + 5000;
  for (let tries = 1; !snap && Date.now() < until && tries < 5 && git('rev-parse', '--git-dir'); tries += 1) snap = commitState(p.id);
  if (!snap && git('rev-parse', '--git-dir')) throw new Problem(`Could not keep the state of this attempt: git failed to write it. Nothing was logged; try again.`);
  // Two may log an attempt at the same moment. The number, and with it the name of the kept state, belongs to one of them.
  return withLock('ledger', () => {
    const there = load().problems.get(p.id), n = there.tries.length + 1;
    if (snap) keptOrRefused(`${p.id}/${n}`, snap);
    appendLine(WORK, { at: now(), t: 'try', id: p.id, n, change, score: s, by, gaps: list, better: better === true ? '' : better, snap });
    return advise({ p: there, n, s, before: best(there), last: there.tries.at(-1), list, better, snap });
  });
}

// Keeps the state of all tracked and new files as a commit that no branch shows and nothing deletes.
// Another git process may hold the lock of the ref for a moment. The ref is checked after every try, so a kept state is never
// taken for kept without being there: when it is still missing after the last try (at most 100 tries, within 2 seconds), the caller gets a Problem.
const nameState = (name, commit) => {
  const until = Date.now() + 2000;
  for (let tries = 0; tries < 100; tries += 1) {
    git('update-ref', `refs/harness/${name}`, commit);
    if (git('rev-parse', '--verify', '-q', `refs/harness/${name}`) === commit) return true;
    if (Date.now() >= until) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  return false;
};
const keptOrRefused = (name, commit) => { if (!nameState(name, commit)) throw new Problem(`Could not keep the state of ${name} as refs/harness/${name}: git kept holding its lock. Nothing was logged; try again.`); return commit; };
export function keepState(name) { const commit = commitState(name); if (commit) keptOrRefused(name, commit); return commit; }
function commitState(name) {
  const index = path.join(STATE, `index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const at = (...args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env, maxBuffer: Infinity }).trim(); } catch { return ''; } };
  const top = git('rev-parse', '--git-path', 'index');
  if (!top) return '';
  try {
    fs.mkdirSync(STATE, { recursive: true });
    // The copy keeps its age: by that git knows which files may have changed in the moment the index was written, and looks at
    // their content. A younger copy would hide an edit that left the size as it was.
    const from = path.resolve(ROOT, top), was = fs.statSync(from, { throwIfNoEntry: false });
    if (was) { fs.copyFileSync(from, index); fs.utimesSync(index, was.atime, was.mtime); }
    at('add', '-A', '--', '.');
    const tree = at('write-tree');
    if (!tree) return '';
    const head = git('rev-parse', '--verify', 'HEAD');
    const commit = at('-c', 'user.name=harness', '-c', 'user.email=harness@localhost', 'commit-tree', tree, ...(head ? ['-p', head] : []), '-m', `Snapshot ${name}`);
    touch('snap');
    return commit;
  } finally { fs.rmSync(index, { force: true }); }
}
export function snap(text) {
  const id = fresh('S');
  const commit = keepState(id);
  if (!commit) throw new Problem('This folder is not a git repository, so there is nothing to keep the state in. Run "git init" first, or copy the files yourself.');
  put({ t: 'snap', id, text: text || '', commit });
  return `Kept as refs/harness/${id}. See what differs: git diff refs/harness/${id}. Bring a file back: git checkout refs/harness/${id} -- <file>`;
}

function advise({ p, n, s, before, last, list, better }) {
  const out = [];
  const gain = last ? s - last.score : null;
  const openCauses = [...p.causes.values()].filter((c) => c.state === 'open');
  out.push(`${p.id} attempt ${n}: ${pct(s)} of "${p.target}"${gain === null ? '' : ` (${gain >= 0 ? '+' : ''}${Math.round(gain * 10) / 10} points on attempt ${n - 1}${before && before.n !== last.n ? `, best was ${pct(before.score)} in attempt ${before.n}` : ''})`}.`);
  if (s >= 100) {
    out.push(openCauses.length ? `The target is met, but these causes are still open: ${openCauses.map((c) => `${c.cid} ${c.text}`).join('; ')}. Fix or refute them before you close it.` : `The target is met. Have it checked by someone who didn't make it: the check must fail when the change is taken out. Then: h try done ${p.id} "<what solved it>" --by "<the check>"`);
    return out.join('\n');
  }
  const least = need('attempt.gain');
  const flat = gain !== null && gain < least;
  // Two attempts in a row without a real gain: the method is at its end, whatever the count.
  const stuck = flat && p.tries.length > 1 && last.score - p.tries.at(-2).score < least;
  const worse = before && s < before.score;
  if (n === 1) out.push(`This is not a failure: ${pct(s)} is already there. Keep it, do not revert.${list.length ? ` Close these gaps next: ${list.join('; ')}.` : ' List what is still wrong with --gaps next time.'}`);
  else if (worse) out.push(`Attempt ${before.n} came closer. Take back only what made it worse: compare with "git diff refs/harness/${p.id}/${before.n}" and restore single files with "git checkout refs/harness/${p.id}/${before.n} -- <file>". Then change the method, not the details.`);
  else if (flat) out.push('No real gain. More of the same will not get there. Change the method, not the details.');
  else out.push(`This direction works, so keep the state.${list.length ? ` Remaining gaps: ${list.join('; ')}.` : ''} Before you go on, name one different way that could beat it${better ? '' : ' (record it with --better)'} and try whichever is cheaper to test first.`);
  if (stuck || n >= need('attempt.stepBack')) {
    const roots = [...p.causes.values()].filter((c) => c.state === 'root' || c.isRoot);
    out.push(`${stuck ? 'Two attempts brought no gain' : `Attempt ${n}`}: step back before the next one.`,
      '1. Send somebody to search the internet, the docs and the source for how others solved this. Give them the target, the attempts and their scores.',
      `2. ${roots.length ? 'Look again at the causes' : 'Find the root'}: h why ${p.id} "<cause>" --of <cause it explains> --proof "<path:line or command>", until a cause has none behind it. Fix every one you find on the way.`,
      `3. Write at least three guesses that would explain the remaining gap, one of them far-fetched, each with its cheapest disproof: h guess add "<guess>" --test "<check>" --for ${p.id}. Kill the cheapest first.`,
      `4. Give the next attempt to somebody who has seen none of this, with: h try brief ${p.id}`);
  }
  return out.join('\n');
}

// The handover to fresh eyes: the measured state, word for word, without anyone's story about it.
export function brief(id) {
  const p = pick(load().problems, id, 'problem');
  const b = best(p), dead = [...load().guesses.values()].filter((g) => g.for === p.id && g.state === 'dead');
  const causes = [...p.causes.values()], open = causes.filter((c) => c.state === 'open' || c.state === 'root');
  return [`${p.id}: ${p.title}`, `Perfect looks like this: ${p.target}`, `Closeness is measured by: ${p.measure}`,
    p.tries.length ? `Tried so far, not to be repeated:\n${p.tries.map((t) => `- ${t.change}: ${pct(t.score)}${t.gaps.length ? `, still wrong: ${t.gaps.join('; ')}` : ''}`).join('\n')}` : 'Nothing has been tried yet.',
    b?.snap && p.from ? `The closest attempt reached ${pct(b.score)}. Its changes: git diff refs/harness/${p.id}/0 refs/harness/${p.id}/${b.n}. They are unverified: they came close and may still contain the mistake.` : '',
    open.length ? `Causes still open:\n${open.map((c) => `- ${c.cid} ${c.text}${c.proof ? ` (${c.proof})` : ' (no proof yet)'}`).join('\n')}` : '',
    dead.length || causes.some((c) => c.state === 'refuted') ? `Ruled out:\n${[...dead.map((g) => `- ${g.text} (${g.evidence})`), ...causes.filter((c) => c.state === 'refuted').map((c) => `- ${c.text} (${c.stateProof})`)].join('\n')}` : '',
    'The report gives the new score, how it was measured, and what is still wrong.'].filter(Boolean).join('\n');
}

export function done(id, how, { by, anyway } = {}) {
  const p = pick(load().problems, id, 'problem');
  const b = best(p);
  const open = [...p.causes.values()].filter((c) => c.state === 'open');
  if (!anyway) {
    if (!how || !by || by === true) throw new Problem(`Say what solved it and how that was checked: h try done ${p.id} "<what solved it>" --by "<check and result>"`);
    if (open.length) throw new Problem(`Causes still open: ${open.map((c) => `${c.cid} ${c.text}`).join('; ')}. Fix them (h why ${p.id} --fixed <cause> --proof "...") or refute them (--refuted).`);
    if (b && b.score < 100) throw new Problem(`The best attempt reached ${pct(b.score)}. Log the attempt that reached the target first, or close it with --anyway "<reason>" and the gap stays on record.`);
  }
  put({ t: 'done', id: p.id, how: how || '', by: by === true ? '' : by || '', anyway: anyway === true ? 'no reason given' : anyway || '' });
  return `${p.id} closed after ${p.tries.length} attempt${p.tries.length === 1 ? '' : 's'}. If it taught something that will matter again, record it: h learn "<rule>" --when "<situation>" --proof "<evidence>"`;
}
export function reopen(id, why) { const p = pick(load().problems, id, 'problem'); put({ t: 'reopen', id: p.id, why: why || '' }); return `${p.id} is open again.`; }

// The chain of causes behind a problem. A root is a cause with nothing behind it, and it needs proof.
export function why(id, text, o = {}) {
  const p = pick(load().problems, id, 'problem');
  const cause = (cid) => p.causes.get(cid) || [...p.causes.values()].find((c) => c.cid.endsWith(cid)) || (() => { throw new Problem(`No cause "${cid}" in ${p.id}.`); })();
  for (const [flag, state] of [['fixed', 'fixed'], ['refuted', 'refuted'], ['root', 'root']]) {
    if (!o[flag] || (flag === 'root' && o[flag] === true)) continue;
    if (!o.proof || o.proof === true) throw new Problem(`Give --proof for "${flag}".`);
    const c = cause(o[flag]);
    put({ t: 'cause-state', id: p.id, cid: c.cid, state, proof: o.proof });
    return state === 'root' ? `${c.cid} is a root: nothing is behind it. Fix it there, then mark it --fixed.` : `${c.cid} ${state}.`;
  }
  if (!text) return tree(p);
  const of = o.of ? cause(o.of).cid : '';
  const e = put({ t: 'cause', id: p.id, cid: fresh('C'), of, text, proof: o.proof === true ? '' : o.proof || '' });
  return `${e.cid} recorded${of ? ` behind ${of}` : ''}${e.proof ? '' : ' without proof, so it is still a guess'}. Ask why ${e.cid} happens: h why ${p.id} "<cause>" --of ${e.cid}. If nothing is behind it: h why ${p.id} --root ${e.cid} --proof "..."`;
}
function tree(p) {
  const all = [...p.causes.values()];
  if (!all.length) return `${p.id} has no causes recorded yet.`;
  const out = [`${p.id} ${p.title}`];
  const walk = (of, ind) => { for (const c of all.filter((x) => x.of === of)) { out.push(`${ind}${c.cid} [${c.state}] ${c.text}${c.proof ? ` (${c.proof})` : ' (no proof)'}`); walk(c.cid, `${ind}  `); } };
  walk('', '  ');
  return out.join('\n');
}

export const guess = {
  add(text, { test, for: f } = {}) {
    if (!text) throw new Problem('Give the guess.');
    if (!test || test === true) throw new Problem('Give --test: the cheapest check that would prove this guess wrong.');
    const e = put({ t: 'guess', id: fresh('G'), text, test, for: f === true ? '' : f || '' });
    return `${e.id} recorded as a guess, not a fact. Try to disprove it: ${test}. Then: h guess kill ${e.id} "<evidence>" or h guess confirm ${e.id} "<evidence>"`;
  },
  settle(id, state, evidence) {
    const g = pick(load().guesses, id, 'guess');
    if (!evidence) throw new Problem('Give the evidence: a command and its result, or path:line.');
    put({ t: 'guess-state', id: g.id, state, evidence });
    const open = [...load().guesses.values()].filter((x) => x.state === 'open' && x.for === g.for);
    return state === 'dead' ? `${g.id} is dead. What does the evidence rule out or point to? ${open.length ? `Next: ${open[0].id} ${open[0].text} (test: ${open[0].test})` : 'No open guess is left. Write new ones from what is now known.'}` : `${g.id} confirmed. It counts as a fact from now on.`;
  },
  list(all) {
    const rows = [...load().guesses.values()].filter((g) => all || g.state === 'open');
    return rows.length ? rows.map((g) => `${g.id} [${g.state}]${g.for ? ` ${g.for}` : ''} ${g.text} | ${g.state === 'open' ? `test: ${g.test}` : g.evidence}`).join('\n') : 'No open guesses.';
  },
};

export function decide(text, whyText) { if (!text) throw new Problem('Give the decision in one line.'); put({ t: 'decision', text, why: whyText || '' }); return 'Recorded.'; }

export function status(p) {
  const b = best(p), l = p.tries.at(-1);
  const causes = [...p.causes.values()].filter((c) => c.state === 'open' || c.state === 'root').length;
  return `${p.id} ${p.title}: ${p.tries.length ? `${p.tries.length} attempt${p.tries.length === 1 ? '' : 's'}, best ${pct(b.score)}${l.gaps.length ? `, gaps: ${l.gaps.join('; ')}` : ''}` : 'no attempt yet'}${causes ? `, ${causes} open cause${causes === 1 ? '' : 's'}` : ''}`;
}
export function show(id) {
  const p = pick(load().problems, id, 'problem');
  const g = [...load().guesses.values()].filter((x) => x.for === p.id);
  return [`${p.id} ${p.title}${p.done ? ` (closed: ${p.done.how || p.done.anyway})` : ''}`, `Target: ${p.target}`, `Measured by: ${p.measure}`,
    ...p.tries.map((t) => `${t.n}. ${pct(t.score)} ${t.change} [${t.by}]${t.gaps.length ? ` gaps: ${t.gaps.join('; ')}` : ''}${t.better ? ` better idea: ${t.better}` : ''}`),
    p.causes.size ? tree(p).split('\n').slice(1).join('\n') : '', ...g.map((x) => `${x.id} [${x.state}] ${x.text}${x.evidence ? ` | ${x.evidence}` : ''}`)].filter(Boolean).join('\n');
}
export function open() {
  const { problems, guesses } = load();
  return { problems: [...problems.values()].filter((p) => !p.done), guesses: [...guesses.values()].filter((g) => g.state === 'open') };
}

// What a session needs to carry on: the hand-written state, open problems, guesses and decisions, newest first.
export function resume(budget = value('answer.size') ?? Infinity) {
  const { problems, guesses } = open();
  const { decisions } = load();
  const text = (read(NOW) || '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const rows = [
    ...(text ? [text] : []),
    ...problems.reverse().map((p) => `Open problem ${status(p)}`),
    ...guesses.reverse().map((g) => `Untested guess ${g.id} ${g.text} (test: ${g.test})`),
    ...decisions.reverse().map((d) => `Decided ${d.at.slice(0, 10)}: ${d.text}${d.why ? ` (${d.why})` : ''}`),
  ];
  const out = [];
  let used = 0;
  for (const r of rows) { used += cost(r); if (out.length && used > budget) { out.push(`INCOMPLETE: ${out.length} of ${rows.length} shown. All: h now --budget <tokens>`); break; } out.push(r); }
  return out.join('\n');
}
export function setNow(text) { write(NOW, `${text.trim()}\n`); return `Saved. Every new session starts from this, and every mind whose memory was condensed.`; }
