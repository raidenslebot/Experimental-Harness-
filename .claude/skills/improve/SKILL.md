---
name: improve
description: How the harness makes itself better. Use it when the last review gives the harness a share of the tokens, when the harness itself got something wrong, or when a project taught something that holds in any project.
---
The harness decides how good every agent under it can be, so work on it pays more than work on anything else. It is only better when a measurement says so. An agent that judges its own change approves nearly every one, so the gate judges, not you. (`h` is `node .claude/h.mjs`.)

1. **Count it right:** `h focus harness "<what>"`.
2. **Find the weakness that costs most.** `h improve` lists what really happened: causes behind the user's complaints, open requests, errors, waste, what nobody uses, ideas that wait for their test. Take what the user felt first, then what every step of every agent pays for. When nothing hurts, look for what it can't do at all: break it on purpose, give it work of a kind it has never had, compare it with the newest published research and with what other harnesses do, and ask what would make a small model with it better than a big one without.
3. **Read the raw transcript** at the place where it went wrong, not a summary. Which rule, check, value, brief or tool was missing or misled the agent? Go to the cause behind it, as in the skill `solve`.
4. **Show it.** Write a small test in `.claude/harness/tests/` that fails today because of this weakness, or a measurement that anyone can repeat. `h improve start "<weakness>" --case tests/<name>.test.mjs --expect "<what gets measurably better>" --signal <event it will log>`.
5. **Change one thing.** Code that makes the mistake impossible beats a sentence that forbids it; a sentence in the right agent's file beats one that everybody carries. Taking something out is an improvement too. The shared design comes first and stays free of any project, name or person; what fits only this project goes into project.json, a local adapter, a project rule or a project skill.
6. **Let the gate decide:** `h improve check <H-id>`. Never touch a test, the gate or the scale of the score to get through. A refused change is an attempt like any other: how close was it, and what does the refusal say? Dropped ones keep their lesson: `h improve drop <H-id> "<lesson>"`.
7. **Bring it home:** `h sync` exchanges with the Agnostic Harness; then tailor it here as closely as this project allows, and use it on the next real task.
8. **Look again.** Did what was promised happen in real work (`h improve history`)? If not, take it out. Then the next weakness, until the share set in the last review is met; then `h focus work "<what>"`.

**Big steps.** After several small gains in the same place, stop polishing it: the next one is elsewhere. Keep a list of bold ideas as guesses (`h guess add "<idea>" --for harness --test "<cheapest disproof>"`), take from all sources instead of one, combine two that each solve half, and test the one that would change most if it were true. Text in the always-on files is the most expensive place for any idea.

**Leave a trail.** `h now` after every step: what is under way, what was measured, what comes next. The next session must be able to go on without asking.
