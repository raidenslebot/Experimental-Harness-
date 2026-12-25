# Found and not fixed

In files that somebody else works on, or a choice that isn't mine. **1 to 12 have a test in `faults/` that failed on bdc9625 plus the merge page plus scoring plus round 2.** Copy the file into `.harness/tests` and run `node --test` on it. The first ones can lose or double words of the human.

## human/* and run/systems/human.mjs (`faults/human.test.mjs`)
1. **A message whose line a power cut destroyed is gone for good**, though the chat's own record still has it. `heard.jsonl` says the line is known, and the bookmark is past it. Mend in `record.mjs`, `lines()`: count a heard line only if its message is on record, and read the chat from the start again when one is missing.
2. **A chat that is split off from another one doubles every message**, because the app gives the copies new ids. Mend: `forkedFrom.messageUuid` where the row has it, otherwise the same words at the same second are the same message.
3. **Such a chat is also taken for one from before the harness**: it gets the takeover orders, and its record is copied again (`takeover.mjs`, `meet`), with old and with new ids. Mend: if all its messages are known from another chat, only note it.
4. **Stops at the same moment get lost** (`record.mjs`, `around`): 11 and 9 of 12 noted. It needs `withLock('human', ...)`, as `row` has.
5. **On a full disk nothing can be freed**: the step that deletes something waits for a review, and no review can be stored. Mend in `first()`: let it pass if a small file can't be written. "harness off" works there since 0004.
6. **Any error in the log lets everything pass unreviewed** (`first()`): one from the background is enough, and one logged while the clock was ahead does it for as long as that. Mend: only errors of this step, and only between the message and now.

## lead/* (`faults/lead.test.mjs`)
7. **A weekly reset lands on the wrong day** (`usage.mjs`, `parseReset`): "Dec 28, 2pm" is read as 28 o'clock today, so the limit counts as reset too early.
8. **A reset given as the time until then** ("in 3 hr 12 min") isn't understood.
9. **"25:99" and "17pm" become a time.**
10. **On the day the clocks go back** a reset more than 24 hours away isn't found.
11. **After the computer's clock is put right, the old correction still counts** until a server is asked again. It was 8 hours behind: the line says "was reset, all tiers may work again", and newer readings of the app are ignored for 8 hours. Mend: keep the correction only while `Date.now() - os.uptime()` stays where it was.
12. **Two chats that write their first message at once both lead**: 3 of 12 times (`leader.mjs`). Mend: take the lead under a lock, or create the file with `wx`.

## Without a test in faults/
13. **With 554 MB of pasted logs on record a new message takes 32 s**, and the app stops an event after 60 s. The likely cause is `related()` in `human/knowing.mjs`, which goes through the words of every old message (read in the code, not measured). Mend: only the first few thousand letters of each. See it with `tools/attack/long.mjs`.
14. **What is said in a chat with a working tree of its own (git worktree) is recorded in that tree** and goes with it when the tree is removed, if the project keeps `.harness` in git. If it doesn't keep `.claude`, no harness runs there at all. Which tree the harness belongs to is a choice. See it with `tools/attack/tree.mjs`.
15. **Without a decided `serve.patience` nothing has a time limit** (`core/values.def.json`): a thread that hangs is never replaced. It needs a baseline.
16. **With a damaged `project.json` everything but reading is refused**, also the edit that would mend it. The human hears it and has to mend it by hand, or write "harness off".
17. A message that is recorded late stands behind newer ones in the log. Its time is right.
