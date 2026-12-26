# Agnostic Harness — current state and work queue

Updated 2026-12-26 after taking over from Claude's branch. Read this before `HANDOFF.md`; the older files preserve history and parts are stale.

## What the Harness is

One shared, provider-agnostic kernel for a tiered agent economy:

- **Tier 1** sets the quality standard: direction, judgment, critique and final acceptance.
- **Tier 2** turns that judgment into complete briefs, picks the cheapest capable route for each kind of work, and reviews its workers.
- **Tier 3** does the hands-on work with only the context it needs. It escalates when checks or reviewers show that a stronger mind is required.

The objective is measured end to end: final accepted quality must equal or exceed what the strongest Tier-1 model delivers directly, at materially lower total token cost. The kernel owns context selection, model routing, verification and learning. Project instances carry their own adapters, rules, goals and evidence; general improvements are promoted here and then carried into maintained instances. Instances are independent, not subordinate copies.

No private project record, person, key or project-specific rule belongs in this repository. Runtime state stays under `.harness/state`, `.harness/ledger` and `.harness/lessons`, which are not committed.

## State taken over

- Checkout: `claude/one`, HEAD `28b03e5` (2026-12-25 13:23 MST). `main` is older at `d05a93c`. Nothing new was pushed by this takeover.
- Claude left uncommitted panel work: two modified tracked files in `panel/space/` and untracked `panel/hooks`, `panel/live`, `panel/space` modules, `panel/tests`, `panel/proof.mjs`. Treat it as unfinished user work: never discard or overwrite it. A local snapshot was taken outside the repository before any new work.
- Many handover worktrees exist under `C:/Games/handover`; they are historical work areas, not places for new edits unless a specific task names one.
- Existing `notes/open-faults.md` remains the correctness backlog for the Claude Code kernel. Its status must be re-measured, not assumed from the old handoff prose.

## Proven on Windows this round

- `node --test .harness/tests/core.test.mjs .harness/tests/serve.test.mjs .harness/tests/windows.test.mjs`: **19/19 passed** on Windows with Node 24.19.
- New DeepSeek Harness bridge: **9/9 passed** both directly and through `.harness/tests/dsh-bridge.test.mjs`. Turn-boundary attempt capture is covered by the bridge's accounting test.
- Tier-economy ledger and route evidence: **16/16 passed** in `.harness/tests/economy.test.mjs`; the existing orders suite passes alongside bridge and economy tests (**30/30** together), and the native Windows core/serve/windows baseline remains **19/19**. Workflow evidence was dogfooded through `HARNESS_LIVE=work node .harness/h.mjs economy workflows` (read-only; no real outcomes invented; the new gates are exercised on synthetic fixtures only).
- The bridge was installed into the local DSH `desktop` profile and reached `fiberPhase: active`.
- The live Client slot `conversation.composer.dock` contains `agnostic-harness` (order 20, active) beside DSH's own `activity` and `usage` pills.
- Real end-to-end run inside this DSH session: the attached Agent received the bridge guidance and native `harness_query` tool; `harness_query now` executed the project's real `.harness/h.mjs`; 12 model calls were observed with no prompt/response text stored. Raw DSH counters showed cache reads exceeding uncached input; the first accounting draft wrongly clamped them. The mapping was corrected to DSH's disjoint buckets and tests now cover it.
- Live turn-boundary capture, round 4: the installed bridge appended attempt `A-my4nh7k5-wx0pk3` for this session, turn 5 — one observed call, 673 uncached input, 195,712 cache reads, 869 output, 197,254 total tokens, 4,870 ms, zero errors, one seat `deepseek-account/deepseek-flash`. It contains no prompt/response fields and no verdict. Evidence archived locally outside the repo, then probation config restored and these bridge/accounting test files removed from the RimWorld child. The real ledger has zero reviewed outcomes; route evidence honestly returns none.
- Lookup context telemetry, round 5: bridge now records each `harness_query` call's action, ok/failure, duration and returned characters only, in `.harness/state/dsh-bridge/tools.jsonl`; payload content is absent by test. The snapshot exposes cumulative counts, the dock displays them, and each captured turn/outcome carries that turn's lookup delta. This is exact character telemetry, not a token estimate or a claim of savings.
- End-to-end workflow ledger, round 7: `h economy record --workflow <id>` tags every stage of a delivery policy; `h economy workflows` counts all rejected drafts, checks, repairs and accepted finals in total cost while comparing final-delivery quality against the labelled baseline. Final acceptance, mean final score, worst final score, complete cascade money and strict savings are separate gates; intermediate acceptance and draft scores are diagnostics. Implemented and tested with synthetic fixtures only, never live route control or automatic verdicts.
- Live early-checkpoint pilot, round 7: the installed DSH compaction transaction was measured from real usage; it reduced the following prompt 83.2% but cost 358,546 uncached input + 7,488 output tokens and had recovered only 6.8% of its own off-peak list-price equivalent after 10 ordinary calls and 42.2% after 47; it remained net more expensive than the matched pre window. The trigger was raised again and no second checkpoint had started. Full numeric evidence and limits are in `notes/dsh-compaction-pilot-2026-12-26.md`; no final-quality equivalence claim and no invoice claim.
- After that test, the installed row was returned to probation: existing Agents detached, test-only state in the project was removed, and installation permits only `C:/Games/Experimental Harness` for now.
- Not visually verified: desktop screenshots were unavailable (Computer Use consent timed out). Registration and end-to-end Host behavior are proved; actual rendered pixels and click interactions in the DSH window still need a fresh check with access.

