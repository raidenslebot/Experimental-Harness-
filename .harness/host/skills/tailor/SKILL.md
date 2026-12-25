---
name: tailor
description: Fits the harness to a project it was just put into, or takes over a project and a conversation that lived without it.
---
# Making the harness fit

1. **Whole view first,** in one call: `h doctor`, `h map`, `h human`, `h values`. Read what the project says about its goals (README, notes, design files).
2. **An older conversation** knows what no file says. If the harness has just taken this one over, hand that over first with `h harvest`. Leftover plans and notes of earlier work are checked against the files before anyone builds on them.
3. **project.json** in `.harness/`: `goals` in the human's own sense, `human` (how they are called), `verify` (which commands prove the work here), `guard` (what may never be touched, and why), `orders` per role (what everybody here must know, in few sentences), `off` (tools of the app nobody here needs), `index` (what is not worth reading), `settings` (anything else the app should have). Then `h repair`.
4. **An adapter** when this project has names that plain code reading misses (data files, generated code, a framework's own rules): `.harness/adapters/local-<name>.mjs`, exporting the same shape as the files in `.harness/know/extract/`. `h index --full` afterwards, and check with names you know.
5. **Decide every value** with a reason from this project: `h values`, then `h values set`. The human's own figures are orders.
6. **Prove it works here:** find a name, open a wrong path, start one worker with a tiny task, read its report. Fix what is not right.
7. `h now` with what comes next, so that the next conversation starts from there.
