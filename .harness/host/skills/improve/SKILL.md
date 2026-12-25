---
name: improve
description: Makes the harness itself better - from a complaint, a weakness the numbers show, or an idea. Use whenever the score, a complaint or the share of tokens asks for work on the harness.
---
# Making the harness better

The harness is improved with evidence, by its own means, and never at the cost of what already works.

1. **Where is it weak?** `h improve` lists what the record shows: complaints without an answer, reports sent back, wrong paths, cold starts, repeated errors, values nobody checked. `BACKLOG.md` in the root of the Agnostic Harness holds what is planned. One weakness at a time per change, several changes side by side with different minds.
2. **Why?** Follow it to the root (`h why`). `h gold <words>` says what usually lies behind such behaviour and what controls it.
3. **Show it first.** Write a test that fails today because of the weakness: `.harness/tests/<name>.test.mjs`. Then `h improve start "<weakness>" --case tests/<name>.test.mjs --expect "<what gets measurably better>"`, with `--for <M-id>` when a message of the human was the reason.
4. **Change it** at the right place: enforced where the step happens (`run/systems/`) beats a sentence in a role; a sentence beats nothing. Small modules, each with one job; look how the ones next to it do it. Sources of roles, skills, orders and mods are in `.harness/host/`; `h repair` writes them out.
5. **The gate decides:** `h improve check <H-id>`. The new test must fail on the accepted version and pass on yours, every older test must pass, nothing guarded may change, and what everybody carries at every step may only grow for a named gain. When it is accepted, the running process swaps to it by itself.
6. **Refused?** The numbers say why. Mend that, or `h improve drop <H-id> "<what was learned>"`.
7. **Two harnesses.** What holds in any project belongs into the Agnostic Harness; `h sync` carries it there and brings its news here. What is about this project stays here: `project.json`, adapters, orders, lessons.
8. **A complete rebuild** of a part is welcome when a better foundation is proven: keep the old version (it stays under its commit), build the new one beside it, run both on the same tasks, and adopt the winner everywhere.

Never touch the gate, the scale of the score or the record of the human's words to make something pass.
