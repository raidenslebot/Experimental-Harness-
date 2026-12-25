# Unfinished work, most important first

Each point: what for, what exists, next step, done when.

1. **Run everything on Windows.** Nothing here ever ran there. Next: a copy of this branch in a new folder, all tests, first `core.test.mjs` and `serve.test.mjs`. Done when all pass, or each failure has a cause and a mend.
2. **Merge into `claude/stage1`, then install through the gate.** After 1. Keep the old version until the new one has held for a day. Set `score.drift` at the install.
3. **The two worst faults.** A conversation split off from another one doubles every message, and a power cut can lose a message for good. `notes/open-faults.md` 1 to 3 name file and mend. Done when their tests in `notes/faults/human.test.mjs` pass inside the normal run.
4. **The other known faults**, 4 to 17 there. 7 to 11 are wrong reset times of the usage limits, 12 lets two conversations lead at once.
5. **DeepSeek for new minds of tier 2 and 3 when the plan runs low.** Finished as two patches in `deepseek/` (226 of 226 tests on Linux with them, 21 of 21 checks in the real app). Next: read `deepseek/NOTES.md`, put them on top with `git am -3`, run the suite on Windows, then an independent review, then one small worker with the real key.
6. **The status panel inside the desktop app.** Version 3 is in `panel/`: the space is drawn in the pane, and minds, hand-offs and messages can be pressed and read in full. Next: open it on Windows in the app, look first whether the moving half takes the pointer and lies exactly on the picture; then a fresh reviewer; then its other open points in `panel/NOTES.md`. `panel/space/` is the same drawing for any web page.
7. **Lower cost.** Keep the leading conversation small and search the rest; hand over at about 120,000 tokens by itself with standing rules word for word; replace the cheapest minds before 100,000 tokens, where their price jumps; one note after two passed checks: "Report now, or name what is still unproven." Done when recorded work shows the saving and no order is lost.
8. **Standing rules a program can check.** Measured: a check written from a rule's words alone is right in 14% of its alarms, after one look at older commits in 82%. So the harness has to show each check its own past alarms before it holds. Half built (`notes/research.md`, part 2).
9. **Agents that stay primed** without using anything while the lead is paused. Stop is done (change 23). Resting and waking through the switch never ran in the real app.
10. **General or project only.** A gain in one project's harness is sorted, and general ones come back here. Prove it with two test projects.
11. **Any project.** Drop it into 10 public repositories of different languages and sizes, from empty to over 50,000 files, and list what needed a hand.
12. **Rest of the outside look:** `prove/guard.mjs` from line 150, `prove/shell.mjs`, `grow/sync.mjs` (does anything private leave the project?), search, `lead/usage.mjs`, `host/**`; leftovers of crashes (`state/index-<pid>`, `turn-*.lock`, `*.tmp`) that are never swept; a build that was killed leaves `index.lock`. Then every text the harness shows.
13. **Research that goes on:** what others found in the last 60 days, other open harnesses compared by tests, five new ideas each with the cheapest test that could disprove it.
