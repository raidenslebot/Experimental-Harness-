// Listening to the user, called tier 0. Every message they write is recorded word for word, measured against how they
// usually write, reviewed by tier 1 and answered with a score from 1 to 1000. The code records, compares and checks;
// tier 1 judges. A rise counts only after a reader who knows neither the score nor the reasons has reached it too.
import path from 'node:path';
import { add as addLesson, alike, bag } from './lessons.mjs';
import { appendLine, HARNESS, LEDGER, now, plural, Problem, readJson, readLines, STATE, tokens, withLock, writeJson } from './util.mjs';
import { value } from './values.mjs';
import { compare, MEANING, measure, WARNINGS } from '../tier0/signals.mjs';

const DIR = path.join(LEDGER, 'tier0');
const MESSAGES = path.join(DIR, 'messages.jsonl'), REVIEWS = path.join(DIR, 'reviews.jsonl'), ASKS = path.join(DIR, 'asks.jsonl');
const PENDING = path.join(STATE, 'tier0-pending.json'), CONTEXT = path.join(STATE, 'tier0-context.json');
export const charter = () => readJson(path.join(HARNESS, 'tier0', 'charter.json'));
const id = (kind) => `${kind}-${Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0')}`;
export const messages = () => readLines(MESSAGES);
const log = () => readLines(REVIEWS);
export const reviews = () => log().filter((r) => r.by !== 'judge');
export const readings = () => log().filter((r) => r.by === 'judge');
export const lastReview = () => reviews().at(-1) || null;
// The score that stands. A fall counts at once. A rise waits for the independent reading, and the lower of the two stands.
export function score() {
  let s = charter().scale.start;
  for (const r of log()) s = r.by === 'judge' ? r.result : Math.min(s, r.score);
  return s;
}
// Reviews that no independent reader has seen yet.
export const unread = () => { const all = log(); return all.slice(all.findLastIndex((r) => r.by === 'judge') + 1); };
const rising = () => { const s = score(); return unread().filter((r) => r.score > s); };
export const readingDue = () => { const every = value('tier0.audit'); return every !== null && rising().length > 0 && rising().length >= every; };

export function asks() {
  const all = new Map();
  for (const e of readLines(ASKS)) { if (e.t === 'state') { const a = all.get(e.id); if (a) Object.assign(a, { state: e.state, proof: e.proof, settledAt: e.at }); } else all.set(e.id, { ...e, state: 'open' }); }
  return [...all.values()];
}
export const openAsks = () => asks().filter((a) => a.t === 'ask' && a.state === 'open');
export function settle(key, state, proof) {
  const a = asks().find((x) => x.id === key || (key && x.id.endsWith(key)));
  if (!a) throw new Problem(`No request "${key}". Open: ${openAsks().map((x) => `${x.id} ${x.text}`).join('; ') || 'none'}`);
  if (!proof) throw new Problem(`Give the proof that ${a.id} is ${state}: a command and its result, a path, or the user's words.`);
  withLock('tier0', () => appendLine(ASKS, { t: 'state', at: now(), id: a.id, state, proof }));
  return `${a.id} is ${state}.`;
}

// What happened around the next message: stops, refusals, the last answer and when it was given.
export function noteContext(change) { const c = readJson(CONTEXT, {}); writeJson(CONTEXT, { ...c, ...change(c) }); }
export const pending = () => readJson(PENDING, []);
export const clearPending = (ids) => writeJson(PENDING, pending().filter((p) => !ids.includes(p.id)));

