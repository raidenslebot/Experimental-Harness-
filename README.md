# Agnostic Harness

A harness for Claude Code that can be put into any project. It keeps an index of the code so nobody guesses paths or names, checks reports against the files, remembers what was tried and learned, listens to every message, paces the usage limit, and accepts changes to itself only when they are measurably better.

Needs Node.js 22.13 or later and git.

    git clone https://github.com/raidenslebot/Experimental-Harness- "<folder>"
    cd "<folder>"
    node .claude/h.mjs repair                # writes the hooks into .claude/settings.json
    node .claude/h.mjs index                 # builds the code index
    node .claude/h.mjs doctor                # says what is missing
    node .claude/h.mjs install "<project>" --name "<Project> Harness"

Open the folder in Claude Code afterwards. The first session decides the values the harness works with: `node .claude/h.mjs values`.

What it learns about a person and a project stays in `.claude/harness/ledger` and `.claude/harness/state` on that computer. Neither is part of this repository.
