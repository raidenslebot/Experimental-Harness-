# Agnostic Harness

A harness for Claude Code that goes into any project and takes the lead there. One process per conversation answers in milliseconds: it knows the code, listens to every message of the human, remembers what was tried and learned, checks every claim against the files, leads named minds in slots with a bank behind them, paces the usage limit, and changes itself only when the change is measurably better.

This branch is being built. `main` holds the last version that passed its tests.

Needs Node.js 22.13 or later and git.

    git clone https://github.com/raidenslebot/Experimental-Harness- "<folder>"
    cd "<folder>"
    node .harness/h.mjs setup
    node .harness/h.mjs install "<project>" --name "<Project> Harness"

Then open the folder in Claude Code. What the harness learns about a person and a project stays in `.harness/state`, `.harness/ledger` and `.harness/lessons` on that computer; git leaves them out.
