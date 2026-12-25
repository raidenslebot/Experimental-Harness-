// What a message carries besides its literal content. Each signal is read from the text, from the history or from what
// surrounded the message, and compared with how this person usually writes. The code only measures and quotes.
// Tier 1 decides what a signal means, and first looks at the claim and the intent (see "read" below).
import { words } from '../core/util.mjs';
import { beat } from '../core/pulse.mjs';

const W = (list) => new RegExp(`(?<![\\w'])(?:${list})(?![\\w'])`, 'gi');
export const LEX = {
  subordinate: W("because|although|though|while|whereas|unless|until|since|if|when|whenever|where|which|that|who|whose|so that|in order to|even if|rather than|as long as|given that"),
  you: W("you|your|yours|youre|you're|yourself|u|ur"),
  we: W("we|us|our|ours|were|we're|lets|let's|together"),
  i: W("i|me|my|mine|myself|im|i'm|ive|i've|id|i'd|ill|i'll"),
  they: W("they|them|their|it|its|it's|this|these|those"),
  must: W("must|have to|has to|need to|needs to|gotta|required|mandatory|mandate|make sure|do not|don't|dont|never|has got to|cannot|can't|cant|ensure|guarantee"),
  should: W("should|shouldn't|shouldnt|ought to|supposed to|expected to"),
  could: W("could|might|can|may|maybe|perhaps|possibly|would be nice|feel free"),
  hedge: W("kind of|kinda|sort of|sorta|maybe|perhaps|i guess|i think|just|a little|a bit|a little bit|basically|technically|probably|possibly|somewhat|pretty much|more or less|roughly|or something|i suppose|not sure|im pretty sure|i'm pretty sure"),
  absolute: W("always|never|every|everyone|everything|nobody|no one|nothing|none|all|any|completely|totally|entirely|entirety|absolutely|literally|literelly|perfect|perfectly|perfection|ruined|impossible|forever|permanently|permanent|fully|100%|single|exactly|whole|zero|maximal|maximum|max"),
  positive: W("love|loved|great|awesome|amazing|perfect|nice|good|excellent|beautiful|brilliant|fantastic|impressive|impressed|happy|glad|cool|sweet|thanks|thank you|thx|ty|works|worked|well done|good job|great job|nailed|exactly what|finally works|best|incredible|insane|superior|proud|appreciate|yes+|lets go|let's go|sick|fire|goated|w"),
  negative: W("bad|wrong|broken|broke|breaks|bug|bugged|bugs|crap|shit|trash|garbage|terrible|horrible|awful|hate|hated|annoying|annoyed|stupid|dumb|useless|ugly|weird|off|slow|laggy|lag|crash|crashed|crashes|fail|failed|failure|fails|mistake|mistakes|problem|problems|issue|issues|worse|worst|missing|forgot|forgotten|lost|waste|wasted|wasting|bloat|disappointing|disappointed|frustrating|frustrated|confusing|confused|unimmersive|doesnt work|doesn't work|dosent work|not working|too many|too much|not enough|why would you|why did you|wtf|bruh|smh|nope|no"),
  swear: W("fuck\\w*|shit\\w*|crap|damn|hell|ass|bullshit|wtf|omg|goddamn"),
  again: W("again|still|already|once more|as i said|like i said|like i told you|i told you|i said|as i told you|how many times|yet again|keep(?:s)? \\w+ing|stop \\w+ing|for the last time|i already"),
  presuppose: /\b(?:when (?:are|will) you (?:going to|finally)|why (?:did|didn't|didnt|is|isn't|isnt|are|aren't|arent|would|wouldn't|wouldnt|does|doesn't|do|don't|dont)\b[^.?!\n]*|isn't that|isnt that|how come\b[^.?!\n]*|at least\b|even (?:after|now|when|once)\b|anymore|not even|finally|yet\?)/gi,
  bid: /(?:\b(?:right|ok|okay|yeah|you know|know what i mean|make sense|makes sense|got it|understand|understood|agreed|see)\s*\?)|\byou know what i mean\b|\bdoes that make sense\b/gi,
  selfcorrect: /(?:[-–—]+\s*(?:well|i mean|no|actually|wait)\b)|\b(?:i mean|scratch that|wait|actually|or rather|on second thought|changed my mind|correction|nvm|nevermind|never mind|instead make|instead,)\b/gi,
  polite: W("please|pls|plz|thanks|thank you|sorry|would you mind|could you|can you|if you can|when you can|no rush|appreciate"),
  selfshield: W("i'm no expert|im no expert|not an expert|i might be wrong|i may be wrong|correct me if|in my opinion|imo|imho|just my|personally|i could be wrong"),
  vague: W("wrong|weird|off|bad|better|worse|clean|good enough|properly|normal|nicer|cheap|lazy|proper|quality|standard|standards|ideal|on point|immaculate"),
  control: W("my project|my call|i decide|don't touch|dont touch|without asking|ask me first|let me|leave it|hands off|until i say|only when i|my rules|i'm in charge|im in charge|youre boss|your boss"),
  delegate: W("you decide|your call|up to you|you are in charge|you're in charge|youre in charge|take the initiative|take initiative|i trust you|trust you|your project|youre project|do whatever|whatever you think|you choose|you know better|sole creator"),
  example: W("for example|for instance|e\\.g\\.|eg|such as|aka|like when|one example"),
  aside: /\([^)]{2,400}\)|\b(?:btw|by the way|side note|also|oh and|anyway|to take a step back|just to clarify|one more thing|while (?:im|i'm) at it|just between)\b/gi,
  filler: W("um+|uh+|hmm+|er+|well|like|idk|eh|meh|lol|lmao|haha+|ha"),
  laugh: W("lol|lmao|haha+|ha|rofl|xd"),
  flat: /^(?:ok|okay|k|fine|sure|whatever|alright|cool|got it|yes|no|go|continue|next|do it)[.!]*$/i,
  time: W("now|right now|asap|immediately|today|tonight|tomorrow|quick|quickly|hurry|soon|before|deadline|in a rush|no time|by \\w+day|late|tired|bed|sleep|work|school"),
  audience: W("everyone|they all|my team|my friends|the client|my boss|people|users|players|viewers"),
  ego: W("my idea|i came up with|as i said|i told you|like i told you|i was right|im right|i'm right|trust me|i know|between me and you|just between"),
};
const METAPHOR = {
  war: W("attack|battle|fight|war|kill|weapon|shield|army|defend|target|dominant|dominate|conquer|destroy|chasm"),
  building: W("build|built|foundation|foundational|architecture|structure|scaffold\\w*|blueprint|pillar|brick|layer|construct\\w*|plop\\w*"),
  medicine: W("sick|healthy|bleed\\w*|cure|symptom|diagnos\\w*|dose|inject\\w*|heal|bloat"),
  sports: W("score|scoring|goal|win|race|team|play|level|points|game plan|hard earned|crawl"),
  machine: W("engine|oiled|gears?|fuel|well-oiled|turbo|pipeline|wired?|autopilot|harness|burst"),
  growth: W("grow|evolve\\w*|root|roots|seed|branch|harvest|organic|breed|flesh\\w* (?:it )?out"),
  journey: W("path|road|climb|step back|direction|off track|on track|destination|dig|zoom out|wall"),
  power: W("god|superior|shackles|unleash\\w*|limits?|boss|chain of command|sole|immaculate|ego"),
};
const PASSIVE = /\b(?:is|are|was|were|be|been|being|get|gets|got|gotten)\s+(?:\w+ly\s+)?(\w+(?:ed|en)|broken|done|made|lost|built|kept|left|sent|put|run|gone|hit|cut|set|found|told|thrown|written|chosen|forgotten)\b(?!\s+(?:to be|for me))/gi;
const NOMINAL = /\b(?:a lack of|the lack of|there (?:is|are|was) (?:a |an |no )?)\w+|\b(?:the|this|that|any|no)\s+(?!moment|harness|session|version|section|question|function|document|comment|element|environment|sentence|instance|reference|position|station|city|business)\w+(?:tion|ment|ness|ance|ence|ity)\b/gi;
const NEGATED = /\b(?:not|isn't|isnt|ain't|aint|don't|dont|doesn't|doesnt|wasn't|never)\s+(?:\w+\s+)?(?:bad|hate|terrible|awful|horrible|worst|wrong|ugly|dislike|mind)\b|\bno complaints\b|\bcan't complain\b|\bcant complain\b/gi;
const ACTIONS = "make|add|fix|build|create|find|research|check|remove|delete|do|don't|dont|do not|install|run|send|merge|use|put|keep|stop|start|continue|go|review|give|tell|show|write|change|move|update|ensure|guarantee|focus|look|try|let|set|get|take|improve|include|exclude|test|explain|open|close|rename|read|follow|never|always|push|pull|commit|clean|finish|clone|download|upload|combine|extract|ask|answer|store|save|record|score";
export const IMPERATIVE = new RegExp(`^(?:please |pls |plz |just |also |and |then |so |now |ok |okay |well |but |instead |first |next |obviously |obviously, )*(?:${ACTIONS}|make sure)\\b`, 'i');
export const REQUEST = /\b(?:i want|i need|i'd like|id like|i would like|i expect|we need|it needs|needs to|need to|has to|have to|must|should|make sure|can you|could you|would you|i prefer|i would prefer|the goal|dont want|don't want)\b/i;
const QUESTION = /^(?:who|what|when|where|why|how|which|is|are|am|was|were|do|does|did|can|could|would|should|will|have|has|isn'?t|aren'?t|doesn'?t|don'?t|didn'?t|won'?t)\b/i;

const hits = (text, re) => { re.lastIndex = 0; return [...text.matchAll(re)].map((m) => m[0].trim()).filter(Boolean); };
// The same for something with the words around it. It looks for the short part first, so that a pasted wall of letters without a
// single space takes no longer than any other text.
function around(text, re, before, after = /^/) {
  const out = []; let done = 0;
  for (const m of text.matchAll(re)) {
    if (m.index < done) continue;
    const end = m.index + m[0].length, tail = after.exec(text.slice(end, end + 60))[0];
    out.push(`${before.exec(text.slice(Math.max(done, m.index - 60), m.index))?.[0] || ''}${m[0]}${tail}`.trim()); done = end + tail.length;
  }
  return out;
}
const share = (n, d) => (d ? n / d : 0);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

// Splits off what is certainly not the person's own writing, so that it says nothing about their style: marked pastes and
// code blocks. After a line with only "::" anything can follow, their own orders or a paste, so that part keeps its
// place among the statements, stays out of the style signals, and the review says who wrote it.
const TYPED = 20000;
export function ownWords(raw) {
  let text = raw.replace(/\r\n/g, '\n');
  const pasted = [];
  const lift = (re) => { text = text.replace(re, (m) => { pasted.push(m); return '\n'; }); };
  lift(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g);
  lift(/^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$/gm);
  const cut = /^[ \t]*::[ \t]*$/m.exec(text);
  // Nobody types that much in one go: the middle of a very long text is a log or a file. What they say about it stands before
  // or after it. Measuring all of it would take minutes, and the app doesn't wait that long for an answer.
  const ends = (t) => { if (t.length <= 2 * TYPED) return t; pasted.push(t.slice(TYPED, -TYPED)); return `${t.slice(0, TYPED)}\n${t.slice(-TYPED)}`; };
  const unsure = cut ? ends(text.slice(cut.index + cut[0].length).trim()) : '';
  if (cut) text = text.slice(0, cut.index);
  return { text: ends(text.trim()), unsure, pasted };
}
// Numbered statements of the message. A long unpunctuated line still counts as one, and so do marks that stand alone: "???"
// says more than many a sentence.
export function statements(text) {
  return text.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])(?<!^\s*\d{1,3}[.)])\s+(?=\S)/)).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}\p{Extended_Pictographic}?!…]|\.{2,}|[:;=]['-]?[()[\]/\\|]/u.test(s));
}

