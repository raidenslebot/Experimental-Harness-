# Stress round: fixes for the first stage

Two rounds, on `claude/stage1` at **bdc9625**. Nothing was tried on Windows.

- Round 1: 0001 to 0003. They are on the merge page already, as 0004 to 0006 there.
- Round 2: 0004 to 0006 here. They go **on top of** the merge page's seven patches **and** the three in `harness-fixes/scoring`, in this order: `git am -3 merge-page/000[1-7]*.txt scoring/*.patch stress/0004* stress/0005* stress/0006*`. All together 148 of 148 tests pass on Linux with Node 22.24. Not tried together with `harness-fixes/slots`: both change `run/events.mjs`, `run/open.mjs` and `run/serve.mjs`.

## Round 1

### 0001 A lock that somebody died with goes to one other, never to two
`core/store.mjs`, `core/pulse.mjs` (new), `tests/core.test.mjs`

Cause: whoever found a dead lock removed the file by its name. A slower one that had looked at the same moment removed the lock the faster one had just taken.

| 12 processes, 20 s, killed at random moments | entries | deaths | two inside at once |
|---|---|---|---|
| before, first run | 2,578 | 2,232 | 6 |
| before, second run | 1,677 | 2,122 | 0 |
| an earlier lock patch, two runs | 35 and 41 | 2,079 and 2,017 | 0 and 0 |
| now, two runs | 4,784 and 1,829 | 2,311 and 2,075 | 0 and 0 |

Chance decides how often it shows, so a new test forces the bad moment: before, both are inside every time, now never. An earlier patch keeps two out, but whoever dies in its short turn holds everybody up for 30 s. That is why it only got 35 entries through. **Don't take that patch as well.**

Four more faults in the same function, each with a test:
- A lock left behind while the clock was ahead made everybody wait until the clock got there, for good if it was a year.
- When the clock jumped ahead, a lock in use looked old and was taken away at once.
- A process number from Windows was looked up in a Linux on the same folder, wasn't there, and the lock was taken away.
- A folder that takes no files was waited for without end. A full disk left an empty lock behind, and that held everybody up for 30 s.

### 0002 The process that stays: slow is not hanging, and nobody waits for good
`run/serve.mjs`, `run/brain.mjs`, `core/transcript.mjs`, `tests/serve.test.mjs`

Why the test hung on a busy computer:
1. A new thread said it was ready before it had read its parts. On a busy computer that takes longer than one event may take, so a healthy thread was thrown away as hanging, and the next one started slower still. Shown under load (nice 17 behind 8 busy processes on 4 cores): 2 of 5 runs failed before, 0 of 5 now. A test forces it without load.
2. The failed test then couldn't remove its folder, because the process was still writing there: 12 of 12 times. So the process was never told to end, and the test waited for it for good. Your ffb836f has mended that half already.

Also found there, each with a test unless it says otherwise:
- A question to a thread that hangs while a new version takes over never got an answer, because the sign of life was asked of the new thread.
- When a thread fell, whoever asked at the same moment could fall with the next one and only heard "Ask once more". They are now asked again one after the other.
- What a cut-off thread held stayed locked for 30 s. A message of the human that came in then wasn't written down in time.
- At the end of a conversation the process waited for whatever program its thread had started (12 s for a program of 12 s). Now it ends after half a second.
- Once the harness is taken out, an open conversation no longer brings the folder back every 30 s (no test).

### 0003 Notes for tier 1 and attempts survive two at the same moment
`run/memo.mjs`, `prove/ledger.mjs`, `tests/together.test.mjs` (new)

- Notes for tier 1 were deleted with the ones being handed over: 571 of 1,600 gone with 7 processes, now 0, and none twice.
- Two attempts logged at once both became number 1, and the second took the name of the first one's kept state. Now each has its own.

## Round 2

### 0004 A full disk is said out loud, and the way out works also then
`off.mjs`, `h.mjs`, `run/events.mjs`, `run/memo.mjs`, `run/serve.mjs`, `core/store.mjs`, `tests/disk.test.mjs` (new), `tests/off.test.mjs`

Tried on a real full disk of 24 MB.
- A message on a full disk wasn't recorded, and nobody was told. Now it is said once an hour, and the message is taken from the chat's own record once there is room.
- "harness off" failed on a full disk and with a damaged `.mcp.json`. Now the mark that switches it off comes first and needs no room; what couldn't be taken out is named, and saying it again finishes it.
- Half-written `.tmp` files stayed behind.

### 0005 What a power cut damages is noticed, and the index builds itself anew
`know/index.mjs`, `core/store.mjs`, `run/open.mjs`, `tests/index.test.mjs`, `tests/disk.test.mjs`

Each of 26 files the harness keeps, damaged in 9 ways (cut off, empty, zeros, end missing, noise, gone, wrong content): 234 cases, each followed by a whole turn.
- A damaged index never healed, not even with `h index --full`. Now whoever meets the damage marks it and the next build starts from nothing.
- A state file that holds `null` or a list where an object belongs stopped messages from being recorded. It is set aside now.
- A moment noted while the clock was ahead counted for as long as the clock had been ahead.

### 0006 The record of the messages opens at any length
`core/store.mjs`, `tests/core.test.mjs`

A log was read as one text, and no text can be longer than 512 MB. Eleven pasted logs of 50 MB were enough: from then on no message was recorded and no review asked for. Tried with a record of 554 MB: recorded again. See FAULTS 6 for the time it takes.

## Long chats and pasted logs (one run each, warm disk, made-up records)

| record | messages in it | on record after | first start | memory | every event after that |
|---|---|---|---|---|---|
| 1.0 GB | 519 | 519 | 2.0 s | 200 MB | 0.1 s |
| 2.0 GB | 1,029 | 1,029 | 3.7 s | 226 MB | 0.1 s |
| 5.0 GB | 2,543 | 2,543 | 9.2 s | 291 MB | 0.1 to 0.2 s |

The app gives an event 60 s. Taking a chat over copies its record, so 5 GB need 5 GB more room on a disk that can't share blocks.

| pasted into one message | the message | the next look | stop |
|---|---|---|---|
| 1 MB | 0.18 s | 0.10 s | 0.10 s |
| 10 MB | 0.59 s | 0.10 s | 0.13 s |
| 50 MB | 3.2 s | 0.10 s | 0.31 s |

## Held
- 60 messages with 29 of their processes killed at random moments: none lost, none twice, no broken line.
- 24 messages at the same moment from two chats, 10 decisions at once.
- The clock a year or 8 hours ahead, 8 hours or ten years behind, and put right in the middle: every message once and in order.
- Reset times in the night the clocks change, and in zones with half and quarter hours.

## Not tested
- Windows: nothing. Worth a run there first: `tests/core.test.mjs` and `tests/serve.test.mjs`.
- Network drives, and the same folder open in Windows and Linux at once (only imitated).

## Tools
`tools/attack/`: the attacks of round 2 (`CHECKOUT=<checkout> node <name>.mjs`); `kit.mjs` belongs to all of them. `gen.mjs` makes a chat of any size up, `big.mjs` runs it. `tools/all.sh <checkout>`: every test, four heaps at once.
`tools/lock-many.mjs <checkout> [processes] [seconds]`, `tools/busy.sh <checkout> <test name> <nice> <seconds> <runs>`, `tools/cleanup.mjs <checkout> [runs]`
