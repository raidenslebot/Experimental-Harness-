// Reading the human. Tier 1 fills in a form about every message; this checks the form against the message, so nothing they
// said is skipped, no quote is invented and no point is given away.
import path from 'node:path';
import { add as addLesson } from '../prove/lessons.mjs';
import { clearRest } from '../lead/bank.mjs';
import { appendLine, cost, newId, now, plural, Problem, readJson, readLines, STATE, withLock, words, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { against } from './against.mjs';
import { saysDone } from './done.mjs';
import { cover, entries, fields, norm, theirs } from './form.mjs';
import { dictionary, inTune, related } from './knowing.mjs';
import { unquoted } from './said.mjs';
import { measured, message as find, messages, pending, show } from './record.mjs';
import { ASKS, charter, drift, guidance, lastReview, lock, openAsks, readingDue, REVIEWS, reviews, score, settle, unread } from './score.mjs';
import { compare, MEANING, statements, WARNINGS } from './signals.mjs';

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
done: "their words"      (only if they plainly say that everybody is done for now)
neutral: 2, 5 | why these statements hold nothing against what they got      (for each number you are told to look at twice, unless it is a complaint or repeat; always when the review has no complaint, no repeat and no praise: "all | why")
surprise: what you did not see coming, and what you had misread      (leave out if nothing)
learned: here: the lesson | when it applies      (here: this project; or everywhere: this person in any project; or harness: any project of anyone)
bias: how this reading may be wrong, in both directions
cause: part | what in the harness let the complaint happen
score: number | why this number, from the evidence and not from hope      (a clear complaint lowers it; where it does not, the reason says "not lower because")
share: percent of the project's tokens for improving the harness until the next review | why
expect: 0-5 | how they will feel about what comes next, and why      (0 anger, 3 neutral, 5 delight)
next: harness or work: the first step`;

const KEYS = [...new Set([...FORMAT.matchAll(/^([a-z]+):/gm)].map((m) => m[1])), 'signal'], KINDS = ['ask', 'rule', 'praise', 'complaint', 'repeat', 'question', 'context', 'done', 'pasted'];

// Where to look twice, by statement: what can hold something against the work without saying so.
function doubts(message, m) {
  const by = new Map();
  for (const x of against(m.statements, message.after, m.unsureFrom ? m.unsureFrom - 1 : undefined)) by.set(x.n, [...(by.get(x.n) || []), x]);
  return by;
}
const run = (numbers) => { const out = []; for (const n of numbers) { const l = out.at(-1); if (l && l[1] === n - 1) l[1] = n; else out.push([n, n]); } return out.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(', '); };
// Said statement by statement, with what stood out. If that gets too long, as with a log among their words, those of one kind
// are said together.
function pointed(twice, m, most) {
  const brief = (t) => (t.length > 60 ? `${t.slice(0, 57)}...` : t), what = (n, xs) => xs.map((x) => (x.quotes[0] === m.statements[n - 1] ? x.id : `${x.id} ("${x.quotes.slice(0, 2).map(brief).join('", "')}")`)).join(', ');
  const each = twice.map(([n, xs]) => `${n} ${what(n, xs)}`).join('; '); if (cost(each) <= most) return each;
  const kinds = new Map(); for (const [n, xs] of twice) for (const x of xs) { const k = kinds.get(x.id); if (k) k.push(n); else kinds.set(x.id, [n]); }
  return [...kinds].map(([id, n]) => `${run(n)} ${id}`).join('; ');
}
const least = () => charter().share.filter((g) => g.atLeast).sort((a, b) => b.to - a.to).map((g) => `at least ${g.atLeast}% below ${g.to}`).join(', ');
// What a message moves by itself, without praise or complaint. The review and whoever checks it go by the same words.
function calm(message) {
  const { from, to } = drift(message), s = score(), { neutral } = charter().scale;
  const why = to !== s || from !== s ? '' : s === neutral ? ', the middle' : !message.answered && message.source !== 'import' ? ', because nothing was delivered since their last message' : value('score.drift') === null ? ', because score.drift is undecided (h values)' : '';
  return `Without a good word and without a complaint this message ${from === to ? `leaves the score at ${to}` : `allows ${from} to ${to}`}${why}.`;
}

// What tier 1 sees with a new message. The form comes once per conversation, because it stays there.
export function sheet({ message, measured: m }, { full = true } = {}) {
  const ch = charter(), last = lastReview(), s = score();
  const history = messages().filter((x) => x.id !== message.id && x.at <= message.at);
  const ranked = compare(m.signals, history.map((x) => x.signals)).filter((x) => x.value || (x.rank !== null && x.rank < 0.5));
  const odd = (x) => (x.rank === null ? 0 : Math.abs(x.rank - 0.5));
  const warn = ranked.filter((x) => WARNINGS.includes(x.id) && x.value && x.quotes.length);
  const other = ranked.filter((x) => !warn.includes(x) && odd(x) > 0).sort((a, b) => odd(b) - odd(a)), twice = [...doubts(message, m)];
  const say = (x) => `${x.id}${x.quotes.length ? ` ("${x.quotes.join('", "')}")` : ''}${x.rank === null ? '' : `, ${x.rank >= 0.5 ? 'higher' : 'lower'} than ${Math.round((x.rank >= 0.5 ? x.rank : 1 - x.rank) * 100)}% of their messages`}: ${MEANING[x.id] || ''}`;
  const budget = value('human.sheet') ?? Infinity;
  const out = [`${message.id} is recorded word for word and waits for its review, which comes before all other work: h review ${message.id}, with the review as the text`];
  if (full) out.push(`The review:\n${FORMAT}`, `Areas: ${ch.areas.join(', ')}. Parts: ${ch.parts.join(', ')}.`, ...ch.scoring, `The share by their order, for the lower of the old and the new score: ${least()}.`);
  out.push(`The score is ${s}${last ? `. Last review: ${last.score}, ${last.why.score}` : ' (the start)'}`);
  out.push(`${calm(message)}${guidance(s)?.atLeast ? ` The share is at least ${guidance(s).atLeast}% at ${s}.` : ''}`);
  if (last?.expect) out.push(`You expected ${last.expect.mood} of 5: ${last.expect.text}. Did it come true?`);
  // What the review has to answer comes before all that may be cut off when a message is very long.
  if (twice.length) out.push(`Look at these twice. Each is a complaint or a repeat, or its number stands in the neutral line: ${pointed(twice, m, budget)}`);
  // A warning that can hide a complaint is answered by name; the form shows the line the review already takes.
  const waits = m.signals.filter((s) => WARNINGS.includes(s.id) && s.id !== 'stopped the work' && s.value && s.quotes.length);
  if (waits.length) out.push(`signal: ${waits.map((s) => s.id).join(', ')} | why it is no complaint`);
  if (message.context.interrupts?.length) out.push(`They stopped the work ${plural(message.context.interrupts.length, 'time')} before this message (${message.context.interrupts.map((i) => i.reason).join(', ')}). If that is no complaint, the neutral line says why they stopped it.`);
  out.push(`Statements: ${m.statements.map((t, i) => `${i + 1} "${t.split(/\s+/).slice(0, 4).join(' ')}"`).join(' ')}${m.unsureFrom ? ` (from ${m.unsureFrom} on it may be pasted: the review says who wrote it)` : ''}${m.pasted.length ? ' (marked pastes are not numbered)' : ''}`);
  const rows = [];
  const words_ = dictionary(message.text), rel = related(message, m.own, history), oa = openAsks(), tune = inTune();
  if (words_.length) rows.push('Their words, as worked out before:', ...words_);
  if (rel.length) rows.push('Sounds like something said before:', ...rel);
  if (oa.length) rows.push('Still open:', ...oa.map((a) => `${a.id} ${a.text}`));
  if (tune) rows.push(tune);
  if (warn.length) rows.push(`These need a "signal", "complaint" or "repeat" line: ${warn.map(say).join('; ')}`);
  if (other.length) rows.push('Unusual for them:', ...other.map(say));
  let used = 0;
  for (const r of rows) { used += cost(r); if (used > budget) { out.push(`(more: h human facts ${message.id})`); break; } out.push(r); }
  return out.join('\n');
}

// Whether a quote stands in a statement. It may be cut out of the middle, run over several statements, or have several parts.
const stands = (quote, statement) => { const s = norm(statement); return quote.split(' ... ').flatMap((q) => [q, ...statements(q)]).map(norm).some((q) => q && (s.includes(q) || q.includes(s))); };
// The first number of a field; after an arrow it is the one the arrow points to.
const figure = (t) => { const m = /(?:->|=>|→|^from \d+ to)\s*(\d+(?:\.\d+)?)/i.exec(t) || /^\D{0,12}?(\d+(?:\.\d+)?)/.exec(t); return m ? Number(m[1]) : NaN; };
// Reads a review, checks it against the message and the charter, and returns every problem at once.
export function parseReview(message, text) {
  const ch = charter(), problems = [], warnings = [], m = measured(message), st = m.statements;
  const r = { items: [], why: {}, answers: [], settled: [], learned: [] }, calmly = { n: new Set(), all: false, text: '' };
  const quoted = (kind, field = '') => { if (!field) { problems.push(`${kind}: give their words in quotation marks.`); return ''; } const { quote, wrong } = theirs(message.text, field); if (wrong !== undefined) problems.push(`${kind}: "${wrong}" is not in the message. Quote it exactly.`); return quote || wrong; };
  const known = (list, field) => list.find((x) => words(field || '').includes(x));
  for (const { key, text: all, unknown } of entries(text, KEYS)) {
    const parts = fields(all), rest = (n) => parts.slice(n).join(' | ');
    if (unknown) problems.push(`"${key}:" is not a line of the review.`);
    else if (key === 'cover') r.cover = cover(all, st.length, KINDS);
    else if (['core', 'intent', 'assumes', 'missing', 'bias', 'surprise'].includes(key)) r[key] = all;
    else if (key === 'meant') r.items.push({ t: 'meaning', quote: quoted('meant', parts[0]), text: parts[1] || '' });
    else if (key === 'done') {
      r.done = quoted('done', parts[0]);
      // The whole statement counts, not the words picked out of it: half a question is no answer.
      r.says = st.some((s) => stands(r.done, s) && saysDone(s, message.after));
    } else if (key === 'neutral') {
      const [first, ...why] = parts, numbers = why.length ? first : /^[\d\s,;–—-]+/.exec(first)?.[0] || '';
      for (const n of cover(numbers, st.length, []).keys()) calmly.n.add(n);
      calmly.all ||= /\b(?:all|whole|everything)\b/i.test(why.length ? first : '') || (!calmly.n.size && !why.length && st.length < 2); calmly.text = [calmly.text, why.length ? why.join(' | ') : first.slice(numbers.length).replace(/^\W+/, '')].filter(Boolean).join('; ');
    } else if (key === 'learned') { const l = /^(here|everywhere|harness)\s*(?::\s*(.+))?$/i.exec(parts[0]), [lesson, when] = l?.[2] ? [l[2], parts[1]] : [parts[1], parts[2]]; if (!l || !lesson || !when) problems.push('learned: write "here: the lesson | when it applies", or everywhere, or harness.'); else r.learned.push({ scope: l[1].toLowerCase(), text: lesson, when }); }
    else if (key === 'expect') { const mood = figure(parts[0]); if (!(mood >= 0 && mood <= 5) || !parts[1]) problems.push('expect: write a number from 0 to 5 and why.'); else r.expect = { mood, text: rest(1) }; }
    else if (key === 'cause') { r.part = known(ch.parts, parts[0]); r.cause = rest(1); if (!r.part || !r.cause) problems.push(`cause: write "part | what in it let this happen", with one of these parts: ${ch.parts.join(', ')}.`); }
    else if (key === 'ask') r.items.push({ t: 'ask', text: parts[0], quote: quoted('ask', parts[1]) });
    else if (key === 'rule') {
      // A name of its own is good to have; without one, the rule is called by its first words.
      const n = /^([a-z0-9]+(?:-[a-z0-9]+)*)\s*:\s*(.+)$/i.exec(parts[0]), name = (n?.[1] || words(parts[0]).slice(0, 5).join('-')).toLowerCase();
      // Accepted all the same: a form slip is not a refusal, but the answer names the line and the name that was made up for it.
      if (!n) warnings.push(`the rule line "rule: ${parts[0]}" has no short name, so "${name}" was derived from its first words. Write "rule: short-name: the rule | when" to name it yourself.`);
      if (!parts[2]) problems.push(`rule ${name}: say when it applies, so that the right minds get it.`);
      r.items.push({ t: 'rule', name, text: n?.[2] || (/\s/.test(parts[0]) ? parts[0] : parts[0].replaceAll('-', ' ')), quote: quoted('rule', parts[1]), when: parts[2] || '' });
    } else if (key === 'praise' || key === 'complaint') {
      const area = known(ch.areas, parts[2]) || known(ch.areas, rest(3));
      if (!area) problems.push(`${key}: the area must be one of ${ch.areas.join(', ')}.`);
      r.items.push({ t: key, text: parts[0], quote: quoted(key, parts[1]), area, clear: !/implied/i.test(rest(2)) });
    } else if (key === 'repeat') r.items.push({ t: 'repeat', text: parts[0], quote: quoted('repeat', parts[1]), of: parts[2] || '' });
    else if (key === 'settled') r.settled.push({ id: parts[0], proof: parts[1] || '' });
    else if (key === 'signal') r.answers.push({ names: parts[0].toLowerCase(), text: parts[1] || '' });
    else if (key === 'score') { r.score = figure(parts[0]); r.why.score = rest(1); }
    else if (key === 'share') { r.share = figure(parts[0]); r.why.share = rest(1); }
    else if (key === 'next') { const n = /^(harness|work)\b\W*(.+)$/i.exec(all); if (n) { r.first = n[1].toLowerCase(); r.next = n[2]; } else problems.push('next: write "harness: ..." or "work: ...".'); }
  }
  const missing = st.map((s, i) => i + 1).filter((i) => !r.cover?.has(i));
  if (missing.length) problems.push(`cover: ${missing.length === 1 ? 'statement' : 'statements'} ${missing.join(', ')} not covered. Nothing they say may be skipped.`);
  for (const kind of ['ask', 'rule', 'praise', 'complaint', 'repeat']) { const at = [...(r.cover || [])].find(([, k]) => k.has(kind)); if (at && !r.items.some((x) => x.t === kind)) problems.push(`cover calls statement ${at[0]} "${kind}", but there is no "${kind}:" line.`); }
  for (const key of ['core', 'intent', 'bias']) if (!r[key]) problems.push(`${key}: is missing.`);
  const bad = r.items.filter((x) => x.t === 'complaint' || x.t === 'repeat'), good = r.items.filter((x) => x.t === 'praise');
  if (bad.length && !r.cause) problems.push('cause: say what in the harness let this happen. Not "I made a mistake", but which rule, check, value or step was missing or wrong.');
  // Neutral is a finding like any other. It needs a reason, and one for each place where a complaint can hide.
  const kinds = (n) => r.cover?.get(n) || new Set(), answered = r.answers.map((a) => a.names).join(' ');
  // A warning signal must be answered by its name. A stop is answered by the neutral line below, which asks why they stopped it.
  const inBad = (q) => bad.some((b) => norm(b.quote).includes(norm(q)) || norm(q).includes(norm(b.quote)));
  for (const s of m.signals) if (WARNINGS.includes(s.id) && s.id !== 'stopped the work' && s.value && s.quotes.length && !answered.includes(s.id) && !s.quotes.some(inBad)) problems.push(`signal: "${s.id}" ("${s.quotes.join('", "')}") is unanswered. It can hide a complaint.`);
  const open = [...doubts(message, m)].filter(([n, xs]) => !calmly.all && !calmly.n.has(n) && !kinds(n).has('complaint') && !kinds(n).has('repeat') && !bad.some((b) => stands(b.quote, st[n - 1])) && !xs.every((x) => answered.includes(x.id)));
  if (open.length) problems.push(`neutral: a complaint can hide in ${pointed(open, m, value('human.sheet') ?? Infinity)}. Make each a complaint or a repeat, or write "neutral: ${run(open.map(([n]) => n))} | why they hold nothing against what they got".`);
  if (!calmly.text && !bad.length && !good.length && !(open.length || (r.answers.length && answered))) problems.push('neutral: the review has no complaint, no repeat and no praise. Say why nothing in this message holds anything against what they got: "neutral: all | why".');
  if (calmly.text) r.answers.push({ names: calmly.all ? 'all' : `statements ${[...calmly.n].join(', ')}`, text: calmly.text });
  if (message.context.interrupts?.length && !bad.length && !/\b(?:stop|interrupt|halt|cut)/i.test(`${calmly.text} ${answered}`)) problems.push('neutral: they stopped the work before this message. Say why they did, or make it a complaint.');

  const { lowest, neutral, highest } = ch.scale, old = score(), room = drift(message);
  if (!Number.isFinite(r.score) || r.score < lowest || r.score > highest) problems.push(`score: give a number from ${lowest} to ${highest}.`);
  else {
    const clear = bad.some((b) => b.t === 'repeat' || b.clear);
    if (!r.why.score) problems.push('score: say why.');
    if (r.score > old && bad.length && !good.length) problems.push(`score: it can't rise from ${old} to ${r.score} on a message with a complaint and no praise.`);
    // Where praise and complaint stand side by side, the score may stay without a word about it.
    if (old > lowest && clear && (r.score > old || (r.score === old && !good.length)) && !/not? lower|n[o']t (?:fall|sink|drop)|\bstays?\b/i.test(r.why.score || '')) problems.push('score: a clear complaint lowers it. If it does not, write "not lower because ..." in the reason.');
    if (r.score > room.to && !bad.length && !good.length) problems.push(`score: ${calm(message)} More takes a praise line with their words.`);
    if (r.score < room.from && !bad.length && !/\b(?:my own|own fault|found|slipp|I |reading)/i.test(r.why.score || '')) problems.push(`score: it falls without a complaint. ${calm(message)} Say which fault of your own you found.`);
  }
  if (!Number.isFinite(r.share) || r.share < 0 || r.share > 100) problems.push('share: give the percentage of tokens for improving the harness.');
  else {
    const low = Math.min(old, r.score || old), g = guidance(low);
    if (g?.atLeast && r.share < g.atLeast) problems.push(`share: at ${low} their order is: ${g.words} The review says ${r.share}%.`);
    if (!r.why.share) problems.push('share: say why.');
  }
  if (!r.first) problems.push('next: say what comes first, "harness: ..." or "work: ...".');
  // Keep unquoted requests and rules only after the explicit review has met all its checks.
  if (!problems.length) r.items.push(...unquoted(message, r));
  // A message that ends the work and asks for something else brings work all the same.
  if (r.says) r.more = r.items.some((x) => x.t === 'ask' && !st.some((s) => stands(x.quote, s) && saysDone(s, message.after)) && !/\b(?:stop|end|shut|close|rest|leave|keep|drop|cancel|pause|off|finish)/i.test(x.quote));
  return { r, problems, warnings };
}

// A refused review stays until it is accepted. Only the missing or corrected lines, numbered as in that text, complete it.
const REFUSED = path.join(STATE, 'human-refused.json');
const keptReviews = () => readJson(REFUSED, {});
const numbered = (text) => text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
const heldLine = (id, text) => withLock('human', () => writeJson(REFUSED, { ...keptReviews(), [id]: text }));
// A whole review names the form; a completion is only the lines that were missing or wrong.
function patching(text) {
  const keys = new Set(entries(text, KEYS).filter((e) => !e.unknown).map((e) => e.key));
  if (keys.has('cover') || ['core', 'intent', 'bias', 'score', 'share', 'next'].filter((k) => keys.has(k)).length >= 2) return false;
  return text.split(/\r?\n/).some((l) => l.trim());
}
function complete(kept, patch) {
  const lines = kept.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'), add = [];
  for (const raw of patch.replace(/\r\n/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const m = /^\s*(\d+)\s*[:.)\-]\s*(.*)$/.exec(raw) || /^\s*(\d+)\s+(.*)$/.exec(raw);
    if (!m) { add.push(raw.trim()); continue; }
    const n = Number(m[1]), line = m[2];
    if (n >= 1 && n <= lines.length) lines[n - 1] = line;
    else if (n === lines.length + 1) lines.push(line);
    else throw new Problem(`Not saved. Line ${n} is not in the refused review. The text is kept:\n${numbered(kept)}`);
  }
  return [...lines, ...add].join('\n');
}

export function review(messageId, text) {
  const message = find(messageId);
  if (reviews().some((x) => x.id === message.id)) throw new Problem(`${message.id} is already reviewed.`);
  const held = keptReviews()[message.id];
  if (!text?.trim()) return `${message.after ? `Your last answer before it:\n${message.after}\n\n` : ''}${message.id} (${message.at}): "${message.text}"\n\n${sheet({ message, measured: measured(message) })}${held ? `\n\nThe refused review is kept. Send only the missing or corrected lines by their number, or the whole review again:\n${numbered(held)}` : ''}`;
  const body = held && patching(text) ? complete(held, text) : text;
  const { r, problems, warnings } = parseReview(message, body);
  if (problems.length) { heldLine(message.id, body); throw new Problem(`Not saved. Fix these. The text is kept: send only the missing or corrected lines by their number, or the whole review again:\n- ${problems.join('\n- ')}\n${numbered(body)}`); }
  const old = score(), notes = warnings.map((w) => `Warning: ${w}`);
  withLock('human', () => {
    if (reviews().some((x) => x.id === message.id)) throw new Problem(`${message.id} is already reviewed.`);
    for (const x of r.items) if (['ask', 'rule', 'meaning'].includes(x.t)) { x.id = newId('A', readLines(ASKS).map((y) => y.id)); appendLine(ASKS, { t: x.t, at: now(), id: x.id, m: message.id, text: x.text, quote: x.quote, ...(x.name ? { name: x.name, when: x.when } : {}) }); }
    appendLine(REVIEWS, { id: message.id, at: now(), by: 'tier 1', old, score: r.score, share: r.share, first: r.first, next: r.next, core: r.core, intent: r.intent, assumes: r.assumes, missing: r.missing, surprise: r.surprise, expect: r.expect, done: r.done, says: r.says, more: r.more, bias: r.bias, part: r.part, cause: r.cause, why: r.why, items: r.items, answers: r.answers, settled: r.settled });
    const all = keptReviews(); if (message.id in all) { delete all[message.id]; writeJson(REFUSED, all); }
    show();
  });
  // A standing rule becomes a trusted lesson, so every mind whose task it touches gets it.
  const oneLine = (t) => t.replace(/([.!?])\s+(?=\S)/g, '; ');
  // A rule taken from their statements without a line of its own has no name: it is kept as an ask above, and no lesson is made of it.
  for (const x of r.items.filter((i) => i.t === 'rule' && i.name)) try { addLesson(oneLine(x.text), { id: x.name, when: x.when, proof: `${message.id}: "${x.quote}"`, status: 'trusted', force: true }); } catch (e) { notes.push(`Rule ${x.name}: ${e.message}`); }
  for (const x of r.learned) try { const l = addLesson(oneLine(x.text), { id: `${x.scope === 'everywhere' ? 'user-' : ''}${words(x.text).slice(0, 4).join('-')}`, when: x.when, proof: `the review of ${message.id}`, scope: { here: 'project', everywhere: 'user', harness: 'agnostic' }[x.scope] }); notes.push(`Learned (${x.scope}): ${l.id}`); } catch (e) { notes.push(`Learned: ${e.message}`); }
  for (const x of r.settled) try { settle(x.id, 'done', x.proof); } catch (e) { notes.push(e.message); }
  // New work ends the end: whoever was sent to rest because all was done may go on.
  const { n, need, over } = lock(); if (!over) clearRest('all');
  if (r.done && !r.says) notes.push(`"${r.done}" is noted, but it does not count as "everybody is done", because it does not say so plainly. If you think they mean it, ask them whether everything is finished for now, so that everybody stops: a yes to that counts.`);
  if (r.says) notes.push(over ? `They have said ${n} times that everybody is done. Now, and only now, h rest all may end the work of the others.` : `That is time ${n} of ${need} that they say everybody is done. Until then the others work on or rest primed. Ask them again, in your own words, whether this is really the end for now.`);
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
  const step = value('score.drift');
  return [`The score before the first message was ${score()}. ${charter().scoring.join(' ')}${step ? ` Slowly means: by at most ${step} points a message.` : ''}`,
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
  // What the judge hears and the review did not is the most useful thing a second reader can say.
  const unheard = rows.filter((r) => scores[r.id].mood < 3 && !r.items?.some((x) => x.t === 'complaint' || x.t === 'repeat')).map((r) => `${r.id} (${scores[r.id].proof})`);
  const last = rows.at(-1), before = score(), theirs = scores[last.id].n, result = Math.min(last.score, theirs);
  const mean = Math.round(rows.reduce((s, r) => s + r.score - scores[r.id].n, 0) / rows.length);
  withLock('human', () => appendLine(REVIEWS, { by: 'judge', at: now(), scores: Object.fromEntries(rows.map((r) => [r.id, scores[r.id]])), result, mean }));
  return { text: `The judge gives ${theirs} where your review gives ${last.score}. The lower one stands: ${before} -> ${result}.${mean ? ` Over these messages your reviews are ${Math.abs(mean)} points ${mean > 0 ? 'higher' : 'lower'} on average${mean > 0 ? '. Where the two part: ' + rows.filter((r) => r.score > scores[r.id].n).map((r) => `${r.id} (${r.score} against ${scores[r.id].n}: ${scores[r.id].proof})`).join('; ') : ''}.` : ''}${unheard.length ? ` The judge hears a complaint that your review does not have: ${unheard.join('; ')}. Look there again and take care of it now.` : ''}` };
}