// Every measured signal of one message: { id, layer, value, quotes }.
export function measure(raw, context = {}) {
  // An apostrophe is an apostrophe, whichever way it is bent.
  const { text, unsure, pasted } = ownWords(raw.replace(/[‘’ʼ]/g, "'"));
  const st = statements(text), later = statements(unsure);
  const w = text.match(/[\p{L}\p{N}'’%]+/gu) || [];
  const n = w.length;
  const lens = st.map((s) => (s.match(/[\p{L}\p{N}'’%]+/gu) || []).length);
  const out = [];
  const put = (id, layer, value, quotes = []) => out.push({ id, layer, value: Math.round(value * 1000) / 1000, quotes: [...new Set(quotes)] });
  const lex = (id, layer, key) => { const h = hits(text, LEX[key]); put(id, layer, share(h.length, n), h); return h; };

  // 1. Words and structure
  put('sentence length', 1, mean(lens));
  put('subordinate clauses', 1, share(hits(text, LEX.subordinate).length, st.length));
  const passive = hits(text, PASSIVE); put('passive voice', 1, share(passive.length, st.length), passive);
  for (const [id, key] of [['you', 'you'], ['we', 'we'], ['I', 'i'], ['they/it', 'they']]) put(`"${id}" words`, 1, share(hits(text, LEX[key]).length, n));
  const nominal = hits(text, NOMINAL); put('actions turned into nouns', 1, share(nominal.length, st.length), nominal);
  lex('must words', 1, 'must'); lex('should words', 1, 'should'); lex('could words', 1, 'could');
  lex('hedging', 1, 'hedge'); lex('absolutes', 1, 'absolute');
  const jargon = w.filter((x) => /[a-z][A-Z]|[A-Z]{2,}|\d/.test(x) && x.length > 1); put('technical terms', 1, share(jargon.length, n), jargon);
  const domains = Object.entries(METAPHOR).map(([k, re]) => [k, hits(text, re)]).filter(([, h]) => h.length); put('metaphors', 1, share(domains.reduce((s, [, h]) => s + h.length, 0), n), domains.map(([k, h]) => `${k}: ${[...new Set(h)].join(', ')}`));
  const neg = hits(text, NEGATED); put('praise or blame by negation', 1, neg.length, neg);

  // 2. How it would sound, as far as typing shows it
  const caps = w.filter((x) => /^[A-Z]{2,}$/.test(x) && !/^(?:I|AI|UI|OK|ID|API|XML|CLI|PR|PC|DLC|MCP|LLM|CPU|GPU|JSON|HTML|CSS|SQL|URL|AKA|LOL|XP|HP)$/.test(x));
  const marks = hits(text, /!+|\?{2,}|\?!|!\?/g);
  put('pitch: marks and emoji', 2, share(marks.length + hits(text, /\p{Extended_Pictographic}/gu).length, st.length), marks);
  const uptalk = st.filter((s) => s.endsWith('?') && !QUESTION.test(s) && !/\b(?:right|ok|okay|can you|could you|would you|is it|are you|do you|did you|isnt|isn't)\b/i.test(s)); put('statements that end as questions', 2, uptalk.length, uptalk);
  const trail = around(text, /\.{3,}|…/g, /\S+\s*$/).filter((x) => !/^(?:\.{3,}|…)$/.test(x)); put('trailing off', 2, trail.length, trail);
  put('pace: run-on sentences', 2, Math.max(0, ...lens));
  lex('fillers', 2, 'filler');
  put('volume: capitals', 2, share(caps.length, n), caps);
  const stress = [...caps, ...hits(text, /\*{1,2}[^*\n]+\*{1,2}|_[^_\n]+_/g), ...around(text, /([a-z])\1{2,}/gi, /\w*$/, /^\w*/)]; put('stressed words', 2, stress.length, stress);
  const spread = mean(lens.map((l) => Math.abs(l - mean(lens)))); put('cadence: uneven sentence lengths', 2, share(spread, mean(lens)));

  // 3. How the thought is built
  const content = words(text).filter((x) => x.length > 3); put('density: different words', 3, share(new Set(content).size, content.length));
  const asks = st.map((s, i) => ((IMPERATIVE.test(s) || REQUEST.test(s)) ? i : -1)).filter((i) => i >= 0);
  put('main point arrives after', 3, asks.length ? share(asks[0], st.length) : 1, asks.length ? [st[asks[0]]] : []);
  put('requests', 3, asks.length);
  const ex = hits(text, LEX.example); put('examples', 3, share(ex.length, st.length), ex);
  const detail = hits(text, /\b[\w.-]{1,200}\.\w{1,5}\b|[A-Za-z]:\\\S+|\b\d[\d.,%-]*\b/g); put('granularity: names and numbers', 3, share(detail.length, n), detail);
  const aside = hits(text, LEX.aside); put('asides', 3, share(aside.length, st.length), aside);
  const fix = hits(text, LEX.selfcorrect); put('self-corrections', 3, fix.length, fix.length ? st.filter((s) => { LEX.selfcorrect.lastIndex = 0; return LEX.selfcorrect.test(s); }) : []);
  put('pasted material', 3, pasted.join('').length + unsure.length);

  // 4. What the words do
  lex('politeness', 4, 'polite'); lex('protecting themselves', 4, 'selfshield');
  const pre = hits(text, LEX.presuppose); put('presuppositions', 4, pre.length, pre);
  const vague = hits(text, LEX.vague); put('judged by an unstated standard', 4, share(vague.length, n), vague);
  lex('taking control', 4, 'control'); lex('handing over control', 4, 'delegate');
  const bid = hits(text, LEX.bid); put('check-ins', 4, bid.length, bid);

  // 5. What they feel
  const pos = hits(text, LEX.positive).filter((x) => !/^(?:no|w)$/i.test(x)), bad = hits(text, LEX.negative);
  put('positive words', 5, share(pos.length, n), pos); put('negative words', 5, share(bad.length, n), bad);
  put('arousal', 5, share(marks.length + caps.length + hits(text, LEX.swear).length + hits(text, LEX.absolute).length, st.length));
  lex('swearing', 5, 'swear');
  const laugh = hits(text, LEX.laugh); put('laughter next to criticism', 5, laugh.length && bad.length ? laugh.length : 0, laugh);
  const flat = LEX.flat.test(text.trim()); put('flat reply', 5, flat ? 1 : 0, flat ? [text.trim()] : []);
  const mixed = st.filter((s) => { LEX.positive.lastIndex = 0; LEX.negative.lastIndex = 0; return LEX.positive.test(s) && LEX.negative.test(s); }); put('praise and criticism in one sentence', 5, mixed.length, mixed);
  lex('attachment to the idea', 5, 'ego');
  const again = hits(text, LEX.again); put('having to say it again', 5, again.length, again);

  // 6. Body language exists only in pictures or video
  if (context.attachments?.length) put('pictures sent', 6, context.attachments.length, context.attachments.map((a) => a.file_path || a.type));

  // 7. What surrounds the message
  put('message length', 7, n);
  if (context.gapMinutes !== undefined) put('minutes since the last answer', 7, context.gapMinutes);
  if (context.interrupts?.length) put('stopped the work', 7, context.interrupts.length, context.interrupts.map((i) => i.reason));
  if (context.whileWorking) put('sent while work was running', 7, 1);
  lex('time pressure', 7, 'time'); lex('audience', 7, 'audience');
  return { signals: out, statements: [...st, ...later], own: `${text}\n${unsure}`.trim(), unsureFrom: later.length ? st.length + 1 : 0, pasted, words: n };
}

// Where each value stands among this person's earlier messages: 0 is the lowest they ever were, 1 the highest, 0.5 is usual.
export function compare(signals, history) {
  const ranks = signals.map((signal) => ({ signal, below: 0, same: 0, seen: 0 }));
  let rows = 0;
  for (const past of history) {
    if (rows++ % 256 === 0) beat();
    for (const row of ranks) {
      const x = past[row.signal.id];
      if (x === undefined) continue;
      row.seen += 1;
      if (x < row.signal.value) row.below += 1;
      else if (x === row.signal.value) row.same += 1;
    }
  }
  return ranks.map(({ signal, below, same, seen }) => ({ ...signal, rank: seen ? (below + same / 2) / seen : null, seen }));
}

// What each signal can mean, for the review sheet. 
export const WARNINGS = ['presuppositions', 'having to say it again', 'stopped the work', 'negative words', 'praise or blame by negation', 'statements that end as questions', 'laughter next to criticism', 'flat reply', 'praise and criticism in one sentence', 'swearing', 'self-corrections'];

export const MEANING = {
  'sentence length': 'short: certain, urgent or annoyed; long: nuance or thinking aloud',
  'subordinate clauses': 'many: hedged or layered thought',
  'passive voice': 'distance from who did it, or a systemic view',
  '"you" words': 'about what you did or should do', '"we" words': 'a shared problem', '"I" words': 'their own view and experience', '"they/it" words': 'someone or something else is at fault',
  'actions turned into nouns': 'hides who is responsible',
  'must words': 'not negotiable', 'should words': 'an ideal or an outside standard', 'could words': 'an idea, not an order',
  hedging: 'a softened complaint, or real doubt', absolutes: 'emphasis or strong feeling, rarely literal',
  'technical terms': 'precision, authority, or borrowed words', metaphors: 'the picture they have of the work',
  'praise or blame by negation': 'mixed feelings, or holding praise back',
  'pitch: marks and emoji': 'engagement or agitation', 'statements that end as questions': 'disbelief, or seeking confirmation', 'trailing off': 'tired, doubtful, or leaving something unsaid',
  'pace: run-on sentences': 'excitement or hurry', fillers: 'searching for words, or softening', 'volume: capitals': 'the point they fear was not heard', 'stressed words': 'what matters most in the sentence', 'cadence: uneven sentence lengths': 'even and short: impatient; uneven: relaxed or thinking',
  'density: different words': 'low: repeating or processing aloud', 'main point arrives after': 'early: decided; late: explaining the way there', requests: 'how much is being asked for', examples: 'theory first, or facts first', 'granularity: names and numbers': 'low: strategy; high: details',
  asides: 'where worries and hidden priorities sit', 'self-corrections': 'the first version is the honest one', 'pasted material': 'reference, not their own voice',
  politeness: 'saving your face, or distance', 'protecting themselves': 'unsure of the point', presuppositions: 'takes it as given that something is wrong', 'judged by an unstated standard': 'find the standard they measure against',
  'taking control': 'trust is lower here', 'handing over control': 'trust, and an expectation of initiative', 'check-ins': 'are you following?',
  'positive words': 'praise, if it is about your work', 'negative words': 'a complaint, if it is about your work', arousal: 'energy, good or bad', swearing: 'strength of feeling', 'laughter next to criticism': 'a real complaint made light',
  'flat reply': 'content, tired, or disappointed', 'praise and criticism in one sentence': 'the criticism is the message', 'attachment to the idea': 'disagree with care and proof', 'having to say it again': 'they think it was not heard',
  'pictures sent': 'look at them before you judge', 'message length': 'effort they had to spend', 'minutes since the last answer': 'waiting, away, or done with it', 'stopped the work': 'it was going the wrong way', 'sent while work was running': 'could not wait', 'time pressure': 'rushed, so less nuance', audience: 'said for others too',
};
