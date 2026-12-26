# Agnostic Harness

A shared kernel for tiered agent collaboration that goes into any project. It knows the code, listens to the human, remembers what was tried and learned, checks claims against files, organizes managers and workers across providers, and changes itself only when the change is measurably better. The aim is final quality equal to or above the strongest Tier-1 model at materially lower total cost.

Claude Code uses its hooks and mods. DeepSeek Harness uses the native bridge in [`integrations/deepseek-harness/`](integrations/deepseek-harness/README.md). Current takeover state and measured work queue: [`NEXT.md`](NEXT.md).

This branch is being built. `main` holds the last version that passed its tests.

Needs Node.js 22.13 or later and git.

    git clone https://github.com/raidenslebot/Experimental-Harness- "<folder>"
    cd "<folder>"
    node .harness/h.mjs setup
    node .harness/h.mjs install "<project>" --name "<Project> Harness"

Then open the folder in Claude Code. What the harness learns about a person and a project stays in `.harness/state`, `.harness/ledger` and `.harness/lessons` on that computer; git leaves them out.
