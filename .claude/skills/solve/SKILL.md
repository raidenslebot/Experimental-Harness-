---
name: solve
description: How to get from "almost right" to right. Use it when something fails, is close but not perfect, keeps coming back, causes the next problem, or has never been done before.
---
Almost right is the expensive state. It looks finished, more gets built on it, and later everything is taken apart again. The way out is not to revert but to know exactly how close you are, and to come closer with every attempt. (`h` is `node .claude/h.mjs`.)

## Each attempt
1. **Say what perfect is** and how closeness to it is measured: `h try start "<problem>" --target "<perfect>" --measure "<command, count or comparison that anyone can repeat>"`.
2. **Do it, then measure**, before calling it anything. Take for granted that it isn't right yet, and look for the case that breaks it. `h try log <P-id> "<what changed>" --score <0-100> --by "<how measured>" --gaps "<what exactly is still wrong; next>"`.
3. **Keep what came closer.** Every attempt is stored as it was. If this one went backwards, take out only the part that did it.
4. **Compare with the attempt before.** Closer? Go on, and at the same time look for a different way that would beat this one; test whichever is cheaper to test. Not closer? Change the method, not the details.

## Stepping back
The log says when: after the number of attempts tier 1 set, or after two without a gain. Then, before anything else is tried:
- **Everyone's ideas.** An agent collects how this was solved elsewhere: documentation, source code, issues, papers, forums, other fields with the same shape of problem. Not the first answer, all of them. Then combine: what does each do better than the others, and what would have all of that?
- **Zoom out.** Is this the real problem, or the visible end of another? What does everyone here take for granted that nobody has checked? How would it look if it were built from nothing today, with no wish to defend what exists?
- **Down to the root.** Ask of every cause what causes it, each with proof: `h why <P-id> "<cause>" --of <C-id> --proof "<path:line or command>"`. Stop only at a cause with nothing behind it. Fix every one you pass on the way, deepest first, and look for the same cause in other places.

## At a wall
Leave what you don't know, and write down what you know for certain. Then invent on purpose: explanations and solutions, the more different the better, some of them absurd. Each is a guess with the cheapest check that would kill it: `h guess add "<guess>" --test "<check>" --for <P-id>`. Kill the cheapest first. Every dead guess leaves a fact behind: what must be true, given that this was false? Invent the next ones from those facts. Join halves of guesses that each explained a part.

Nothing is impossible until a proven cause says so. "Can't be done" is a guess like any other and needs its own proof.

## Fresh eyes
The next attempt goes to an agent that hasn't seen the earlier ones, with the measured state and no story: `h try brief <P-id>`.

## The end
The target is met, the check fails when the change is taken out, no cause is open, and somebody who didn't make it has tried to break it and couldn't: `h try done <P-id> "<what solved it>" --by "<check and result>"`. Then `h learn` what will matter again, and search for the same mistake elsewhere.
