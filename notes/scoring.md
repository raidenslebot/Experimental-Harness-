# Honest scoring: three patches

Applies to `bdc9625` on `claude/stage1`: `git am harness-fixes/scoring/0*.patch`. The five patches in `harness-fixes/slots` go on top without a conflict (`git am -3`); scoring first, then slots.

They also go on top of the seven patches in `harness-fixes/merge-page` (0001 to 0007 first, then these) with a plain `git am`: 142 of 142 tests. The slots patches were not tried on top of all ten.

## What changes
1. **Reviews on the first try.** The sheet now says everything a review is checked for: the ordered share, how far this message may move the score, which statements need a second look. The form is read however it is set (bullets, bold, wrapped lines, a "|" inside a quote, a corrected apostrophe). Quotes still have to be their words and are stored as they wrote them.
2. **Complaints.** `human/against.mjs` points at statements that may hold something against the work and quotes why. Each one becomes a complaint or a repeat, or its number gets a reason in the new `neutral:` line. A review without complaint, repeat or praise always needs that line. It replaces `signal:`, which is still read.
3. **Slow drift.** A message without praise or complaint moves the score by at most `score.drift` points towards 500, from both sides, and only after something was delivered. Calm messages add up while they wait for the judge.
4. **Start score.** Already in the branch since fb05dc3: `"scoreStart": 500` in the project's `.harness/project.json`; without it 1. I only made it ignore values outside the scale.
5. **"Everybody is done."** Counts only where a whole statement plainly says so, or where they answer yes to being asked exactly that. Questions, conditions, exceptions and single finished parts don't count, and neither do old wrong entries. Every new message locks it until it is reviewed. New work starts the count again and wakes whoever rested because of "rest all"; before, they stayed blocked.
6. **SendMessage** waits for the review like every other way to start work. `h rest` does not, so an order to stop works at once.
7. Where the judge hears a complaint that the review does not have, tier 1 is told which message and which words.

## To decide at the install
`score.drift` has no preset, as with all values: until tier 1 decides it, calm messages earn nothing (`h values set`, line `score.drift = <points> | <why>`).

## Measured (Linux, Node 22, invented messages only)
| | before | after |
|---|---|---|
| Honest reviews recorded on the first try | 14 of 48 | 81 of 82 |
| of these, on messages nobody tuned for | | 39 of 40 (the one refusal is fixed) |
| Unseen complaints pointed out by a cue | 22 of 65 | 55 of 65 |
| Unseen calm messages pointed at as well | 17 of 45 | 28 of 45 |
| Dropped complaint, no reason given, still taken | 25 of 45 | 0 of 45 |
| 500 points for one neutral message still taken | 15 of 27 | 0 of 27 |
| Review with a skipped statement / a changed quote taken | 0 of 48 / 0 of 79 | 0 of 48 / 0 of 79 |

- The reviews were written by separate writers who saw only the sheet and had one try each. With the new sheet they named 45 of 46 complaints and invented none in 36 other messages; with the old one 23 of 23.
- Cues alone miss 10 of 65 unseen complaints, mostly dry remarks and irony. There the reason in the `neutral:` line is the net. The code checks that a reason is there, not that it is true; the judge is the second reader.
- "Everybody is done": 6 of 8 unseen real statements recognized, none of 112 others taken for one. The rest is caught by asking and getting a yes.
- Tests: 122 of 122 on `bdc9625` with these patches, 157 of 157 with the slots patches on top, 142 of 142 on top of the seven from the merge page. New: `tests/review.test.mjs`, `tests/listen.test.mjs`, `tests/said.jsonl` (433 invented, labelled messages).

## Not tested
Windows. The real app. The judge with a real reader. A lighter mind than the usual one as tier 1. Any language but English for the cues (a reason for neutral is asked in every language).

## Left open on purpose
- Nothing guards `project.json`, so tier 1 could raise `scoreStart` itself.
- One praise line has no upper limit of its own; only the judge's lower number holds it back.