## Active work — efficiency and quality first

### Cost and quality correction from the human — 2026-12-26, late evening

DeepSeek's total USD cost is too high for the output. Treat actual billed cost per finally accepted task as a primary constraint, not a secondary dashboard number. The human clarified: **an intermediate step need not be lossless; the end result must be.** Cheap drafts, compression and routing may each lose intermediate quality if they synergize with verification, repair, retries and escalation so that the delivered result meets or exceeds the direct baseline and the complete cascade costs less. The `2000×` cheaper example is an ambition, not a measured claim. Read `notes/efficiency-research-2026-12-26.md` for the corrected policy, sources and experiment order; read `notes/dsh-compaction-pilot-2026-12-26.md` for the live measurement.

The captured DSH turn reread 195,712 cached + 673 uncached input tokens to produce 869 output tokens; cache continuity was already 99.66%, so the next target is reducing resident context and unnecessary inference passes—not merely improving hit rate. Do not switch seats mid-hot-session or rewrite hot prefixes casually. The live early-checkpoint pilot cut the next prompt 83.2%, but the checkpoint itself used 358,546 uncached input and 7,488 output under an 8,192 cap; the first 10 post calls recovered only 6.8% of that list-price cost, and after 47 calls only 42.2% (about ¥0.22456 still unrecovered against the preceding matched window at list rates). Its earlier trigger was raised again so it cannot repeat before paying back. Every efficiency change needs a frozen final-quality comparison and real total cascade cost per accepted outcome. The human-verdict UI work is secondary to lean task-scoped sessions, ceremony removal, and tested cheap-draft-plus-repair workflows; no UI feature was added.

