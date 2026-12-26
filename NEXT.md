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
- Tier-economy ledger and route evidence: **13/13 passed** in `.harness/tests/economy.test.mjs`; the existing orders suite passes alongside bridge and economy tests (**27/27** together). Dogfooded through `HARNESS_LIVE=work node .harness/h.mjs economy routes` (read-only; no real outcomes invented).
- The bridge was installed into the local DSH `desktop` profile and reached `fiberPhase: active`.
- The live Client slot `conversation.composer.dock` contains `agnostic-harness` (order 20, active) beside DSH's own `activity` and `usage` pills.
- Real end-to-end run inside this DSH session: the attached Agent received the bridge guidance and native `harness_query` tool; `harness_query now` executed the project's real `.harness/h.mjs`; 12 model calls were observed with no prompt/response text stored. Raw DSH counters showed cache reads exceeding uncached input; the first accounting draft wrongly clamped them. The mapping was corrected to DSH's disjoint buckets and tests now cover it.
- Live turn-boundary capture, round 4: the installed bridge appended attempt `A-my4nh7k5-wx0pk3` for this session, turn 5 — one observed call, 673 uncached input, 195,712 cache reads, 869 output, 197,254 total tokens, 4,870 ms, zero errors, one seat `deepseek-account/deepseek-flash`. It contains no prompt/response fields and no verdict. Evidence archived locally outside the repo, then probation config restored and these bridge/accounting test files removed from the RimWorld child. The real ledger has zero reviewed outcomes; route evidence honestly returns none.
- Lookup context telemetry, round 5: bridge now records each `harness_query` call's action, ok/failure, duration and returned characters only, in `.harness/state/dsh-bridge/tools.jsonl`; payload content is absent by test. The snapshot exposes cumulative counts, the dock displays them, and each captured turn/outcome carries that turn's lookup delta. This is exact character telemetry, not a token estimate or a claim of savings.
- After that test, the installed row was returned to probation: existing Agents detached, test-only state in the project was removed, and installation permits only `C:/Games/Experimental Harness` for now.
- Not visually verified: desktop screenshots were unavailable (Computer Use consent timed out). Registration and end-to-end Host behavior are proved; actual rendered pixels and click interactions in the DSH window still need a fresh check with access.

## Active work — efficiency and quality first

### Cost correction from the human — 2026-12-26, late evening

DeepSeek's total USD cost is too high for the output. Treat actual billed cost per accepted task as a primary constraint, not a secondary dashboard number. Read `notes/efficiency-research-2026-12-26.md` for the late-2026 evidence and experiment order. The captured DSH turn reread 195,712 cached + 673 uncached input tokens to produce 869 output tokens; cache continuity was already 99.66%, so the next target is reducing resident context and unnecessary inference passes—not merely improving hit rate. Do not switch seats mid-hot-session or rewrite hot prefixes casually. Do not adopt a cheaper variant that lowers accepted quality. Every efficiency change needs a frozen quality comparison and real cost per accepted outcome. The human-verdict UI work is secondary to E1/E2 (fresh task-scoped sessions and removing harness-added ceremony); no UI feature was added under this correction.

### P0. Make the tiered agent economy measurable and cheaper
1. **Outcome ledger and route evidence shipped; automatic verdicts/routing next.** `.harness/lead/economy.mjs` and `h economy` join explicit accepted/rejected verdicts to real token/cost evidence. The bridge appends one `attempts.jsonl` record per attached DSH turn that observed calls; `h economy attempts` lists those awaiting a verdict, and `h economy record --attempt <id>` binds a reviewer decision to that exact turn. Outcomes now record task `--class` and `--effort`; reports split seats by both. Captured attempts and priced sessions use the shared `prices.jsonl` table only when every call/seat is covered; otherwise money stays unknown. `h economy routes [--class ...] [--min-attempts n]` names the strongest observed Tier 1 route per class and a cheaper candidate only when it clears independent sample, acceptance, accepted-score, complete-money and actual-savings gates. It never changes a live route and makes no equivalence claim beyond the sample. Next: capture reviewer/human verdicts at the natural review boundary and use real measured rows to test routing policies. Local records are not protected against forgery; zero real outcome rows exist so far.
2. **Route by measured evidence.** Build an exam of real repository tasks with executable checks. Cheap models rerun tasks in several trials; only verified passes count. Keep a per-task-class table of quality against cost and let Tier 2 select from it. Do not assume a provider's marketing or another project's measurements.
3. **Context governor.** The DSH bridge adds a short stable section once, offers a capped lookup tool, and now records exact lookup counts/failures/returned characters per session and turn without storing their content. Next: run a controlled no-lookup vs lookup comparison on real tasks, then inject task-scoped packets only when predicted savings exceed their cost; measure output quality, tool calls, returned characters and total billed input including cache writes. Keep stable prefixes cacheable; never present character counts as measured token savings.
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
