# New tier 2 and tier 3 minds on DeepSeek while the plan runs low

For somebody who knows nothing of this work. Everything is meant for the Agnostic Harness (folder `.harness`), on top of
`claude/stage1` at `bdc9625` plus the 23 patches of the merge page (`0001` to `0023`, the last one is the full pause).

## State

Read the line "State now" at the end of this file first. The patches in this folder are whole: they apply in order with
`git am -3`, and what is listed under "What is open" is not hidden in them.

## What it does

- New managers (tier 2), workers, artists and dreamers (tier 3) start on DeepSeek as soon as the 5-hour limit or the weekly
  limit of the plan counts as low. After the reset of that limit new ones start on the plan again. Nobody has to do anything.
- Only a start chooses. Whoever is at work, rests or lies in the bank stays with whoever answered them, with all they know.
- Low is a value that tier 1 decides: `deepseek.five` and `deepseek.week` (percent). Undecided both follow `usage.target`; 0
  means never by itself. Once low stays low until that reset, so readings that waver change nothing.
- The human switches it in the chat with one line of its own: `deepseek on`, `deepseek off`, `deepseek auto`. `deepseek` alone
  says who gets new minds, why, until when, who works there and what it cost. `deepseek stop` holds everybody who works there.
  In a terminal the same: `node .harness/h.mjs deepseek on`. Tier 1 and all others are refused that switch.
- A mind on DeepSeek has the same role text, tools, guards, values, places, budget, record, reports and bank as any other. Tier 1
  calls it by name or number with SendMessage, its report wakes tier 1, a human stop holds it, a message lets it go on.
- What it costs is counted apart from the plan, from DeepSeek's own numbers, with its dearer hours.
- Without a key, with a refused key, an empty balance or an overload that lasts: nobody starts on the plan instead. The brief or
  the work is kept, tier 1 is told why in one line, and a message goes on later.

## The key

One user variable for all harnesses on a computer: `DEEPSEEK_API_KEY`. In PowerShell, typed by the human, never in a chat:

    [Environment]::SetEnvironmentVariable('DEEPSEEK_API_KEY', (Read-Host 'New DeepSeek key').Trim(), 'User')

It is read at the moment of a start. On Windows the newest value is asked for in the registry, so the app needs no restart after
a change. The key stays in one process (the relay below). It is in no file, log, record, brief, command line or environment of a
mind, and commands that name it are refused by the guard. Honest limit: a mind with a shell runs as the human's own user, so a
determined one could still read the registry in a roundabout way.

## How it works

The app sends everything of a conversation to one address, and Claude Desktop allows no other for a local chat. A role or a mind
can't have an address of its own. So whoever DeepSeek answers gets a process of the app of their own:

1. Tier 1 starts somebody as always. The harness decides (`run/systems/minds.mjs`, `lead/deepseek.mjs`), writes them down
   (`lead/seats.mjs`, `core/seats.mjs`, `state/seats/<number>.json`) and ends the app's step with "This is no error: ... is at
   work on it now, on DeepSeek".
2. Beside that step the app runs a hook in the background, `h seat` (`run/seat.mjs`). It opens a small door on this computer only
   (`run/relay.mjs`) and starts the app a second time without a window: `claude -p --agent <role> --model deepseek-flash[1m]`,
   with the door as its address and a random word as its key. The relay puts the real key on, counts the use and passes the
   answer through as it comes. When the hook ends, for whatever reason, the door is gone and nobody can spend anything.
3. The events of that process arrive in the same harness with `HARNESS_SEAT=<number>` and are turned into the events of a mind of
   the leading conversation (`seated()` in `core/seats.mjs`). It can never pass for tier 1.
4. Reports and questions are letters (`state/letters.jsonl`). A second hook, `h letters`, runs while tier 1 rests; it ends with
   code 2 as soon as a letter is there, and that wakes tier 1. A manager on the plan gets the reports of its people on DeepSeek
   with `h wait`.
5. Whom a manager on DeepSeek starts lives in its process and is on DeepSeek too.