// Turns that Claude Code or another program starts are not the user speaking. "<designer>" marks whoever maintains the harness.
export const isAutomatic = (text) => /^\s*<(?:task-notification|cross-session-message|agent-message|system-reminder|system-note|teammate-message|coordinator-relay|designer|wake|local-command|command-name|bash-|user-prompt-submit-hook)|^\s*\[(?:SYSTEM|MESSAGE FROM NON-USER|Request interrupted)|^\s*(?:Caveat: The messages below were generated|This session is being continued from a previous conversation)/i.test(text);

export function record(text, { session = '', at = now(), source = 'hook', attachments = [], whileWorking = false } = {}) {
  const live = source !== 'import';
  const twin = messages().find((m) => m.text === text && (live ? m.session === session && m.at === at : true));
  if (twin) return { message: twin, known: true, measured: measure(twin.text, twin.context) };
  const c = live ? readJson(CONTEXT, {}) : {};
  const context = { gapMinutes: c.answeredAt ? Math.round((Date.parse(at) - Date.parse(c.answeredAt)) / 6e4) : undefined, interrupts: c.interrupts || [], attachments, whileWorking };
  const m = measure(text, context);
  const message = { id: id('M'), at, session, source, text, context, answered: !!c.answeredAt, after: c.answer || '', signals: Object.fromEntries(m.signals.map((s) => [s.id, s.value])) };
  withLock('tier0', () => { appendLine(MESSAGES, message); writeJson(PENDING, [...pending(), { id: message.id, session, at: now() }]); });
  if (live) writeJson(CONTEXT, { ...c, interrupts: [], answeredAt: '', answer: '' });
  return { message, measured: m };
}
// Messages from before the harness existed, one JSON object per line: { "at": "...", "text": "..." }.
export function importMessages(file) {
  const rows = readLines(file).filter((r) => r.text);
  if (!rows.length) throw new Problem(`${file} has no lines of the form {"at":"2026-01-31T12:00:00Z","text":"..."}.`);
  const fresh = rows.map((r) => record(r.text, { at: r.at || now(), source: 'import' })).filter((r) => !r.known);
  return `${plural(fresh.length, 'message')} recorded, ${rows.length - fresh.length} known already. Review them in order, oldest first: node .claude/h.mjs review ${pending()[0]?.id || ''}`;
}

// Earlier messages and requests that sound like this one: the sign that something had to be said twice.
function related(message, own) {
  const least = value('match.same');
  if (least === null) return [];
  const mine = bag(own), rows = [];
  for (const a of asks()) { const b = bag(`${a.text} ${a.quote}`); const covered = [...b].filter((w) => mine.has(w)).length / (b.size || 1); rows.push({ s: Math.max(alike(mine, b), covered), text: `${a.id} [${a.t === 'rule' ? 'standing rule' : a.state}] ${a.text}` }); }
  for (const o of messages()) if (o.id !== message.id && o.at <= message.at) rows.push({ s: alike(mine, o.text), text: `${o.id} (${o.at.slice(0, 10)}) "${o.text}"` });
  return rows.filter((r) => r.s >= least).sort((a, b) => b.s - a.s).map((r) => r.text);
}

export const FORMAT = `cover: 1-2 ask, 3 rule, 4-9 pasted      (every statement number, as ask, rule, praise, complaint, repeat, question, context or pasted)
core: what they want, in one sentence
intent: what they want done about it, and what they are really doing with these words
assumes: what they take for granted      (leave out if nothing)
missing: what they left out, and what that says      (leave out if nothing)
ask: the request | "their words"
rule: short-name: the standing rule or preference | "their words" | when it applies
praise: what about | "their words" | area | clear or implied
complaint: what about | "their words" | area | clear or implied
repeat: what they had to say again | "their words" | id of the earlier message or request
settled: A-id | how this message shows that it is done to their satisfaction
signal: name, name | what it means here, or why it means nothing
bias: how this reading may be wrong, in both directions
cause: part | what in the harness let the complaint happen
score: number | why this number, from the evidence and not from hope
share: percent of the project's tokens for improving the harness until the next review | why
next: harness or work: the first step`;

// What tier 1 sees with a new message. The format comes once per context, because it stays in the conversation.
export function sheet({ message, measured }, { full = true } = {}) {
  const ch = charter(), last = lastReview(), s = score();
  const history = messages().filter((m) => m.id !== message.id && m.at <= message.at).map((m) => m.signals);
  const ranked = compare(measured.signals, history).filter((x) => x.value || (x.rank !== null && x.rank < 0.5));
  const odd = (x) => (x.rank === null ? 0 : Math.abs(x.rank - 0.5));
  const warn = ranked.filter((x) => WARNINGS.includes(x.id) && x.value && x.quotes.length);
  const other = ranked.filter((x) => !warn.includes(x) && odd(x) > 0).sort((a, b) => odd(b) - odd(a));
  const say = (x) => `${x.id}${x.quotes.length ? ` ("${x.quotes.join('", "')}")` : ''}${x.rank === null ? '' : `, ${x.rank >= 0.5 ? 'higher' : 'lower'} than ${Math.round((x.rank >= 0.5 ? x.rank : 1 - x.rank) * 100)}% of their messages`}: ${MEANING[x.id] || ''}`;
  const budget = value('tier0.sheet') ?? Infinity;
  const out = [`Message ${message.id} from the user is recorded and waits for its review, which comes before all other work (.claude/rules/harness.md): node .claude/h.mjs review ${message.id} <<'EOF' ... EOF`];
  if (full) out.push(`The review:\n${FORMAT}`, `Areas: ${ch.areas.join(', ')}. Parts: ${ch.parts.join(', ')}.`, ...ch.scoring);
  out.push(`The score is ${s}${last ? `. Last review: ${last.score}, ${last.why.score}` : ' (the start)'}`);
  out.push(`Statements: ${measured.statements.map((t, i) => `${i + 1} "${t.split(/\s+/).slice(0, 4).join(' ')}"`).join(' ')}${measured.unsureFrom ? ` (from ${measured.unsureFrom} on it may be pasted: the review says who wrote it)` : ''}${measured.pasted.length ? ' (marked pastes are not numbered)' : ''}`);
  const rows = [];
  if (warn.length) rows.push(`These need a "signal", "complaint" or "repeat" line: ${warn.map(say).join('; ')}`);
  if (message.context.interrupts?.length) rows.push(`They stopped the work ${plural(message.context.interrupts.length, 'time')} before this message (${message.context.interrupts.map((i) => i.reason).join(', ')}).`);
  const rel = related(message, measured.own);
  if (rel.length) rows.push('Sounds like something said before:', ...rel);
  const oa = openAsks();
  if (oa.length) rows.push('Still open:', ...oa.map((a) => `${a.id} ${a.text}`));
  if (other.length) rows.push('Unusual for them:', ...other.map(say));
  let used = 0;
  for (const r of rows) { used += tokens(r); if (used > budget) { out.push(`(more: node .claude/h.mjs user facts ${message.id})`); break; } out.push(r); }
  return out.join('\n');
}

const norm = (t) => t.toLowerCase().replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const unquote = (t) => t.trim().replace(/^["“']+|["”']+$/g, '').trim();
function ranges(text, most) {
  const out = new Map();
  for (const part of text.split(/[,;]\s*/)) {
    const m = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*[:=]?\s*([a-z]*)/i.exec(part);
    if (m) for (let i = +m[1]; i <= +(m[2] || m[1]); i += 1) if (i >= 1 && i <= most) out.set(i, m[3].toLowerCase());
  }
  return out;
}
export const guidance = (s) => charter().share.find((g) => s >= g.from && s < g.to) || null;

// Reads a review, checks it against the message and against the charter, and returns every problem at once.
export function parseReview(message, text) {
  const ch = charter(), problems = [], m = measure(message.text, message.context), said = norm(message.text);
  const r = { items: [], why: {}, answers: [], settled: [] };
  const quoted = (kind, q) => { if (!q) problems.push(`${kind}: give their words in quotation marks.`); else if (!said.includes(norm(q))) problems.push(`${kind}: "${q}" is not in the message. Quote it exactly.`); return q; };
  for (const line of text.split(/\r?\n/)) {
    const k = /^\s*([a-z]+)\s*:\s*(.*)$/i.exec(line);
    if (!k || !k[2].trim()) continue;
    const key = k[1].toLowerCase(), all = k[2].trim(), parts = all.split(/\s\|\s/).map((x) => x.trim());
    if (key === 'cover') r.cover = ranges(all, m.statements.length);
    else if (['core', 'intent', 'assumes', 'missing', 'bias'].includes(key)) r[key] = all;
    else if (key === 'cause') { r.part = parts[0].toLowerCase(); r.cause = parts.slice(1).join(' | '); if (!ch.parts.includes(r.part) || !r.cause) problems.push(`cause: write "part | what in it let this happen", with one of these parts: ${ch.parts.join(', ')}.`); }
    else if (key === 'ask') r.items.push({ t: 'ask', text: parts[0], quote: quoted('ask', unquote(parts[1] || '')) });
    else if (key === 'rule') {
      const n = /^([a-z0-9-]+)\s*:\s*(.+)$/i.exec(parts[0]);
      if (!n) problems.push('rule: write it as "short-name: the rule".');
      if (!parts[2]) problems.push(`rule ${n?.[1] || ''}: say when it applies, so that the right agents get it.`);
      r.items.push({ t: 'rule', name: n?.[1].toLowerCase(), text: n?.[2] || parts[0], quote: quoted('rule', unquote(parts[1] || '')), when: parts[2] || '' });
    } else if (key === 'praise' || key === 'complaint') {
      const area = (parts[2] || '').toLowerCase();
      if (!ch.areas.includes(area)) problems.push(`${key}: the area must be one of ${ch.areas.join(', ')}.`);
      r.items.push({ t: key, text: parts[0], quote: quoted(key, unquote(parts[1] || '')), area, clear: !/implied/i.test(parts[3] || '') });
    } else if (key === 'repeat') r.items.push({ t: 'repeat', text: parts[0], quote: quoted('repeat', unquote(parts[1] || '')), of: parts[2] || '' });
    else if (key === 'settled') r.settled.push({ id: parts[0], proof: parts[1] || '' });
    else if (key === 'signal') r.answers.push({ names: parts[0].toLowerCase(), text: parts[1] || '' });
    else if (key === 'score') { r.score = Number(parts[0]); r.why.score = parts.slice(1).join(' | '); }
    else if (key === 'share') { r.share = Number(parts[0].replace('%', '')); r.why.share = parts.slice(1).join(' | '); }
    else if (key === 'next') { const n = /^(harness|work)\s*:\s*(.+)$/i.exec(all); if (n) { r.first = n[1].toLowerCase(); r.next = n[2]; } else problems.push('next: write "harness: ..." or "work: ...".'); }
    else problems.push(`"${key}:" is not a line of the review.`);
  }
  const missing = m.statements.map((s, i) => i + 1).filter((i) => !r.cover?.has(i));
  if (missing.length) problems.push(`cover: ${missing.length === 1 ? 'statement' : 'statements'} ${missing.join(', ')} not covered. Nothing the user says may be skipped.`);
  for (const [i, kind] of r.cover || []) if (['ask', 'rule', 'praise', 'complaint', 'repeat'].includes(kind) && !r.items.some((x) => x.t === kind)) { problems.push(`cover calls statement ${i} "${kind}", but there is no "${kind}:" line.`); break; }
  for (const key of ['core', 'intent', 'bias']) if (!r[key]) problems.push(`${key}: is missing.`);
  const bad = r.items.filter((x) => x.t === 'complaint' || x.t === 'repeat'), good = r.items.filter((x) => x.t === 'praise');
  if (bad.length && !r.cause) problems.push('cause: say what in the harness let this happen. Not "I made a mistake", but which rule, check, value or step was missing or wrong.');
  const answered = r.answers.map((a) => a.names).join(' ');
  const inBad = (q) => bad.some((b) => norm(b.quote).includes(norm(q)) || norm(q).includes(norm(b.quote)));
  for (const s of m.signals) if (WARNINGS.includes(s.id) && s.value && s.quotes.length && !answered.includes(s.id) && !s.quotes.some(inBad)) problems.push(`signal: "${s.id}" ("${s.quotes.join('", "')}") is unanswered. It can hide a complaint.`);
  if (message.context.interrupts?.length && !bad.length && !answered.includes('stopped the work')) problems.push('signal: "stopped the work" is unanswered. Why did they stop it?');

  const { lowest, neutral, highest } = ch.scale, old = score();
  if (!Number.isFinite(r.score) || r.score < lowest || r.score > highest) problems.push(`score: give a number from ${lowest} to ${highest}.`);
  else {
    if (!r.why.score) problems.push('score: say why.');
    if (r.score > old && bad.length && !good.length) problems.push(`score: it can't rise from ${old} to ${r.score} on a message with a complaint and no praise.`);
    if (r.score >= old && old > lowest && bad.some((b) => b.t === 'repeat' || b.clear) && !/not lower because/i.test(r.why.score || '')) problems.push('score: a clear complaint lowers it. If it does not, write "not lower because ..." in the reason.');
    if (r.score > old && !good.length && r.score > neutral) problems.push(`score: without proof that they are happy it can't rise above ${neutral}.`);
    if (r.score > old && !good.length && !message.answered && message.source !== 'import') problems.push('score: nothing was delivered since their last message, so neutrality earns nothing yet.');
    if (r.score < old && !bad.length && old <= neutral && !/\b(?:my own|own fault|found|slipp|I |reading)/i.test(r.why.score || '')) problems.push('score: it falls without a complaint. Say which fault of your own you found.');
  }
  if (!Number.isFinite(r.share) || r.share < 0 || r.share > 100) problems.push('share: give the percentage of tokens for improving the harness.');
  else {
    const g = guidance(Math.min(old, r.score || old));
    if (g?.atLeast && r.share < g.atLeast) problems.push(`share: at ${Math.min(old, r.score || old)} the user's order is: ${g.words} The review says ${r.share}%.`);
    if (!r.why.share) problems.push('share: say why.');
  }
  if (!r.first) problems.push('next: say what comes first, "harness: ..." or "work: ...".');
  return { r, problems };
}

export function review(messageId, text) {
  const message = messages().find((m) => m.id === messageId || (messageId && m.id.endsWith(messageId)));
  if (!message) throw new Problem(`No message "${messageId}". Waiting for a review: ${pending().map((p) => p.id).join(', ') || 'none'}`);
  if (reviews().some((x) => x.id === message.id)) throw new Problem(`${message.id} is already reviewed.`);
  if (!text?.trim()) return `${message.after ? `Your last answer before it:\n${message.after}\n\n` : ''}${message.id} (${message.at}): "${message.text}"\n\n${sheet({ message, measured: measure(message.text, message.context) })}`;
  const { r, problems } = parseReview(message, text);
  if (problems.length) throw new Problem(`Not saved. Fix these and send the whole review again:\n- ${problems.join('\n- ')}`);
  const old = score(), notes = [];
  withLock('tier0', () => {
    for (const x of r.items) if (x.t === 'ask' || x.t === 'rule') { x.id = id('A'); appendLine(ASKS, { t: x.t, at: now(), id: x.id, m: message.id, text: x.text, quote: x.quote, ...(x.name ? { name: x.name, when: x.when } : {}) }); }
    appendLine(REVIEWS, { id: message.id, at: now(), by: 'tier 1', old, score: r.score, share: r.share, first: r.first, next: r.next, core: r.core, intent: r.intent, assumes: r.assumes, missing: r.missing, bias: r.bias, part: r.part, cause: r.cause, why: r.why, items: r.items, answers: r.answers, settled: r.settled });
  });
  // A standing rule becomes a trusted lesson, so every agent whose task it touches gets it.
  for (const x of r.items.filter((i) => i.t === 'rule')) try { addLesson(x.text.replace(/([.!?])\s+(?=\S)/g, '; '), { id: x.name, when: x.when, proof: `the user, ${message.id}: "${x.quote}"`, status: 'trusted', force: true }); } catch (e) { notes.push(`Rule ${x.name}: ${e.message}`); }
  for (const x of r.settled) try { settle(x.id, 'done', x.proof); } catch (e) { notes.push(e.message); }
  clearPending([message.id]);
  const made = r.items.filter((x) => x.t === 'ask').map((x) => `${x.id} ${x.text}`), left = pending();
  return [
    r.score > old ? `${r.score} is recorded. The score stays ${old} until an independent reader gets there too${readingDue() ? '. That reading is due: start the agent "judge" with the prompt "Read and score."' : ''}` : `The score is ${score()}.`,
    `${r.share}% of the tokens go to the harness until the next review, and the ${r.first} comes first: ${r.next}`,
    made.length ? `New requests: ${made.join('; ')}. Each is closed with proof: node .claude/h.mjs asks done <id> "<proof>"` : '',
    r.first === 'harness' || r.share > 0 ? `So that tokens are counted right: node .claude/h.mjs focus harness "<what>" (or: focus work). ${charter().order}` : '',
    left.length ? `Next to review: ${left[0].id}` : '', ...notes].filter(Boolean).join('\n');
}

// The messages as an independent reader gets them: no scores, no reasons, no hints. The hook hands this to the agent
// "judge" and takes the scores from its report, so tier 1 can neither colour the question nor type in the answer.
export function packet() {
  const rows = unread();
  if (!rows.length) return '';
  const byId = new Map(messages().map((m) => [m.id, m]));
  return [`The score before the first message was ${score()}. ${charter().scoring.join(' ')}`,
    ...rows.map((r) => byId.get(r.id)).filter(Boolean).map((m) => `${m.id} (${m.at}${m.context.interrupts?.length ? ', after they stopped the work' : ''}${m.answered ? '' : ', nothing was delivered since the message before'})\n${m.after ? `The assistant's answer before it: ${m.after}\n` : ''}The user: ${m.text}`)].join('\n\n');
}
export function judged(text) {
  const rows = unread(), byId = new Map(messages().map((m) => [m.id, m]));
  const scores = {}, problems = [];
  for (const x of text.matchAll(/(M-[0-9a-z]{4})\W+(\d+)[\s:|,–-]*(.*)/g)) scores[x[1]] = { n: +x[2], proof: x[3].trim() };
  const { lowest, highest } = charter().scale;
  for (const r of rows) {
    const s = scores[r.id];
    if (!s) problems.push(`${r.id} has no score.`);
    else if (s.n < lowest || s.n > highest) problems.push(`${r.id}: the score must be from ${lowest} to ${highest}.`);
    else { const q = /["“]([^"”]+)["”]/.exec(s.proof)?.[1]; if (q && !norm(byId.get(r.id)?.text || '').includes(norm(q))) problems.push(`${r.id}: "${q}" is not in the message. Quote their words exactly, or give the reason without quotation marks.`); }
  }
  if (problems.length) return { problems };
  if (!rows.length) return { text: '' };
  const last = rows.at(-1), before = score(), theirs = scores[last.id].n;
  const result = Math.min(last.score, theirs);
  const mean = Math.round(rows.reduce((s, r) => s + r.score - scores[r.id].n, 0) / rows.length);
  withLock('tier0', () => appendLine(REVIEWS, { by: 'judge', at: now(), scores: Object.fromEntries(rows.map((r) => [r.id, scores[r.id]])), result, mean }));
  return { text: `The independent reader gives ${theirs} where your review gives ${last.score}. The lower one stands: ${before} -> ${result}.${mean ? ` Over these messages your reviews are ${Math.abs(mean)} points ${mean > 0 ? 'higher' : 'lower'} on average${mean > 0 ? '. Where the two part: ' + rows.filter((r) => r.score > scores[r.id].n).map((r) => `${r.id} (${r.score} against ${scores[r.id].n}: ${scores[r.id].proof})`).join('; ') : ''}.` : ''}` };
}

// Everything known about the user: what they praise, what they complain about, their rules, and how the score moved.
export function profile() {
  const all = reviews(), items = all.flatMap((r) => r.items.map((x) => ({ ...x, m: r.id })));
  const areas = charter().areas.map((a) => ({ a, good: items.filter((x) => x.t === 'praise' && x.area === a), bad: items.filter((x) => x.t === 'complaint' && x.area === a) })).filter((x) => x.good.length || x.bad.length).sort((x, y) => y.bad.length - x.bad.length || x.good.length - y.good.length);
  const last = readings().at(-1), rules = asks().filter((a) => a.t === 'rule'), open = openAsks();
  return [`Score ${score()} of ${charter().scale.highest} after ${plural(all.length, 'review')}. Reviews: ${all.map((r) => r.score).join(' ') || 'none yet'}${last ? `. The independent reader was ${last.mean >= 0 ? `${last.mean} lower` : `${-last.mean} higher`} on average` : ''}`,
    ...areas.map((x) => `${x.a}: ${x.bad.length} against${x.bad.length ? ` (${x.bad.map((b) => `"${b.quote}"`).join('; ')})` : ''}, ${x.good.length} for${x.good.length ? ` (${x.good.map((b) => `"${b.quote}"`).join('; ')})` : ''}`),
    ...items.filter((x) => x.t === 'repeat').map((x) => `Said again in ${x.m}: ${x.text} ("${x.quote}")`),
    ...all.filter((r) => r.cause).map((r) => `Cause behind ${r.id} [${r.part}]: ${r.cause}`),
    rules.length ? `Standing rules:\n${rules.map((a) => `- ${a.text} ("${a.quote}")`).join('\n')}` : '',
    open.length ? `Open requests:\n${open.map((a) => `- ${a.id} ${a.text}`).join('\n')}` : 'No open requests.'].filter(Boolean).join('\n');
}
export function facts(messageId) {
  const message = messages().find((m) => m.id === messageId || (messageId && m.id.endsWith(messageId)));
  if (!message) throw new Problem(`No message "${messageId}".`);
  const measured = measure(message.text, message.context);
  const ranked = compare(measured.signals, messages().filter((m) => m.id !== message.id).map((m) => m.signals)).filter((x) => x.value);
  return [`${message.id} ${message.at} "${message.text}"`, ...measured.statements.map((t, i) => `${i + 1}. ${t}`), ...ranked.map((x) => `[${x.layer}] ${x.id} = ${x.value}${x.rank === null ? '' : ` (rank ${Math.round(x.rank * 100)}% of ${x.seen})`}${x.quotes.length ? `: "${x.quotes.join('", "')}"` : ''}`)].join('\n');
}
