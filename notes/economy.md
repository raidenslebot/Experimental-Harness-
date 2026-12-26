# Tier economy ledger

`h economy` is the first measured link between the Harness's quality standard and its token cost. It does not infer success from a finished turn; a verdict must be recorded explicitly by a reviewer or the human.

## Record an attempt

```text
h economy record "<task-id>" --tier <1|2|3> --model "<seat>" --result accepted|rejected
    [--attempt <captured-id> | --session <dsh-session-id> |
     --input-tokens <n> --cache-read-tokens <n> --cache-write-tokens <n> --output-tokens <n> [--reasoning-tokens <n>] |
     --tokens <n>]
    [--provider "<name>"] [--class "<kind>"] [--workflow "<id>"]
    [--effort low|medium|high|xhigh|max]
    [--score <0-100>] [--usd <amount>]
    [--by "<who>"] [--note "<why>"]
```

- `task-id` joins attempts on the same piece of work. Use a new ID for each task so retries and escalation are visible.
- `tier` is the role of the attempt: 1 for the quality standard/judgment, 2 for a manager's work, 3 for delegated hands-on work. An attempt is classified by what it did, not by who paid for it.
- `--class` names the kind of work (for example `code-edit`, `code-review`, `test-writing`, `research-read`), normalized to lowercase. It is how routes are compared fairly: a cheap seat excellent at one kind is not assumed excellent at another. `--effort` records the requested thinking level (`low`, `medium`, `high`, `xhigh`, `max`). Reports split the same seat by effort; omitting these fields keeps older records valid but classifies them as effort-unspecified under `unclassified`.
- `--workflow` names the complete delivery policy being evaluated (for example `tier1-direct` or `cheap-draft-repair`), normalized to lowercase. All decided attempts for the same task in that workflow share the label: rejected cheap drafts, the verifier's accepted result, and any later repaired result. A draft's `rejected` verdict is final for that candidate; it does not lower the quality score of the pipeline's delivered result. Older rows have no workflow label and are grouped as `unlabelled` for workflow evidence only. Reports still break down individual seats; use `economy list` to see a row's workflow.
- With `--attempt`, usage comes from one record in `.harness/state/economy/attempts.jsonl`, appended automatically by the bridge at an attached DSH turn boundary. It carries the session, turn, observed call count, token buckets, duration and errors. Choose this over `--session` when a session contains multiple tasks or verdicts, because it does not mix turns. Mixed seats/providers are refused rather than guessed. `h economy attempts [--session <id>] [--limit <n>]` lists captured turns as `awaiting verdict` or with their recorded outcome. Attempts are evidence, never acceptance.
- A captured attempt also carries its **Harness lookup telemetry** for that turn: total calls, failures, returned characters, and counts by action. This is the exact text size returned by the bounded `harness_query` tool, not a token estimate and not proof that the lookup saved tokens. The linked outcome retains those counters. Reports total lookup calls, failures and returned characters when any decided attempt used them, and `h economy attempts` shows lookups per captured turn. Before/after context cost savings still require controlled measurement against a no-lookup baseline.
- With `--session`, usage is read from `.harness/state/dsh-bridge/usage.jsonl` for all calls observed in that DSH session. The bridge must already have observed the calls. Mixed seats/providers in one session are refused rather than guessed. One session should therefore stand for one seat's attempt; prefer captured `--attempt` IDs when one session holds several turns.
- With `--attempt` or `--session` and no `--usd`, every recorded call or seat is priced from the shared `.harness/prices.jsonl` table (the same table as `h price`). The verdict gets a money cost only when **every** call or seat has a recorded price; otherwise money stays unknown. `--usd` explicitly overrides the table.
- Without a DSH session, `--tokens` records only a total supplied by the caller. Nothing is estimated. `--usd` is optional; when absent, cost is unknown.
- A provider-native usage export can be recorded through the four disjoint buckets `--input-tokens` (uncached), `--cache-read-tokens`, `--cache-write-tokens`, `--output-tokens`; `--reasoning-tokens` is optional and already inside output. At least one bucket flag selects this source. Omitted buckets are zero, fractional/negative values reject. With buckets, `--tokens` is optional but must equal their sum. `source` is `caller-buckets`, and the ledger stores all supplied buckets. Without an explicit `--usd`, the shared price table prices these buckets only when the model has a complete entry; otherwise money stays unknown. This records caller-supplied evidence; it does not authenticate or extract the export itself.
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