### P0. Make the tiered agent economy measurable and cheaper
1. **End-to-end workflow ledger shipped; automatic verdicts/routing next.** `.harness/lead/economy.mjs` and `h economy` join explicit accepted/rejected verdicts to real token/cost evidence. The bridge appends one `attempts.jsonl` record per attached DSH turn that observed calls; `h economy attempts` lists those awaiting a verdict, and `h economy record --attempt <id>` binds a reviewer decision to that exact turn. Outcomes record task `--class`, `--effort` and now `--workflow`. `h economy workflows [--class ...] [--baseline tier1-direct] [--min-tasks n]` compares complete pipelines: every decided attempt's money counts, including rejected drafts and repairs; only finally accepted results supply quality. Eligibility requires final acceptance, mean final score and worst final score at least the baseline's, complete cascade money, and strictly lower cost per finally accepted task. Intermediate pass rate and draft score are diagnostic. `h economy routes` remains the narrower single-route comparison (used alone). Neither command changes a live route or claims proof beyond the sample. Next: capture reviewer/human verdicts at the natural review boundary and populate real workflow evidence. Local records are not protected against forgery; zero real decided outcome rows exist so far.
2. **Run final-quality-preserving cascades.** Build a frozen exam of real repository tasks with executable checks and reviewer scores. Let cheap models rerun imperfect drafts; calibrate verifiers on known bad outputs; escalate rejected work to a stronger repair; record every stage under one workflow label per task and compare delivered quality plus total cascade cost with direct Tier 1. Never let a lower draft score or rejected draft cost be hidden. Do not assume another project's router or compression ratios transfer.
3. **Context governor.** The DSH bridge adds a short stable section once, offers a capped lookup tool, and records exact lookup counts/failures/returned characters per session and turn without storing their content. Live DSH pilot: an aggressive native checkpoint reduced context but its own uncached summarization call had not paid back after 10 calls; trigger raised and full numbers recorded. Next: run a controlled no-lookup vs lookup comparison on real tasks, prefer fresh task-scoped sessions with compact handoff over rewriting a growing hot prefix, test model-free recovery pruning separately, and measure output quality, tool calls, returned characters and total billed input including cache rebuilds. Never present character or total-token reductions as money savings.
4. **Handoff economy.** Measure what each brief/handoff includes and what workers actually use. Trim duplicated context without losing decisions, constraints, file pointers and named next steps. Test on a worker with less context than its manager.
5. **Quality gate with shadow mode.** Run the Harness's own `check` on final drafts/outcomes, record false alarms first, calibrate, then enable an actual escalation/retry at turn close. Separate review from generation.
6. **Learn from outcomes.** When a review rejects work, capture the general cause as a candidate lesson, verify it improves the next measured attempt, then share only project-independent lessons with the core.

### P1. DeepSeek Harness integration
- v0.1 transport is in `integrations/deepseek-harness/` and documented there. It provides automatic project attachment, compact stable guidance, native bounded `harness_query`, full model-call accounting, localized composer-dock status with live tiers and session usage.
- Next after measurements: map DSH subagents/sessions to Tier-2/3 roles instead of treating every Agent identically; policy-driven model/effort selection via the Agent's model surface; enforce budgets; pre-final verification/escalation; richer panel actions only where the Harness already supports them safely.
- Respect DSH extension contracts: no arbitrary DOM, use host theme tokens and locale; all registered resources must dispose on unload/HMR. Verify model-call passthrough on failures and aborts.
- Rollout: leave `attachExisting: false` and the single-project allowlist until the bridge passes a fresh session and interaction check; then enable auto-attachment for all projects.

### P2. Kernel and maintained instances
1. Re-run the complete native Windows suite; fix failures rather than assuming the Linux history carries over. Do not interfere with active worktrees.
2. Build the missing **conformance/drift check** between the general kernel and maintained instances: shared files equal outside an instance's declared adapter/private surface; general and project-specific changes are classified, promoted or propagated explicitly. Keep older maintained instances updated.
3. Review the unfinished Claude Desktop panel as a separate visual surface; it is not required for DSH. No UI result is accepted without real-app verification.
4. Work through `notes/open-faults.md`: power-cut message loss, forked-chat duplication, clock/reset parsing, simultaneous-leader race, large-log latency, cleanup of dead locks.
5. Re-audit provider abstraction: Claude Desktop/Code CLI, DeepSeek Harness and API are entry points into one tier/capability model, not parallel forks with different rules.

## Commands

```powershell
# Windows kernel subset
node --test ".harness/tests/core.test.mjs" ".harness/tests/serve.test.mjs" ".harness/tests/windows.test.mjs"
# DSH bridge
node --test integrations/deepseek-harness/tests/bridge.test.mjs
# A single harness root command
node .harness/h.mjs help
```

The bridge package is installed by DSH's plugin manager from `integrations/deepseek-harness`; do not hand-edit the profile manifest for normal installation. Its installed config is the package's `cordis.patch.yml`, currently on probation as described above.
