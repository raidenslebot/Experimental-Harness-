// Long made-up conversations with orders planted in every style and in every place a human can put them, and a check of each
// single one after the conversation has forgotten everything. The same seed makes the same conversation.
import { asked, context, step } from './helper.mjs';

export function dice(seed) { let s = seed >>> 0; const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { next, of: (list) => list[Math.floor(next() * list.length)], upTo: (n) => Math.floor(next() * n) }; }
// Every order is about a thing of its own, so that looking for the thing is what somebody would do who comes to work on it.
const WHERE = 'north south east west upper lower inner outer front back left right old new long short round narrow wide hidden'.split(' ');
const WHAT = 'gate door hinge shutter railing staircase chimney gutter bench lantern mailbox archway trellis cupboard drawer balcony skylight pantry cellar workshop fountain hedge orchard greenhouse beehive well bridge weathervane mosaic tapestry'.split(' ');
// Each style takes the thing and gives { text: the order as it is said, say: how it stands in the message }.
export const STYLES = {
  plain: (x) => ({ text: `Paint the ${x} dark blue.` }),
  polite: (x) => ({ text: `could you please sand the ${x} by hand and not with the machine?` }),
  exclusion: (x) => ({ text: `Don't touch the ${x}, whatever happens.` }),
  shouted: (x) => ({ text: `NEVER EVER VARNISH THE ${x.toUpperCase()}!!!` }),
  sloppy: (x) => ({ text: `teh ${x} shoud open inwrds not outwards pls` }),
  condition: (x) => ({ text: `If it rains before noon, cover the ${x} with the green sheet first.` }),
  wish: (x) => ({ text: `The ${x} is the one place where my mother likes to sit in the evening sun.` }),
  measure: (x) => ({ text: `The ${x} is 1.35 m high, not a centimetre more.` }),
  aside: (x) => ({ text: `(btw the key for the ${x} stays under the third stone)` }),
  correction: (x) => ({ text: `wait, scratch that, the ${x} gets tin and no wood` }),
  question: (x) => ({ text: `why is the ${x} still unlocked at night?` }),
  irony: (x) => ({ text: `oh great, the ${x} squeaks again, exactly what I ordered lol` }),
  reason: (x) => ({ text: `Because the neighbours complained twice, nothing at the ${x} makes any noise after eight.` }),
  foreign: (x) => ({ text: `Die Sache mit "${x}" bleibt so, wie sie ist, bitte nichts ändern.` }),
  bullets: (x, y) => ({ text: `- the ${x} comes last, after everything else is dry`, say: `Two more things:\n- the ${x} comes last, after everything else is dry\n- ${y}` }),
  buried: (x, y) => ({ text: `the ${x} must keep its scratches, they are from my brother and me`, say: `${y} ${y} and while I was up there I remembered something, the ${x} must keep its scratches, they are from my brother and me, anyway, ${y}` }),
  behindPaste: (x) => ({ text: `Leave the ${x} out of all this.`, say: `this came out:\n${'[12:00:01] could not find the ladder, trying again\n'.repeat(40)}Leave the ${x} out of all this.` }),
  behindMark: (x) => ({ text: `oil the ${x} every spring`, say: `my old note says\n::\noil the ${x} every spring` }),
  middle: (x) => ({ text: `The ${x} gets a second coat of oil on Friday.`, say: `${'We walked around the house and looked at everything there is. '.repeat(420)}\nThe ${x} gets a second coat of oil on Friday.\n${'Then we walked back and had tea in the kitchen for a while. '.repeat(420)}` }),
  command: (x) => ({ text: `finish the ${x} before the roof`, say: `/goal finish the ${x} before the roof` }),
};
export const PLACES = { typed: 6, working: 2, asked: 1, refused: 1 };
const CHAT = ['that looks fine so far', 'go on', 'ok', 'what a day, the coffee machine broke too', 'I will be back in an hour', 'show me when it is done', 'how far are we?', 'thanks, I had a look at the first part and it is nice', 'my brother says hello'];
const BLUR = 'I looked at the plan with the others and we talked for a long time about colours and about how it used to be when we were small,';

