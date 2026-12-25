// Reading the human. Tier 1 fills in a form about every message; this checks the form against the message, so nothing they
// said is skipped, no quote is invented and no point is given away.
import { add as addLesson } from '../prove/lessons.mjs';
import { appendLine, cost, newId, now, plural, Problem, readLines, STATE, withLock, words, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { dictionary, inTune, norm, related } from './knowing.mjs';
import { unquoted } from './said.mjs';
import { measured, message as find, messages, pending, show } from './record.mjs';
import { ASKS, charter, doneCount, guidance, lastReview, openAsks, readingDue, REVIEWS, reviews, score, settle, unread } from './score.mjs';
import { compare, MEANING, WARNINGS } from './signals.mjs';
import path from 'node:path';

export const FORMAT = `cover: 1-2 ask, 3 rule, 4-9 pasted      (every statement number, as ask, rule, praise, complaint, repeat, question, context, done or pasted)
core: what they want, in one sentence
intent: what they want done about it, and what they are really doing with these words
meant: "their words" | what those words stand for      (where they said less, more or something else than they meant)
assumes: what they take for granted      (leave out if nothing)
missing: what they left out, and what that says      (leave out if nothing)
ask: the request | "their words"
rule: short-name: the standing rule or preference | "their words" | when it applies
praise: what about | "their words" | area | clear or implied
complaint: what about | "their words" | area | clear or implied
repeat: what they had to say again | "their words" | id of the earlier message or request
settled: A-id | how this message shows that it is done to their satisfaction
done: "their words"      (only if they say that everybody is done for now)
signal: name, name | what it means here, or why it means nothing
surprise: what you did not see coming, and what you had misread      (leave out if nothing)
learned: here | everywhere | harness: the lesson | when it applies      (here: this project, everywhere: this person in any project, harness: any project of anyone)
bias: how this reading may be wrong, in both directions
cause: part | what in the harness let the complaint happen
score: number | why this number, from the evidence and not from hope
share: percent of the project's tokens for improving the harness until the next review | why
expect: 0-5 | how they will feel about what comes next, and why      (0 anger, 3 neutral, 5 delight)
next: harness or work: the first step`;

// What tier 1 sees with a new message. The form comes once per conversation, because it stays there.
export function sheet({ message, measured: m }, { full = true } = {}) {
  const ch = charter(), last = lastReview(), s = score();
  const history = messages().filter((x) => x.id !== message.id && x.at <= message.at).map((x) => x.signals);
  const ranked = compare(m.signals, history).filter((x) => x.value || (x.rank !== null && x.rank < 0.5));
  const odd = (x) => (x.rank === null ? 0 : Math.abs(x.rank - 0.5));
  const warn = ranked.filter((x) => WARNINGS.includes(x.id) && x.value && x.quotes.length);
  const other = ranked.filter((x) => !warn.includes(x) && odd(x) > 0).sort((a, b) => odd(b) - odd(a));
  const say = (x) => `${x.id}${x.quotes.length ? ` ("${x.quotes.join('", "')}")` : ''}${x.rank === null ? '' : `, ${x.rank >= 0.5 ? 'higher' : 'lower'} than ${Math.round((x.rank >= 0.5 ? x.rank : 1 - x.rank) * 100)}% of their messages`}: ${MEANING[x.id] || ''}`;
  const budget = value('human.sheet') ?? Infinity;
  const out = [`${message.id} is recorded word for word and waits for its review, which comes before all other work: h review ${message.id}, with the review as the text`];
  if (full) out.push(`The review:\n${FORMAT}`, `Areas: ${ch.areas.join(', ')}. Parts: ${ch.parts.join(', ')}.`, ...ch.scoring);
  out.push(`The score is ${s}${last ? `. Last review: ${last.score}, ${last.why.score}` : ' (the start)'}`);
  if (last?.expect) out.push(`You expected ${last.expect.mood} of 5: ${last.expect.text}. Did it come true?`);
  out.push(`Statements: ${m.statements.map((t, i) => `${i + 1} "${t.split(/\s+/).slice(0, 4).join(' ')}"`).join(' ')}${m.unsureFrom ? ` (from ${m.unsureFrom} on it may be pasted: the review says who wrote it)` : ''}${m.pasted.length ? ' (marked pastes are not numbered)' : ''}`);
  const rows = [];
  if (warn.length) rows.push(`These need a "signal", "complaint" or "repeat" line: ${warn.map(say).join('; ')}`);
  if (message.context.interrupts?.length) rows.push(`They stopped the work ${plural(message.context.interrupts.length, 'time')} before this message (${message.context.interrupts.map((i) => i.reason).join(', ')}).`);
  const words = dictionary(message.text), rel = related(message, m.own), oa = openAsks();
  if (words.length) rows.push('Their words, as worked out before:', ...words);
  if (rel.length) rows.push('Sounds like something said before:', ...rel);
  if (oa.length) rows.push('Still open:', ...oa.map((a) => `${a.id} ${a.text}`));
  if (inTune()) rows.push(inTune());
  if (other.length) rows.push('Unusual for them:', ...other.map(say));
  let used = 0;
  for (const r of rows) { used += cost(r); if (used > budget) { out.push(`(more: h human facts ${message.id})`); break; } out.push(r); }
  return out.join('\n');
}

const unquote = (t) => t.trim().replace(/^["“']+|["”']+$/g, '').trim();
function ranges(text, most) {
  const out = new Map();
  for (const part of text.split(/[,;]\s*/)) {
    const m = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*[:=]?\s*([a-z]*)/i.exec(part);
    if (m) for (let i = +m[1]; i <= +(m[2] || m[1]); i += 1) if (i >= 1 && i <= most) out.set(i, m[3].toLowerCase());
  }
  return out;
}

// Reads a review, checks it against the message and the charter, and returns every problem at once.
export function parseReview(message, text) {
  const ch = charter(), problems = [], m = measured(message), said = norm(message.text);
  const r = { items: [], why: {}, answers: [], settled: [], learned: [] };
  const quoted = (kind, q) => { if (!q) problems.push(`${kind}: give their words in quotation marks.`); else if (!said.includes(norm(q))) problems.push(`${kind}: "${q}" is not in the message. Quote it exactly.`); return q; };
  for (const line of text.split(/\r?\n/)) {
    const k = /^\s*([a-z]+)\s*:\s*(.*)$/i.exec(line);
    if (!k || !k[2].trim()) continue;
    const key = k[1].toLowerCase(), all = k[2].trim(), parts = all.split(/\s\|\s/).map((x) => x.trim());
    if (key === 'cover') r.cover = ranges(all, m.statements.length);
    else if (['core', 'intent', 'assumes', 'missing', 'bias', 'surprise'].includes(key)) r[key] = all;
    else if (key === 'meant') r.items.push({ t: 'meaning', quote: quoted('meant', unquote(parts[0])), text: parts[1] || '' });
    else if (key === 'done') r.done = quoted('done', unquote(all));
    else if (key === 'learned') { const l = /^(here|everywhere|harness)\s*:\s*(.+)$/i.exec(parts[0]); if (!l || !parts[1]) problems.push('learned: write "here: the lesson | when it applies", or everywhere, or harness.'); else r.learned.push({ scope: l[1].toLowerCase(), text: l[2], when: parts[1] }); }
    else if (key === 'expect') { const mood = Number(parts[0]); if (!(mood >= 0 && mood <= 5) || !parts[1]) problems.push('expect: write a number from 0 to 5 and why.'); else r.expect = { mood, text: parts.slice(1).join(' | ') }; }
    else if (key === 'cause') { r.part = parts[0].toLowerCase(); r.cause = parts.slice(1).join(' | '); if (!ch.parts.includes(r.part) || !r.cause) problems.push(`cause: write "part | what in it let this happen", with one of these parts: ${ch.parts.join(', ')}.`); }
    else if (key === 'ask') r.items.push({ t: 'ask', text: parts[0], quote: quoted('ask', unquote(parts[1] || '')) });
    else if (key === 'rule') {
      const n = /^([a-z0-9-]+)\s*:\s*(.+)$/i.exec(parts[0]);
      if (!n) problems.push('rule: write it as "short-name: the rule".');
      if (!parts[2]) problems.push(`rule ${n?.[1] || ''}: say when it applies, so that the right minds get it.`);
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
  if (missing.length) problems.push(`cover: ${missing.length === 1 ? 'statement' : 'statements'} ${missing.join(', ')} not covered. Nothing they say may be skipped.`);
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
    if (g?.atLeast && r.share < g.atLeast) problems.push(`share: at ${Math.min(old, r.score || old)} their order is: ${g.words} The review says ${r.share}%.`);
    if (!r.why.share) problems.push('share: say why.');
  }
  if (!r.first) problems.push('next: say what comes first, "harness: ..." or "work: ...".');
  return { r, problems };
}

const DONE = path.join(STATE, 'done.json');
export function review(messageId, text) {
  const message = find(messageId);
  if (reviews().some((x) => x.id === message.id)) throw new Problem(`${message.id} is already reviewed.`);
  if (!text?.trim()) return `${message.after ? `Your last answer before it:\n${message.after}\n\n` : ''}${message.id} (${message.at}): "${message.text}"\n\n${sheet({ message, measured: measured(message) })}`;
  const { r, problems } = parseReview(message, text);
  if (problems.length) throw new Problem(`Not saved. Fix these and send the whole review again:\n- ${problems.join('\n- ')}`);
  // What the review calls a request or a rule and quotes in none is kept as it was said.
  r.items.push(...unquoted(message, r));
  const old = score(), notes = [];
  withLock('human', () => {
    if (reviews().some((x) => x.id === message.id)) throw new Problem(`${message.id} is already reviewed.`);
    for (const x of r.items) if (['ask', 'rule', 'meaning'].includes(x.t)) { x.id = newId('A', readLines(ASKS).map((y) => y.id)); appendLine(ASKS, { t: x.t, at: now(), id: x.id, m: message.id, text: x.text, quote: x.quote, ...(x.name ? { name: x.name, when: x.when } : {}) }); }
    appendLine(REVIEWS, { id: message.id, at: now(), by: 'tier 1', old, score: r.score, share: r.share, first: r.first, next: r.next, core: r.core, intent: r.intent, assumes: r.assumes, missing: r.missing, surprise: r.surprise, expect: r.expect, done: r.done, bias: r.bias, part: r.part, cause: r.cause, why: r.why, items: r.items, answers: r.answers, settled: r.settled });
    show();
  });
  // A standing rule becomes a trusted lesson, so every mind whose task it touches gets it.
  const oneLine = (t) => t.replace(/([.!?])\s+(?=\S)/g, '; ');
  for (const x of r.items.filter((i) => i.t === 'rule' && i.name)) try { addLesson(oneLine(x.text), { id: x.name, when: x.when, proof: `${message.id}: "${x.quote}"`, status: 'trusted', force: true }); } catch (e) { notes.push(`Rule ${x.name}: ${e.message}`); }
  for (const x of r.learned) try { const l = addLesson(oneLine(x.text), { id: `${x.scope === 'everywhere' ? 'user-' : ''}${words(x.text).slice(0, 4).join('-')}`, when: x.when, proof: `the review of ${message.id}`, scope: { here: 'project', everywhere: 'user', harness: 'agnostic' }[x.scope] }); notes.push(`Learned (${x.scope}): ${l.id}`); } catch (e) { notes.push(`Learned: ${e.message}`); }
  for (const x of r.settled) try { settle(x.id, 'done', x.proof); } catch (e) { notes.push(e.message); }
  const n = doneCount(), need = value('done.times');
  writeJson(DONE, { said: n, need, ok: need !== null && n >= need });
  if (r.done) notes.push(n >= need ? `They have said ${n} times that everybody is done. Now, and only now, h rest all may end the work of the others.` : `That is time ${n} of ${need} that they say everybody is done. Until then the others work on or rest primed. Ask them again, in your own words, whether this is really the end for now.`);
  const made = r.items.filter((x) => x.t === 'ask').map((x) => `${x.id} ${x.text}`), left = pending();
  return [
    r.score > old ? `${r.score} is recorded. The score stays ${old} until the judge gets there too${readingDue() ? '. That reading is due: start the judge with the brief "Read and score."' : ''}` : `The score is ${score()}.`,
    `${r.share}% of the tokens go to the harness until the next review, and the ${r.first} comes first: ${r.next}`,
    made.length ? `New requests: ${made.join('; ')}. Each is closed with proof: h asks done <id> "<proof>"` : '',
    r.cause ? `The complaint has a cause in the harness (${r.part}). It stays open until an accepted change answers it: h improve start "<weakness>" --for ${message.id}` : '',
    r.first === 'harness' || r.share > 0 ? `So that tokens are counted right: h focus harness "<what>" (or: h focus work). ${charter().order}` : '',
    left.length ? `Next to review: ${left[0].id}` : '', ...notes].filter(Boolean).join('\n');
}

// The messages as the judge gets them: no scores, no reasons, no hints. The harness hands this over itself and takes the
// scores from the judge's report, so tier 1 can neither colour the question nor type in the answer.
export function packet() {
  const rows = unread();
  if (!rows.length) return '';
  const byId = new Map(messages().map((m) => [m.id, m]));
  return [`The score before the first message was ${score()}. ${charter().scoring.join(' ')}`,
    ...rows.map((r) => byId.get(r.id)).filter(Boolean).map((m) => `${m.id} (${m.at}${m.context.interrupts?.length ? ', after they stopped the work' : ''}${m.answered ? '' : ', nothing was delivered since the message before'})\n${m.after ? `The answer before it: ${m.after}\n` : ''}The human: ${m.text}`)].join('\n\n');
}
// One line per message: id, score, mood from 0 to 5, their words.
export function judged(text) {
  const rows = unread(), byId = new Map(messages().map((m) => [m.id, m])), scores = {}, problems = [];
  for (const x of text.matchAll(/(M-[0-9a-z]{4})\W+(\d+)(?:\W+([0-5](?:\.\d)?)(?=[\s:|,–-]))?[\s:|,–-]*(.*)/g)) scores[x[1]] = { n: +x[2], ...(x[3] !== undefined ? { mood: +x[3] } : {}), proof: x[4].trim() };
  const { lowest, highest } = charter().scale;
  for (const r of rows) {
    const s = scores[r.id];
    if (!s) problems.push(`${r.id} has no score.`);
    else if (s.n < lowest || s.n > highest) problems.push(`${r.id}: the score must be from ${lowest} to ${highest}.`);
    else { const q = /["“]([^"”]+)["”]/.exec(s.proof)?.[1]; if (q && !norm(byId.get(r.id)?.text || '').includes(norm(q))) problems.push(`${r.id}: "${q}" is not in the message. Quote their words exactly, or give the reason without quotation marks.`); }
  }
  if (problems.length) return { problems };
  if (!rows.length) return { text: '' };
  const last = rows.at(-1), before = score(), theirs = scores[last.id].n, result = Math.min(last.score, theirs);
  const mean = Math.round(rows.reduce((s, r) => s + r.score - scores[r.id].n, 0) / rows.length);
  withLock('human', () => appendLine(REVIEWS, { by: 'judge', at: now(), scores: Object.fromEntries(rows.map((r) => [r.id, scores[r.id]])), result, mean }));
  return { text: `The judge gives ${theirs} where your review gives ${last.score}. The lower one stands: ${before} -> ${result}.${mean ? ` Over these messages your reviews are ${Math.abs(mean)} points ${mean > 0 ? 'higher' : 'lower'} on average${mean > 0 ? '. Where the two part: ' + rows.filter((r) => r.score > scores[r.id].n).map((r) => `${r.id} (${r.score} against ${scores[r.id].n}: ${scores[r.id].proof})`).join('; ') : ''}.` : ''}` };
}