`h economy export [--task <id>] [--class <kind>] [--days <n>]` returns a machine-readable JSON document `{version, generatedAt, filter, totals, groups, outcomes}` for bridge, panel or provider adapters. It uses the same append-only records and filters; unknown cost/tokens remain null, never zero. It has no side effects and performs no automatic routing.

Decisions are stored in `.harness/state/economy/outcomes.jsonl`; captured automatic attempts live beside them in `attempts.jsonl`. Both are local to the project and outside git. They are not protected against forgery; treat them with the same trust boundary as the other local Harness records.

## Route evidence

`h economy routes [--class <kind>] [--min-attempts <n>] [--days <n>]` compares observed cheaper-tier routes with the strongest observed Tier 1 route for each task class when that one route does the task alone. The default sample gate is 5 decided attempts per route. It is a conservative evidence report, **not** a statistical equivalence proof and never an automatic route change.

For a task class, the observed Tier 1 baseline is the route with at least the required attempts and an accepted score, highest mean accepted score first, then acceptance rate. A Tier 2/3 candidate is listed as the cheapest observed candidate only when it clears every independent gate:

1. **Enough decisions:** at least `--min-attempts` decided attempts on both baseline and candidate.
2. **Acceptance quality:** candidate accepted-attempt share at least the baseline's.
3. **Accepted quality:** both routes have accepted reviewer scores and candidate mean accepted score at least the baseline's. Unscored acceptances never satisfy this gate.
4. **Complete money:** every candidate and baseline attempt has a recorded or table-derived cost. Unpriced routes are not called cheap.
5. **Actual savings:** candidate cost per accepted task is strictly below the baseline's.

Eligible candidates are ordered by measured money per accepted task, the cheapest first. If none clear every gate, the report names the baseline and explains why each cheaper route is not yet eligible. A candidate is an observation worth trying under independent review, not a guarantee that future quality or cost will match the sample. Automatic policy may use this table only after enough real task-class records exist; no real outcomes have been invented to populate it.

These gates deliberately apply only to a **single route used alone**. A cheap draft with a low individual acceptance or quality score fails them; that does not disqualify it as one stage of a better pipeline. Evaluate pipelines with `economy workflows` below.

## End-to-end workflow evidence

`h economy workflows [--class <kind>] [--baseline <workflow-id>] [--min-tasks <n>] [--days <n>]` compares complete delivery pipelines on the outcome that matters: **quality of the final delivered result and total money spent reaching it**. The default baseline is the explicitly labelled `tier1-direct` workflow; `--baseline` names another. Default sample gate is 5 decided tasks per workflow. No real workflow outcomes are invented or inferred from a finished turn.

Task IDs identify cascades and must be distinct for each workflow trial. All decided stages of that trial share the task ID and workflow label, including cheap drafts, verification attempts, repairs and the final. The terminal row in append order decides final status: a task is finally accepted **only when its last decided row is accepted**. A later rejection revokes an earlier acceptance; a superseded acceptance is diagnostic only and never supplies final quality or counts as a restored task. `restoredTasks` counts terminal-accepted tasks that had at least one earlier rejected attempt.

The evaluator counts **every decided attempt's cost and tokens**, including rejected drafts, verification attempts and repairs. All stages of a task belong to its cascade cost even when a stage uses another `--class`; the terminal row assigns the delivered task's class. If a task ID carries different workflow labels, including missing `--workflow` (`unlabelled`), it is ambiguous: all its rows count in every workflow it touches, `identityComplete` is false, and it can be neither an eligible candidate nor a baseline. Mixing labels is never silently resolved into a cheaper pipeline. The reviewer score on the terminal accepted row is the delivered quality. The evaluator never averages in a draft's low score or excludes a rejected draft's cost.

`--days <n>` selects **whole cascades**: if any row of a task is recent, every row of that task is included in its cost and verdict history, even rows older than the window. `--class` filters classes only after whole-cascade evaluation, so changing a stage's class label cannot hide its cost. Missing cascade money or an ambiguous identity remains unknown, never zero or success.

An alternative workflow becomes an observed candidate only when all gates pass:

