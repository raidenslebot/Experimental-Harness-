# Tier economy ledger

`h economy` is the first measured link between the Harness's quality standard and its token cost. It does not infer success from a finished turn; a verdict must be recorded explicitly by a reviewer or the human.

## Record an attempt

```text
h economy record "<task-id>" --tier <1|2|3> --model "<seat>" --result accepted|rejected
    [--attempt <captured-id> | --session <dsh-session-id> | --tokens <n>]
    [--provider "<name>"] [--score <0-100>] [--usd <amount>]
    [--by "<who>"] [--note "<why>"]
```

- `task-id` joins attempts on the same piece of work. Use a new ID for each task so retries and escalation are visible.
- `tier` is the role of the attempt: 1 for the quality standard/judgment, 2 for a manager's work, 3 for delegated hands-on work. An attempt is classified by what it did, not by who paid for it.
- With `--attempt`, usage comes from one record in `.harness/state/economy/attempts.jsonl`, appended automatically by the bridge at an attached DSH turn boundary. It carries the session, turn, observed call count, token buckets, duration and errors. Choose this over `--session` when a session contains multiple tasks or verdicts, because it does not mix turns. Mixed seats/providers are refused rather than guessed. `h economy attempts [--session <id>] [--limit <n>]` lists captured turns as `awaiting verdict` or with their recorded outcome. Attempts are evidence, never acceptance.
- With `--session`, usage is read from `.harness/state/dsh-bridge/usage.jsonl` for all calls observed in that DSH session. The bridge must already have observed the calls. Mixed seats/providers in one session are refused rather than guessed. One session should therefore stand for one seat's attempt; prefer captured `--attempt` IDs when one session holds several turns.
- With `--attempt` or `--session` and no `--usd`, every recorded call or seat is priced from the shared `.harness/prices.jsonl` table (the same table as `h price`). The verdict gets a money cost only when **every** call or seat has a recorded price; otherwise money stays unknown. `--usd` explicitly overrides the table.
- Without a DSH session, `--tokens` records only a total supplied by the caller. Nothing is estimated. `--usd` is optional; when absent, cost is unknown.
- `--score 0..100` is an optional reviewer quality score. It is included only for accepted attempts; accepted count and score count are shown separately.
- `--by` and `--note` say who decided and why. `--result rejected` is a real, useful outcome—not a failed tool call. A record is never overwritten. Corrections are another decided attempt on the same task.

## Report

`h economy` (or `h economy report`) shows:

- **Tasks / accepted tasks / decided attempts / accepted attempts**: a rejected first attempt followed by an accepted second attempt is 1 accepted task from 2 attempts.
- **First-pass accepted tasks**: accepted with only one decided attempt.
- **Multi-attempt tasks**: more than one decided attempt, whether eventual outcome was acceptance or only rejection so far.
- **Token cost**: uncached input + cache read + cache write + output, as supplied per attempt. Totals are reported only with a `known for x/y attempts` qualifier. Tokens per accepted task is shown only when every relevant attempt has usage.
- **Money**: only from recorded `--usd`. Unknown never displays as zero. Cost per accepted task is known only when every relevant attempt has money.
- **Accepted quality**: mean reviewer score and the number of scored accepted attempts. An unscored acceptance is still counted as accepted but never as a score.
- Breakdown by tier, provider and seat with attempts, acceptance rate, tokens, money and per-accepted cost where complete.

`h economy list [--task <id>]` lists the append-only decisions. `h economy --days <n>` filters reports to recent records; `--task` filters before summarizing.

Decisions are stored in `.harness/state/economy/outcomes.jsonl`; captured automatic attempts live beside them in `attempts.jsonl`. Both are local to the project and outside git. They are not protected against forgery; treat them with the same trust boundary as the other local Harness records.

## What this enables next

Routing still has to be earned from these records: collect enough real accepted tasks per task class, include effort and elapsed time, then let Tier 2 choose from measured quality-versus-cost evidence. Cheap seats should receive more attempts where their expected verified success per dollar is higher; escalation should happen when independent review rejects the cheaper result. The ledger makes that measurable; it does not make routing decisions by itself.
