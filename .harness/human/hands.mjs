// What an answer hands back to the human: a question, a request to click or confirm, an offer to choose, a wait for their word,
// "your word needed", or a "tell me if" or "when you're here". A hit is a warning that quotes the sentence; it never refuses.
// Quoted text, code, quoted lines and reports of what somebody else asked are no hits. A step that costs, reaches outside or
// cannot be undone may be asked about, because there the human has to decide. What only the human can do may be named once
// as a state; the same state named again is a hit.

// Quoted spans keep their quote marks and lose their words, so that no punctuation inside them can end a sentence.
const QUOTED = /"[^"\n]*"|“[^”\n]*”/g;
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;

// What a sentence may be about without a hand-back being a question: the step costs, reaches outside, or cannot be undone.
const WEIGHTY = /\b(?:push(?:ed|es)?|publish\w*|deploy\w*|releas\w*|delet\w*|overwrit\w*|forc\w*|send|sends|sent|sending|email\w*|upload\w*|post(?:ed|s)?|pay|paid|pays|payment|purchas\w*|charg\w*|money|cost|costs|paying|irreversib\w*|permanent\w*|undone|outside|external\w*|public\w*|remote)\b/i;
// Reported speech: what somebody else said or asked is not a question to the human.
const REPORTED = /\b(?:asked|asks|wrote|writes|said|says|replied|replies|quoted|quotes|reported|reports|suggested|proposed)\b/i;

const KINDS = [
  ['tell me', /\b(?:tell|let) me (?:know )?(?:if|whether|which|what)\b/i],
  ['when you are here', /\bwhen you(?:'re| are)?\s+(?:here|back|free|around|at (?:your|the) (?:desk|computer|screen))\b|\bwhen you get back\b/i],
  ['your word', /\b(?:wait(?:ing|s)?\s+(?:for|on)|await(?:ing)?|need|needs)\s+your\s+(?:word|go-ahead|go ahead|say-so|nod|approval|confirmation|sign-off|answer|reply|OK|okay)\b|\byour\s+word\s+(?:is\s+)?needed\b/i],
  ['shall I', /\bshall I\b/i],
  ['click or confirm', /\b(?:please|can you|could you|would you|just|kindly|go ahead and|you only need to)\s+(?:click|press|tap|confirm|approve)\b|\b(?:click|press|tap)\s+(?:the|on|yes|no|ok|allow|approve|confirm|it|this|that)\b|\b(?:say|reply|type|answer)\s+(?:yes|no|ok|go|approve|confirm)\b/i],
  ['offer to choose', /\b(?:would you (?:prefer|rather|like me to)|do you (?:prefer|want me to|want us to)|want me to (?:choose|pick)|which (?:one )?(?:do you|would you) (?:prefer|want|like|choose|pick)|you (?:choose|pick|decide)|the choice is yours|it(?:'s| is) your (?:choice|call|decision))\b/i],
];
// A human-only step named as a state, not as a request. The first naming is allowed; the same state again is a hit.
const STATE = /\bonly the human can\b|\b(?:still )?(?:waits|waiting) for the human to\b|\bthe human still (?:has|needs) to\b/i;
const stateKey = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// Each sentence of the answer, with the quoted spans and code taken out for the test but kept for the words shown.
function sentences(text) {
  const kept = text.replace(CODE, (m) => m.replace(/[^\n]/g, ' ')).split('\n').map((l) => (/^\s*>/.test(l) ? ' '.repeat(l.length) : l)).join('\n');
  const masked = kept.replace(QUOTED, (m) => m.replace(/[^"“”]/g, 'Q'));
  const out = [];
  for (const m of masked.matchAll(/[^.!?\n]+[.!?]*|[.!?\n]+/g)) {
    const shown = kept.slice(m.index, m.index + m[0].length).trim();
    if (shown && /[\p{L}\d]/u.test(m[0])) out.push({ shown, test: m[0].trim() });
  }
  return out;
}

// The sentences of an answer that hand a step back, with the kind of hand-back each one is.
export function hands(text = '') {
  const found = [], named = new Set();
  for (const s of sentences(String(text || ''))) {
    if (REPORTED.test(s.test) && !/\byou\b/i.test(s.test)) continue;
    if (WEIGHTY.test(s.test)) continue;
    if (/[?？]$/.test(s.test)) { found.push({ kind: 'question', sentence: s.shown }); continue; }
    const kind = KINDS.find(([, re]) => re.test(s.test));
    // "Nothing needs your approval" tells them nothing is waiting on them.
    if (kind && !(kind[0] === 'your word' && /\b(?:nothing|no|not|never|nobody)\b/i.test(s.test))) { found.push({ kind: kind[0], sentence: s.shown }); continue; }
    if (!STATE.test(s.test)) continue;
    const key = stateKey(s.test);
    if (named.has(key)) found.push({ kind: 'repeated', sentence: s.shown });
    else named.add(key);
  }
  return found;
}

// The warning that goes out with the answer: it quotes each sentence and gives the way out, without refusing anything.
export function warning(found) {
  if (!found.length) return '';
  return `Warning: this answer hands a step back to the human. ${found.map((h) => `"${h.sentence.slice(0, 240)}" (${h.kind})`).join(' ')} If the step is safe to take, take it and report what was done; a question is only for a step that cannot be undone, costs money or reaches somebody outside. What only the human can do is named once as a state.`;
}
