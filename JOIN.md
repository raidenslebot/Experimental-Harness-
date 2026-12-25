# Join of `claude/one` and `lines`

The joined harness keeps the stricter reviews, guards, slot accounting and recovery from `claude/one`. It also keeps transcript carry and handover, batched programs, cost accounting, weekly pacing and search from `lines`. Both pending search patches are integrated.

| Conflict under `.harness/` | `claude/one` | `lines` | Settlement and proof |
| --- | --- | --- | --- |
| `grow/gate.mjs` | Catch rewritten tests that have lost their meaning and use the accepted gate. | Report what the old tests say and isolate the gate from the surrounding conversation. | The cross-version and deaf-harness runs also report old-test failures. Test and gate processes use the rehearsal environment filter. `tests/gate.test.mjs`. |
| `grow/rehearse.mjs` | Exercise slots reserved before birth, protected writes and attempts to impersonate the judge. | Run the rehearsal by hand and independently of the surrounding conversation. | One rehearsal retains the expanded scenes and filters the subprocess environment. `tests/gate.test.mjs`, `tests/places.test.mjs`. |
| `h.mjs` | Honor the off switch when the harness is broken or storage is full. | Try a working implementation and refuse risky actions if hooks cannot answer. | Check the off file before loading a hook. The fallback and failure rules apply while on. `tests/disk.test.mjs`, `tests/closed.test.mjs`. |
| `human/review.mjs` | Validate coverage, quotations, scoring and confirmation that work is over. | Keep covered requests and rules in the original words. | Save missing quotations from the coverage sets after validation. The done check sees the recovered requests. Explicit rules still become trusted lessons. `tests/review.test.mjs`, `tests/carry.test.mjs`. |
| `lead/bank.mjs` | Recover interrupted bank operations, keep nested archives, free slots and respect a stop. | Use a shared transcript search and give the next session interrupted-work details. | Recall gathers and saves the records under the bank lock before searching every archive. Rearm frees each place once and includes the handover detail. `tests/bank.test.mjs`, `tests/pause.test.mjs`, `tests/handover.test.mjs`. |
| `lead/panel.mjs` | Show pause time and incoming agents with reserved places. | Show real limits, weekly pace, parent and effort. | One snapshot supplies both sets of fields and joins agent data by ID. `tests/week.test.mjs`, `tests/pause.test.mjs`, `tests/places.test.mjs`. |
| `prove/guard.mjs` | Protect the real destinations of files and recognize folder names containing a tilde. | Detect harmful operations inside nested commands. | One shell parse serves the shared doorway and command checks. The real-path and nested-command checks both apply. `tests/guard.test.mjs`, `tests/windows.test.mjs`. |
| `run/events.mjs` | Keep pauses, judge provenance, slot cleanup, guest guards and full-storage notices. | Record late words before compaction and route program steps through the hook pipeline. | Register each stage once. Internal program reads skip the read-length prompt. `tests/pause.test.mjs`, `tests/judge.test.mjs`, `tests/places.test.mjs`, `tests/leader.test.mjs`, `tests/disk.test.mjs`, `tests/carry.test.mjs`, `tests/program.test.mjs`. |
| `run/host.mjs` | Keep reservation rollback callbacks on each event. | Deliver oversized context across successive replies. | The event carries rollback callbacks, and the response drains the deferred context. `tests/places.test.mjs`, `tests/carry.test.mjs`. |
| `run/parts.mjs` | Expose declaration-level work ownership. | Expose said, account, recall and handover. | Each command uses one module registration. `tests/ground.test.mjs`, `tests/account.test.mjs`, `tests/carry.test.mjs`, `tests/handover.test.mjs`. |
| `run/systems/human.mjs` | Require review before work and refresh the done lock when new words arrive. | Replay the words after compaction and recover late answers from the transcript. | One scan records late messages and refreshes the lock. The review gate and carry replay use that record. `tests/first.test.mjs`, `tests/review.test.mjs`, `tests/answers.test.mjs`, `tests/carry.test.mjs`. |
| `run/systems/minds.mjs` | Correlate births, reserve and free places, protect the judge and track work by declaration. | Rank initial files by the task headline and recover prior work, lessons and relevant words. | One origin lookup supplies identity, scope and the initial pack. The first-step hook replays handover and lessons after compaction. `tests/places.test.mjs`, `tests/judge.test.mjs`, `tests/ground.test.mjs`, `tests/handover.test.mjs`, `tests/carry.test.mjs`. |
| `run/systems/work.mjs` | Check working directories, protected edits, declaration ownership and shell output. | Enforce human-only overrides across wrapped commands and exclude record-backed material from summaries. | The shared doorway handles wrapped commands. The work hooks keep the path and ownership checks, summary instructions and trimming for ordinary replies. `tests/gate.test.mjs`, `tests/guard.test.mjs`, `tests/ground.test.mjs`, `tests/carry.test.mjs`, `tests/program.test.mjs`. |
| `tests/gate.test.mjs` | Prove that hollowed tests are rejected and justified expectation changes pass. | Exercise wrapped human-only commands and subprocess isolation. | Both sets of assertions remain in the suite, including the harmless quoted-command control. |
| `tests/index.test.mjs` | Exercise recovery from a damaged index. | Exercise task ranking, member uses, deeply nested XML and fast exact lookup. | Both sets of cases remain. The patches add extended member uses, history-based ranking, files-first output and extractor failure coverage. |

## Search patches and repairs

- Patch 2 finds member uses across lines and through type arguments, optional access, scope resolution and pointer access. It uses the existing decoder and reports oversized text left unsearched. It tries other capitalization after a single-name miss.
- Patch 3 ranks task files using filenames, paths, declarations, body text, local history and prior task titles. Incremental updates preserve file IDs and their history. Damage recovery and the exact-name lookup still use the same index.
- Restored the fivefold headline weight from the original task-ranking change. The stemmed index and the separate scoring of follow-up text still apply. The ranking test stayed unchanged.
- A program edit now supplies old and new line ranges to the declaration tracker. Shell output from a program stays with the program until its result is returned. A regression test checks both behaviors.

## Token-saving audit

- `27ae06e` and `a3b4f7d` retain declaration-level coordination and limit parallel conversations to guard checks. The batched-edit repair applies the same coordination to program steps.
- `5a850ca`, `df0d940`, `8edf6ca` and `9fd6871` retain the compaction defaults, idle compaction, verbatim carry in spoken order, incremental transcript reads and handover after compaction or interruption.
- `04841a0` and `2d94384` retain batching guidance, program output budgets, scoped readers with quote checks and cached findings with dependencies. `de41918` and `fc8e738` retain cost attribution and pacing across both usage windows.
- `3d07b8e`, `26e7507`, `fa0f381` and `127b3fb` retain headline-led file discovery, short terms that disambiguate a quote, declaration-first answers and exact lookup without loose-candidate scans.

## Deliberate omissions

- Superseded implementations for rewritten-test reporting, subprocess filtering, shell doorway checks, transcript recall and agent origin tracking were consolidated. This leaves one implementation per job.
- External-repository trials and live service calls were outside the offline verification. The repository index and commit history were left untouched.

## Proof

`node --test --test-concurrency=4 ".harness/tests/*.test.mjs"` exited successfully with 262 tests, 261 passed, 0 failed and 1 skipped. The existing link-traversal test skipped because the runner could not create its file symlink. All four gate tests ran and passed.