1. **Enough final outcomes:** at least `--min-tasks` distinct decided tasks, with at least one finally accepted task and a quality score on every accepted final result.
2. **Complete cascade money:** every decided attempt in the workflow is priced, including every rejected draft and repair. One unpriced stage makes total cost and cost per accepted task unknown, so it cannot be called cheaper.
3. **Final delivery reliability:** final acceptance rate at least the baseline's. Intermediate acceptance rate is shown for diagnosis only; a 20% first-pass rate is allowed if the other 80% are actually verified and recovered before delivery.
4. **Final quality, not just the average:** mean reviewer score of finally accepted results at least the baseline's **and** the worst final accepted score at least the baseline's. Draft scores are ignored. A high mean cannot excuse a worse delivered tail.
5. **Lower total cascade cost:** strictly lower recorded cost per finally accepted task, with rejected drafts and repairs included. Binary floating-point noise within `max(1e-12, |baseline| × 1e-12)` is treated as equal, so `$0.05 + $0.05` does not beat an equal `$0.10` baseline as a rounding artefact. Tokens per accepted task and attempts per accepted task are also reported when complete, but eligibility uses money because token buckets have different prices.

Example: direct Tier 1 delivers three tasks at $0.10 each with scores 90/92/94. A cheap draft is rejected on every task for $0.001, then a Tier 1 repair accepts each for $0.04 with delivered scores 91/93/95. The pipeline's stage acceptance is only 50%, but its final acceptance is 3/3, mean/worst final quality 93/91 exceeds 92/90, and total cost is $0.041 per finally accepted task across six decided attempts: 59% cheaper with no final quality regression in this sample. The report calls that a candidate, not a proof about future tasks. If only two drafts were recovered, or one accepted result lacked a score, or one draft's price was unknown, it would be ineligible and the reason would be shown.

## First real reviewed rows — 2026-12-26, round 14

The project ledger `.harness/state/economy/outcomes.jsonl` now contains four actual DSH worker outcomes. Token counts are the totals of each worker session's native `assistant/message` usage records; they include every recorded model call in that worker session. Verdicts and scores are Tier 1's own review, not blind independent scoring. Workflow `delegated-worker`, tier 3, provider `deepseek-account`, model `deepseek-flash`:

| Task | Class | Verdict | Score | Tokens |
| --- | --- | --- | ---: | ---: |
| `ah-r8-workflow-integrity` | code-edit | accepted | 94 | 4,433,193 |
| `ah-r8-bank-hardening` | code-edit | accepted | 93 | 1,680,990 |
| `ah-r8-durable-agent-research` | research-read | accepted | 90 | 5,643,782 |
| `ah-r8-agent-menu-slice` | ui-implementation | rejected | 55 | 5,124,778 |

The live `h economy` report: **4 tasks, 3 accepted; 16,882,743 recorded tokens, 5,627,581 tokens per accepted task** (all four costs count, including the rejected UI work); accepted score mean 92.3/100 from three accepted rows. Money is known for **0/4**, because the account balance's movement is not a verified per-task USD price and no reliable attribution was invented. `h economy workflows` returns no eligible candidate: there is no `tier1-direct` baseline and no complete money. This is evidence of worker spending and acceptance, not proof of savings or equivalence.

The accepted rows cover two focused code audits/fixes and one research synthesis; the rejected row is an important quality signal: a tested UI slice can still fail the user's final product standard. These are not a representative benchmark. No provider/model route, budget or policy changed automatically from them.

Round 15 added caller-supplied disjoint bucket recording for future exports; the four existing rows above were already written with totals only and are not rewritten. Append-only corrections with new verdicts would be separate attempts, not silent edits.

Round 16 dogfooded the JSON export against the real ledger: four outcomes, three accepted tasks, 16,882,743 tokens, zero priced rows. Tests cover class/task filters, a zero-day empty window, invalid negative window and preservation of an unknown versus explicitly recorded cost.

## What this enables next

The remaining loop is evidence → choice → result → review. Record every stage under its class, effort and workflow label; record reviewer verdicts against captured attempts; let only final accepted quality and complete cascade cost claim savings. The human's policy is that an intermediate stage need not be lossless: savings from cheap imperfect drafts, compression or routing may fund verification, retries and escalation, provided the delivered result meets the baseline. The gates measure whether that happened in the sample. Automatic verdict capture, verifier-calibrated routing, automatic seat/effort changes and live budget enforcement are still future work; current commands make those policies measurable and testable. Lookup counters are diagnostics, not by themselves evidence of token savings. DSH's live compaction pilot and its measured limits are in `notes/dsh-compaction-pilot-2026-12-26.md`.
