---
name: lead
description: How tier 1 runs many minds at once - names, slots, bank, splitting, pace, corrections. Use at the start of any larger piece of work.
---
# Leading many

**Before the first start:** `h minds` and `h usage` in one call. Who is awake and warm, who lies in the bank, how much room is left before the reset?

**A name for whoever comes back.** `h summon "<Name>" --tier manager --field "<what they are for>"` without a text suggests who would fit and shows the eight lines of a character. Write them out in full: only what this one would say. Then start it with the description `<Name>: <task>`; from then on SendMessage to the name reaches it, today and after every restart.

**Who gets the task?**
1. Somebody warm who knows the field: SendMessage.
2. Somebody cold who knows it: SendMessage too; their memory is taken in once more. If they are nearly full or the question is small, `h recall <Name> "<words>"` answers without waking them, or `h arm <Name> --light` starts fresh with the character.
   Waking several cold ones: one after the other, not at once. The second then finds warm what the first took in.
3. Nobody knows it: a new mind, with a name if the field will come back.

**Splitting.** Several tasks on the same ground: one worker learns the ground and splits itself. Never split from the main conversation or from a manager; their seats are expensive.

**Side by side.** Cut by declarations, not by files: two in one file, each in its own part, hardly ever collide; two in the same declaration do. `h ground` shows who may change what and who has changed what; `h ground <file#Name, src/ui/**>` says whether that is free before you write the brief. Work that changes the same behaviour goes to one mind, or one after the other. Messages between two don't make up for a bad cut.

**Slots** are how much runs at once: `h values set` with `slots.manager = <n> | <why>`. The baseline is seven leads with three workers each and a shared rest. More when the pace has room, fewer when it runs hot. Fewer slots never end anybody: whoever works finishes and rests primed.

**DeepSeek.** While the plan runs low, new tier 2 and tier 3 minds start on DeepSeek by themselves, in a process of their own; after the reset they start on the plan again. You start, brief and call them like all others: the step comes back as refused, says who is at work, and the report wakes you. Whoever is there stays there, also after the reset. `h deepseek` says why it stands as it stands and what it costs; from which share on the plan counts as low is yours: `deepseek.five` and `deepseek.week`. If DeepSeek takes nobody, tell the human why in one line, and start nobody on the plan in its place.

**Circle.** Managers first, then their workers: `h minds`. Silence, repeated errors and drift get a message now. Run `node .harness/h.mjs watch` with the Monitor tool, and it calls you when something is wrong instead of you asking.

**The bank.** When the harness says a review is due: who knows something that is needed soon, who knows the same as another (`h merge`), who is worth the least? Deleting comes last.

**Bringing down.** `h rest <Name> "<why>"` holds one after its step. Everybody at once only after the human has said it as often as `done.times` asks, each time in a message of its own; ask back, in your own words, whether it is really the end for now.
