# Handoff, 2026-12-25

For whoever goes on with this harness and knows nothing of the work so far.

## Where things are
| Branch | What it is |
|---|---|
| `main` | the last released version |
| `claude/stage1` at `bdc9625` | the first stage, the base of everything here |
| `claude/duet-handoff` (this one) | `bdc9625` plus 24 changes, one commit each, plus these notes, `panel/` and `deepseek/` |

Read the code in `.harness/`: `core` storage, locks, clock and values; `run` events, the process that stays, systems; `human` what the human said, reviews, complaints; `lead` slots, bank, limits, who leads; `prove` guards, claims, attempts; `know` index and search; `grow` changing itself and the gate; `host` what is written for the app; `tests`, `bench`.

## State
- **Tested:** 189 of 189 tests on Linux with Node 22, all 23 changes together. In the real app (2.1.358 on Linux, with a scripted stand-in for the model) 17 of 17 checks, with the changes up to "The proof in the real app fits…".
- **Never run on Windows.** That is the first thing to do.
- **Not merged.** `main` and `claude/stage1` are untouched.
- **Known faults:** 17, in `notes/open-faults.md`. Twelve have a test that fails today, in `notes/faults/`. They stand apart so that the normal run stays green.

## The 24 changes
1 to 3 guards: a broken harness never lets a risky step through; harm hidden inside another command is refused; a second conversation is only guarded. 4 to 6 locks, the process that stays, notes for tier 1. 7 overlapping work is seen before it is given out. 8 to 10 honest reviews and complaints. 11 to 19 slots, bank, judge, values, gate. 20 to 22 full disk, power cut, records of any length. 23 after the human's Stop nothing wakes anybody until they write again. 24 the proof no longer takes a resting conversation for a busy one.
Details, measurements and limits: `notes/scoring.md`, `notes/slots.md`, `notes/stress.md`, `notes/research.md`.

## Beside the code
- `panel/`: version 3 of the status panel for the desktop app (`panel/NOTES.md` first). 32 of 32 tests on Linux in a stand-in, never run on Windows in this version.
- `deepseek/`: patches to put on top with `git am -3`, and their notes. Not in the code of this branch yet.

## Testing
From the root, Node 22.13 or later and git:

    node --test ".harness/tests/*.test.mjs"
    node .harness/bench/app.mjs          the proof in the real app

On a slow computer run the files in four to six heaps side by side. A fault test: copy its file from `notes/faults/` into `.harness/tests/` and run `node --test` on it.

## Rules that hold
- A harness made from this one for a project is its child: identical, but for one folder of its own under `.harness/adapters/`. Core, panel and page are the same code everywhere.
- No fixed values: tier 1 decides them. `score.drift` has none yet, so calm messages earn nothing until it is set (`h values set`).
- The human's Stop and stop orders always work. Never a blocking guard on Stop or Interrupt.
- Only real numbers. What can't be measured says so.
- Texts of the harness never speak of what answers, not even to deny it.
- A change goes in only with a test that fails without it, and never makes another test weaker.
- Nothing about a person or a project goes into this repository. It is public.
- One user variable `DEEPSEEK_API_KEY` holds the key for all harnesses on a computer. It is never written into a file, a log or a chat.

## Next
`OPEN.md`, from top to bottom.
