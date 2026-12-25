# Research for the harness: what held and what failed

Patches apply in order to `claude/stage1` at `bdc9625` with `git am`. Scripts are in `lab-1` and so on; their paths point to the test computer and need changing. Everything ran on Linux with Node 22, and inside the real app 2.1.358 with a scripted answerer. Nothing ran on Windows, and no live model was used unless a section says so.

## 1. Overlapping work, checked before it is given out

**Patch:** `0001-Work-is-cut-by-declarations...patch`. All tests pass (113), 7 of them new. The app proof holds (17 of 17).

**What it does.** A brief says in one line what it may change: `Changes: src/Turret.cs#TryFire, src/ui/**` (or `nothing`).
- Same declaration as somebody at work: the start goes back once and says who is there. Starting again goes through.
- Same file, other part: it goes through, and the new one hears whose part to leave alone.
- No such line while others are at work: asked once per conversation.
- Every real edit is noted by declaration, also in a separate copy of the project. When two copies change the same one, whoever made the change and tier 1 hear it at once. That stops nobody.
- `h ground` lists who holds what. `h ground <file#Name>` says whether it is free.

**How it was measured.** Eight public projects with real merges: sympy, osu, matplotlib, rails, symfony, roslyn, vscode, jellyfin. A pair is a branch that was open while another one landed. It collided when it merged cleanly just before the other landed and no longer just after. That gives 203,869 pairs: 8,022 share a file, 423 collided. Of about 3,200 sampled pairs without a shared file, none did.

| Rule | catches | of its alarms, really collided |
|---|---|---|
| shares a file | 100% | 5% |
| **shares a declaration or the gap after one (the patch)** | **361 of 370 in code** | **14%** |
| same file, other declaration (goes through) | | 9 of 2,976 collided, 0.3% |
| file without declarations, such as a change log or settings | | 2.1% |
| names in the text of the new work, against what the other changed | 17% (11% by declaration) | 6% (11%) |
| best guess of files from the text | 40 to 56% | 1 to 3% |

**Verdict.** Holds: cut by declaration, not by file. That lets most work in the same file run side by side at 0.3% risk.
Disproved: guessing the overlap from the task's text. It is wrong 97 times in 100, so the patch never guesses. It needs the line `Changes:`.

**Limits.**
- An alarm is right in one of seven cases, measured by collisions in the text. Whether two changes contradict each other without a collision isn't in these numbers. Such silent damage was mended by hand in the same step in 9 of 1,321 merges; later repairs aren't counted, so this is a lower bound.
- People who rebase remove the traces of their collisions, so the true number is higher. cargo was left out for that reason.
- These are works by people. Tasks one lead cuts out of a single goal lie closer together, so alarms will be more frequent there, and probably right more often. Not measured.
- Changes made through a shell command are not noted by declaration, only edits are.
- Whether leads write the line well has to show in real use. The harness records each case (`ground`, `ground-twice`, `ground-theirs`); `h stats` shows them from patch 2 on.

**Published, for comparison.** 2610.07261 writes scopes by hand and reports no false alarms. 2608.00947 (30 pairs, 3 seeds) fixed the scope beforehand: pairs that conflict passed in 60% instead of 7%, but 97% of all work ran one after the other. Blocking edits outside the scope failed there in 46 of 90 runs, which is why the patch doesn't block them. ConE (2101.06542) warns on two shared rarely edited files; 71% of its notices were marked resolved.

**By-product for `claude/file-search`.** Files that earlier commits *with similar words* changed are as good a hint as the index, and both together are much better. This is not the "often changed files" idea of file 24, which failed. Five projects not used for tuning, text = title and commit messages, index from before the change:

| | right file first | among 5 | share of all changed files in the first 10 |
|---|---|---|---|
| formula of `where.mjs` as of file 23 | 20% | 41% | 32% |
| similar earlier commits alone | 28% | 46% | 32% |
| both, plus names written out exactly | 43% | 71% | 54% |

The mix is in `lab-1/rank.mjs` and `mix.json`. It wasn't compared with the newer version that weighs the first line five times. The commit messages were written after the work, which helps every row.

## 2. Standing rules a program can check (measured; the patch isn't finished)

**Question.** Which of an owner's standing rules can a program check, and how often is such a check wrong?

**How many.** 4,524 rules from the instruction files of 28 public repositories; 196 drawn at random and read one by one. 41 are no orders at all. Of the 155 orders, 45 (29%) can be checked without judgement: new lines 18, commands 9, "if this changes, that has to change too" 8, places 4, "this has to run first" 3, wording of a report or commit 3. The other 110 stay text.

**How wrong.** 20 of them written as checks, the way a lead writes them from the text alone, then run over the newest 150 commits of the 14 repositories they come from (one had nothing to run on).

| | rules | commits it spoke on | clearly right | arguable | false |
|---|---|---|---|---|---|
| written from the text alone | 19 | 127 | 18 (14%) | 54 | 55 |
| after one look at what it says about older commits | 17, two withdrawn | 22 | 18 (82%) | 1 | 3 |

Arguable in the first row: 29 long lines in the body of a commit message, 24 uses of a call that is only wrong on some paths, 1 revert.

**What it means.** A check written from the rule's words is mostly wrong. The same check, shown what it would have said about past work before it holds, is mostly right. So the harness has to do that step by itself, every time, and withdraw what can't be narrowed.

**Limits.** I read the alarms myself, nobody checked my reading. Two of the narrower versions (workflow lock file, package lock file) were written after I had also seen alarms of the newest commits; the older ones show the same pattern. 10 of the 17 never spoke on the newest 150 commits, so for those only the absence of false alarms is measured. What a check misses isn't measured.