Prices, their date and their source: `lead/deepseek.json`. A price recorded with `h price` wins over it.

Values: `deepseek.five`, `deepseek.week`, `deepseek.manager`, `deepseek.worker` (which of DeepSeek's two answers), `deepseek.patience`
(minutes it goes on trying), `deepseek.dollars` (most per 24 hours, 0 is no limit).

What nobody can allow there: in the app's `auto` and `default` modes the app would ask the human or weigh a step. A process
without a window can't. Edits inside the project and the project's own checks (`verify`) go through in `auto`, rules in the app's
settings count everywhere, and everything else goes into the report for the lead to run.

## How it is tested

- `tests/deepseek.test.mjs`: when it changes and changes back, who may switch, the key, the cost, the panel.
- `tests/relay.test.mjs` and `tests/seats.test.mjs`: the door, and the whole life of a mind there with a stand-in for the app and
  one for DeepSeek (`tests/elsewhere.mjs`). No account, no key, no cost.
- `bench/deepseek.mjs`: the same in the real app (Claude Code 2.1.358, Linux) with two scripted servers. Half a minute:
  `node .harness/bench/deepseek.mjs`

All tests: `cd .harness/tests; node --test`.

## Installing it

After merging: `node .harness/h.mjs repair` (or the normal way through the gate) writes the two new hooks into
`.claude/settings.json`; a chat that is open has to be opened anew once. Versions made from the Agnostic Harness get it with their
next `h sync`, like every other part. Then the key, as above. Nothing else is installed.

## Never tried

- Windows. The parts that differ there: the registry, a path with spaces in a shell, ending a process with everything below it.
- Claude Desktop itself. The proof ran with the same program without a window.
- The real DeepSeek. No call was ever made to it, on purpose; its pages of 2026-12-24 are the source for names, prices and errors.
  First thing to look at with a real key: `deepseek on`, one small worker, then `deepseek`.
- Chinese holidays: DeepSeek charges no dearer hours then. The harness doesn't know them, so what it shows is never too low.

## State now

2026-12-25 04:48 UTC. Finished and saved: two patches, `0001` (everything with its tests) and `0002` (the proof in the real app).
They apply with `git am -3` on `bdc9625` plus the 23 patches of the merge page; checked on a fresh copy.

- All tests on Linux: 226 of 226 (189 from before, 37 new: 12 in `deepseek`, 8 in `relay`, 17 in `seats`).
- Real app 2.1.358 on Linux: `bench/deepseek.mjs` 21 of 21, `bench/app.mjs` 17 of 17.

Faults that the new tests found, all mended: a report that got lost when it was written just as the waiting hook looked for the
last time; a call with odd letters in place of the password that ended the relay; an answer that the app itself hung up on
counted as trouble; a mind on DeepSeek that called a resting one there and was told that no key is set.

## What is open, with the next step

1. Windows. Next step: run the whole suite there, above all `seats.test.mjs` (its first test uses a folder with spaces).
2. The real DeepSeek. Next step: the key as above, `deepseek on`, one small worker, then `deepseek`. Look at three things: whether
   the role's tools work, whether "known already" grows with each step (its cache), and whether the cost fits DeepSeek's own page.
3. Claude Desktop. Next step: the same worker, and look whether its report wakes the chat by itself.
4. Nobody but the one who wrote it has read the code. Next step: one independent review, first of `run/seat.mjs` and `run/relay.mjs`.
5. Pressing Stop while tier 1 only waits sends no event in the app. If it ended somebody on the plan, those on DeepSeek are held
   too. If only minds on DeepSeek were at work, nothing shows it: then the word is `deepseek stop`.
6. The live view and the panel get `seat: "deepseek"` for each mind and a block `deepseek` (on, why, until when, cost). Drawing it
   is the panel's part and is not done.
7. A mind on DeepSeek can write to others there only while they are at work. Resting ones are woken by tier 1 alone.
8. The guide in the repository's root doesn't mention DeepSeek yet; the skill `lead` and `h help` do.