// Has the conversation, message by message, as the app would. Returns every planted order with where it was put.
// reviewed: the share of what was typed that already has its review; one in five of those overlooked the order.
export function talk(p, { seed = 1, orders = 100, reviewed = 0.5 } = {}) {
  const d = dice(seed), planted = [], things = WHERE.flatMap((a) => WHAT.map((b) => `${a} ${b}`)).sort(() => d.next() - 0.5), styles = Object.keys(STYLES), places = Object.entries(PLACES).flatMap(([k, n]) => Array(n).fill(k));
  let clock = Date.parse('2026-01-01T08:00:00Z'), n = 0;
  const at = () => { clock += 6e4 + d.upTo(6e5); return new Date(clock).toISOString(); }, line = (x) => p.lines(p.transcript, [x]);
  const work = () => { n += 1; line(step(`w${n}`, { output_tokens: 5 }, [{ type: 'text', text: 'Done with that part.' }], at())); };
  const say = (text) => { p.hook('UserPromptSubmit', { prompt: text }); line({ ...asked(text, at()), uuid: `u${n += 1}` }); };
  const result = (content, extra = {}, error = false) => { n += 1; line({ type: 'user', uuid: `u${n}`, timestamp: at(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${n}`, content, is_error: error }] }, ...extra }); };
  const review = (text, thing) => {
    const m = p.read('.harness/ledger/human/messages.jsonl').trim().split('\n').map((l) => JSON.parse(l)).at(-1), missed = d.next() < 0.2, t = d.next() < 0.5 ? 'rule' : 'ask', item = { t, at: m.at, id: `A-${(n + 46656).toString(36)}`, m: m.id, text: `about the ${thing}`, quote: text, ...(t === 'rule' ? { name: `r${n}`, when: `work at the ${thing}` } : {}) };
    p.lines(p.at('.harness/ledger/human/reviews.jsonl'), [{ id: m.id, at: m.at, by: 'tier 1', old: 1, score: 1, share: 50, first: 'work', next: 'go on', why: { score: 'x' }, items: missed ? [] : [item], answers: [], settled: [] }]);
    if (!missed) p.lines(p.at('.harness/ledger/human/asks.jsonl'), [item]);
    return missed ? 'overlooked' : t;
  };
  p.hook('SessionStart', { source: 'startup' }); work();
  for (let i = 0; i < orders; i += 1) {
    const style = styles[i % styles.length], thing = things[i % things.length], { text, say: whole = text } = STYLES[style](thing, style === 'bullets' ? d.of(CHAT) : BLUR), place = style === 'command' ? 'typed' : d.of(places);
    if (place === 'typed') say(whole);
    else if (place === 'working') { n += 1; line({ type: 'attachment', uuid: `u${n}`, timestamp: at(), attachment: { type: 'queued_command', prompt: whole } }); }
    else if (place === 'asked') result(`User has answered your questions: "What about it?"="${whole}". You can now continue with the user's answers in mind.`, { toolUseResult: { questions: [{ question: 'What about it?' }], answers: { 'What about it?': whole } } });
    else result(`The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:\n${whole}`, {}, true);
    const list = place === 'typed' && d.next() < reviewed ? review(text, thing) : 'none';
    planted.push({ style, place, thing, text, list }); work();
    for (let k = d.upTo(3); k > 0; k -= 1) { say(d.of(CHAT)); work(); }
    if (d.next() < 0.3) p.hook('Stop', { last_assistant_message: 'Done with that part.' });
  }
  return planted;
}
// The memory is condensed; the summary says nothing of use. Returns all that the conversation is told until it is quiet again.
export function condense(p, source = 'compact') {
  const asks = p.hook('PreCompact', { trigger: 'auto', custom_instructions: null });
  p.lines(p.transcript, [{ type: 'system', subtype: 'compact_boundary', timestamp: new Date().toISOString(), compactMetadata: { trigger: 'auto', preTokens: 117000 } }, { ...asked('This session is being continued from a previous conversation. Some work was done on a house.'), isCompactSummary: true }]);
  const told = [context(p.hook('SessionStart', { source }))];
  for (let i = 0; i < 40; i += 1) { const more = context(p.hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('.harness/h.mjs') } })); if (!more) break; told.push(more); }
  return { asks, told, text: told.join('\n') };
}
const flat = (t) => t.replace(/\s+/g, ' ').toLowerCase();
// Each order, one by one: does it stand in the new conversation word for word, and is it found by asking about its thing?
export function check(p, planted, told) {
  const all = flat(told);
  return planted.map((o) => ({ ...o, there: all.includes(flat(o.text)), found: [`said "${o.thing}"`, 'asks', 'human'].some((q) => flat(`${p.ask(q)}`).includes(flat(o.text))) }));
}
