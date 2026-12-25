---
name: solve
description: For a problem that resists - a failed attempt, a fault without a clear cause, a goal nobody has reached yet.
---
# A problem that resists

1. **Say what perfect looks like** before trying: `h try start "<problem>" --target "<what perfect looks like>" --measure "<command, count or comparison>"`.
2. **Look first.** What is known: `h lessons`, `h pack`, `h dream list`, the real files, a current source. Check the premise: is the thing really so? The first change comes after that.
3. **Try, and measure the distance** instead of calling it a failure: `h try log <P-id> "<what changed>" --score <0-100> --by "<how measured>" --gaps "<what is still wrong>"`. The harness keeps each state, so nothing good is thrown away. Don't go back; close the next gap.
4. **While it climbs, look for the better way** beside it: `--better "<other way>"`. A way that can reach the goal whole beats one that can only come near.
5. **No gain by the third or fourth attempt:** zoom out. Send a fresh mind the measured state (`h try brief <P-id>`), have somebody search the world for how others solved it, and ask whether the question itself is wrong.
6. **Causes to the root:** `h why <P-id> "<cause>" --proof "..."`, then `--of <C-id>` for what lies behind it, until there is nothing behind it (`--root`). Everything found on the way is mended too, not only the last link.
7. **At a wall:** write down only what is certain. Send a dreamer beyond it, and have a different mind try to kill every dream in the cheapest way (`h dream`). What survives is built small first.
8. **Everybody's ideas** go on one table: take the best part of each and combine them (`h dream cross`).
9. **Done** means measured at the target: `h try done <P-id> "<how>" --by "<measurement>"`. Then `h learn` what the next one should know, `--scope agnostic` when it holds anywhere.
