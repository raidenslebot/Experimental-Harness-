# Slots, judge, values, bank, gate, full stop: ten patches

Base: `claude/stage1` at **bdc9625**, then `harness-fixes/merge-page/0001` to `0007`, then `harness-fixes/scoring/0001` to `0003`, then these, each with `git am -3`. The lock patch I had is dropped: 0004 of the merge page covers it.

**0001 to 0009 are on the merge page already, as 0011 to 0019.** Only 0010 is new there: **take it as `0023-After-the-human-s-stop-….patch`**, the same change made on top of the page's 0022. It goes on top of the page's 0001 to 0022 with `git am -3`, and 189 of 189 tests pass on all of it.

Whole stack without the page's 0020 to 0022: 183 of 183 tests on Linux with Node 22, and 17 of 17 in the real app with 0001 to 0009 (2.1.358, `node .harness/bench/app.mjs`). A stand-in answers there in place of the model, so nothing was spent. **Nothing ran on Windows.**

| Patch | What it does |
|---|---|
| 0001 | Places are given out one by one, across processes, and come back. The bank |
| 0002 | What the harness and the app write down themselves is written by nobody else |
| 0003 | The judge counts only when the app started it and it answered |
| 0004 | Only tier 1 decides values, by tool, shell and script |
| 0005 | A test that names the review-first rule |
| 0006, 0007 | `claude/improve-check`, put on this stack. If you merge that branch yourself, leave these two out |
| 0008 | The gate sees tests that were emptied |
| 0009 | The proof in the real app fits the new reviews. With the ten waiting patches alone only 8 of its 17 held |
| 0010 | After the human's Stop nothing wakes anybody until they write again |

## What was found and what holds now
- **Slots.** Ten managers in one step: 10 at work with 7 places before, never more than 7 in 16 runs of the real app now. Places come back when a start fails, when another hook or the human refuses it, and when the app ends an agent on an error or a limit. That last one sends no stop event (`StopFailure` only), so before, each one cost a place for good.
- **Own agent types.** `general-purpose`, `Explore`, `Plan`, `claude` and `statusline-setup` took no place. In a chat that began under the harness they are refused, because nobody would measure them. In an older chat nothing else can start, so there each takes a worker's place. A `fork` takes a worker's place on its lead's account. Only the judge takes none.
- **Judge.** The event typed into a shell no longer counts. The chat must be one of the app's, a step in it must have started the judge with the harness's own brief, and the judge's own record must hold that very answer. Anything else is told and moves nothing.
- **Values.** A shell doesn't say which agent runs a command. The event before the step does, and leaves a pass for exactly those words, good once. A command from a script has none: it may look, not decide. The human's own terminal works as before, but `! node .harness/h.mjs values set` typed into the chat is refused.
- **Bank.** Every number and name of a banked agent leads to "in the bank". A light start (`h arm X --light`) told tier 1 to start and then refused it; it works now and keeps the earlier record. Banking, waking, merging and naming can be cut off anywhere and go on with the same command.
- **Order.** `h minds` lists managers first, then each one's workers, with a test.
- **Gate.** Without the review-first rule three tests failed, each by the way. Now one names it, and the rehearsal of improve-check refuses such a version. A test that keeps its name and loses its content is refused, together with the rule or one step before it.
- **Full stop.** Measured in the real app: Stop ends tier 1's turn and every agent at once. But a background program that ended later woke tier 1, and it went on for 9 and 10 more steps. Now that news waits for the human's next message. Requests to the model in the 11 seconds after Stop, with three background programs ending: none, from tier 1 or any agent. Also when Stop is pressed while tier 1 only waits, and in chats older than the harness.
  - **After Stop the app never wakes those agents again.** It answers a message to them with "was stopped and was not resumed". Whoever goes on is a new start with the same name, character and record, so they are not warm.
  - **Warm and resumable** is what the panel's switch does (`h switch off`, then `on`): everybody finishes the step they are in and rests, and with 0010 no background news wakes tier 1 meanwhile. That way was not run in the real app. Warm lasts five minutes or an hour, as `h heat` shows.
  - Not held back: messages from other programs, and a Stop pressed while nobody but a background program was running, because the app sends no sign of it. At the usage limit nothing changed, because work is meant to go on by itself after the reset. With `harness off` no part of the harness runs, so this doesn't either.

## What a determined agent with a shell can still do
Everything runs under one account, so nothing here is proof against forging. The usual ways are refused. A program in a file of its own can still write the ledger, make up a whole record in the app's folder, and hide which chat it runs in. Label the score "not protected against forgery".

## Open
- Two chats in one project without `oneLeader`: a new one takes along the named agents of the other, also working ones, as before.
- Places are counted per chat, not per project, as before.
- The gate runs changed tests up to four more times, or all of them when `tests/helper.mjs` changed: about four minutes then.
