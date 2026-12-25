---
name: tailor
description: How to fit this harness to a project. Use it right after the harness was put into a project, when the project changes its nature, or when agents keep missing something that is special here.
---
The shared harness knows nothing about this project. Everything special goes into places that updates leave alone: `.claude/harness/project.json`, `.claude/harness/adapters/local-*.mjs`, `CLAUDE.md`, `.claude/rules/` and `.claude/skills/`. (`h` is `node .claude/h.mjs`.)

1. **What is it for?** Read the readme, goals, notes, task lists, the last commits and whatever the user has said so far. Write the goal in their words into `project.json`: `name`, `harness`, `goals`. Earlier messages of theirs go in with `h user import <file>` and are reviewed like any other.
2. **See everything.** `h index`, then `h map`. Leave generated and foreign files out with `index.exclude`, bring outside folders in with `index.roots`. Can you find the ten most important things with `h find`? What the index doesn't understand (a file format of its own, data that changes other data when it is loaded, names built at run time) needs an adapter: a module in `adapters/` that says which lines declare something, and what it changes or uses. Ask how this project would hide a dependency from a reader, and make the index show it.
3. **What counts as checked?** `verify`: the commands that prove something here, as regular expressions. If nothing does, building that check is the first task.
4. **What must never happen?** `guard.commands` and `guard.paths` (deny, ask or note, each with the reason and the right way). What can't be undone, what is live, what belongs to somebody else.
5. **Orders per role** in `orders.manager`, `orders.worker`, `orders.artist`: one or two sentences each. Workers don't see `CLAUDE.md`.
6. **Knowledge** that applies to certain files goes into `.claude/rules/<name>.md` with `paths:` at the top; work that repeats becomes a skill or, better, a script. Search the library first: `h library <words>`.
7. **Every number**: `h values` shows what each one means and what the evidence says. Decide them all, with reasons, and decide again after the first days.
8. **Weight.** `h weight` shows what every step carries. Switch off, in `.claude/settings.json`, the connectors, plugins, skills and tools this project doesn't use.
9. **Private words** that must never reach the shared harness: `privateTerms`. The real time zone, if the computer's is wrong: `timeZone`.
10. **Prove it on a real, small task** through all tiers: manager, worker, report, check. Read the transcripts. Where did an agent guess, search in vain, read too much, or do something this project forbids? Fix that here, or in the shared design if any project would have it (skill `improve`).

`h doctor` finds what is still missing. Write into `h now` what was tailored and why.
