# DSH context checkpoint pilot — measured 2026-12-26

This is an adjacent-window measurement from one real DeepSeek Harness session, not a controlled quality experiment or an invoice. It records tokens actually reported by DSH for the model and checkpoint calls. Price equivalents use the published DeepSeek direct-API off-peak table from `notes/efficiency-research-2026-12-26.md`; the `deepseek-account` bill in USD is unknown.

## What was changed, reversibly

- Running DSH: 0.3.0-rc.5, route `deepseek-account/deepseek-flash`. Installed `dsh-compaction-basic` rc5 defaults: `thresholdRatio: 0.8`, `headroomTokens: 65536`, `retainRatio: 0.16`, `maxTokens` following headroom (65536). The installed source is authoritative here; the newer upstream checkout differs.
- A machine-local row `compaction-basic` was added to the DSH desktop profile's `cordis.patch.yml`, scoped to that exact model route. Original profile backed up to `C:\Games\harness-backups\dsh-desktop-profile-before-compaction-20261226.yml`.
- Initial policy: `thresholdRatio: 0.25`, `headroomTokens: 65536`, `retainTokens: 32768`, `maxTokens: 8192`. DSH's shipped `compaction-basic` and `tool-result-pruner` were already active; this only changed the route policy and reloaded it through the plugin manager. Loader/plugin-manager application reported `application: "applied"`.
- Human policy for this pilot: intermediate representation may be lossy if verification/recovery preserves the final accepted result and the **complete cascade** costs less. This pilot measured cost only; it does not claim proof of final-quality preservation.

## What actually ran

Profile patch written at local 2026-12-26 09:52:07.460 (MST). Compaction started 0.318 seconds later, at 09:52:07.778, immediately after the preceding model response. Summary completed at 09:52:40.126, about 32.35 seconds later. The durable session log contains a `compaction/summary` event with real usage, `maxTokens: 8192`, `shadowedTokenCount: 324500`, and a 26,816-character summary. No `compaction/prune` event occurred in this transaction: the model-written checkpoint was the entire reduction.

### One call immediately before and the checkpoint

| Request | Uncached input | Cache-read input | Cache-write | Output | Reported total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Last ordinary call before checkpoint | 176 | 392,704 | 0 | 99 | 392,979 |
| Checkpoint request itself | 358,546 | 896 | 0 | 7,488 | 366,930 |
| First ordinary call after checkpoint | 49,775 | 16,256 | 0 | 605 | 66,636 |

The next ordinary call's prompt fell from 392,880 to 66,031 input tokens, **83.2% fewer**, but that call paid for rebuilding a changed prefix. Using published list rates, its equivalent was **¥0.05252 off-peak versus ¥0.00843 for the preceding call, about 6.2× more**, even though it was much shorter. Input-token reduction is not immediate bill reduction.

The checkpoint request itself reported only 896 cache-read tokens out of 359,442 prompt tokens. This does not match an effective warm-prefix reuse in the observed usage. Installed rc5 documentation describes replaying the provider's warm prefix for summarization; why this request did not realize it is an open DSH question, not yet diagnosed. Treat the measured counters as authoritative for this run.

### Checkpoint list-price equivalent — not an invoice

`358,546×¥1/M + 896×¥0.02/M + 7,488×¥4/M = ¥0.38851592` off-peak. Published peak rates double this to ¥0.77703184. The checkpoint call alone therefore cost about **46×** the preceding ordinary call at off-peak list rates. Its 32-second wall time and rebuilding the next call's prefix are additional costs.

### Equal adjacent windows of 10 ordinary calls

These are the last 10 ordinary calls before the checkpoint and the first 10 after it. They include tool-heavy work with varying output lengths, so this is an observed before/after run, not a matched task eval.

| Window | Uncached input | Cache-read input | Output | Reported total | Off-peak list equivalent |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before, last 10 calls | 30,668 | 3,798,528 | 7,073 | 3,836,269 | ¥0.13493056 |
| After, first 10 calls | 71,758 | 706,560 | 5,624 | 783,942 | ¥0.10838520 |
| Difference | | | | **−79.6% total tokens** | **−¥0.02654536 / −19.7%** |

Those 10 calls recovered only ¥0.02655 of the checkpoint's ¥0.38852 off-peak equivalent, or **6.8%**. At that observed average saving, simple extrapolation puts payback after roughly 146 post-checkpoint calls; future output lengths and cache behavior will move that number. Break-even has not been demonstrated. Early checkpointing at this trigger was therefore a poor immediate money trade, even though resident context and raw token count dropped sharply. Output quality was not compared against a frozen suite.

### Follow-up: after 47 post-checkpoint calls

A later read-only snapshot of the same log, before this note was finalized, contained 47 ordinary post-checkpoint calls to compare with the preceding 47 ordinary calls. No second checkpoint had started.

| Window | Total tokens | Off-peak list equivalent |
| --- | ---: | ---: |
| Before, last 47 calls | 14,038,278 | ¥0.59579468 |
| After, first 47 calls | 5,913,945 | ¥0.43184180 |
| Difference | **−57.9% tokens** | **−¥0.16395288 / −27.5%** |

Those 47 calls had recovered **42.2%** of the checkpoint's own ¥0.38852 off-peak equivalent. After charging the checkpoint request, the post period was still about **¥0.22456 more expensive** than the matched pre period at list rates. The latest call in that snapshot used 176,160 total tokens: the post-checkpoint context had grown from its initial 66,636, so the percentage saving narrowed over time. The pilot has still not reached break-even; the earlier simple 146-call extrapolation is not a promise and the 47-call result came in slower. This remains a cost-only run without final-quality comparison.

## Policy retained after measurement

### Long-horizon follow-up: the checkpoint did pay back

By the next read-only snapshot, after the original turn-5 checkpoint, the session had **266 ordinary calls after** the checkpoint and 266 matching ordinary calls before it. No second checkpoint had started. Using the same published off-peak list-price equivalent (not an invoice):

| Matched ordinary-call window | Reported total tokens | Off-peak list equivalent |
| --- | ---: | ---: |
| Preceding 266 calls before checkpoint | 139,967,178 | ¥6.63965024 |
| First 266 calls after checkpoint | 81,852,518 | ¥2.75129064 |
| Difference | **−41.5% tokens** | **−¥3.88835960 / −58.6%** |

The checkpoint itself cost ¥0.38851592 at the same proxy. The post-window saving was about **10.01× the checkpoint's own cost**, leaving roughly **¥3.49984 net lower** over the compared windows. At an earlier 60-call slice the saving had been only ¥0.18008, still under half of the checkpoint cost: payback was slow, then large over a longer-running session. The context had regrown to 489,433 tokens by this snapshot.

This is stronger local evidence that proactive checkpoints can pay for themselves on very long work, but it is **not a randomized controlled saving estimate**: earlier and later calls performed different work with different output lengths and cache patterns. One 60-call later block was even more expensive than its matched earlier block. It says nothing about final output quality. The policy remains at the raised 0.6 trigger: no second checkpoint fired at the 489k snapshot, and the next checkpoint still requires a deliberate payback decision rather than frequent rewriting.

Immediately after reading these numbers, the live route policy was raised to `thresholdRatio: 0.6`, retaining `headroomTokens: 65536`, `retainTokens: 32768`, `maxTokens: 8192`, and reloaded with `application: "applied"`. This prevents another earlier checkpoint from arriving at the former 0.25 trigger while the last one is unrecovered. Raising the trigger keeps the smaller resident tail/output cap for a later checkpoint but gives more ordinary calls between checkpoints. It has not yet been proven to save total cost over the installed defaults either.

## What this means for the next efficiency work

1. **Count the checkpoint request and the cache rebuild as first-class costs.** Context-token savings alone are not savings. The economics plane must count all calls in a workflow, including compression and failed drafts.
2. **Do not put a frequent context-rewrite loop into a long session.** Each boundary can destroy cheap cached input and incur a large auxiliary inference. This is a concrete local confirmation of the prefix-stability risk in the research brief.
3. **Prefer avoiding resident bloat before it forms:** fresh task-scoped conversations with compact durable handoff, bounded tool returns and artifacts as references. That was E1 and remains the highest-value next experiment.
4. **Test cheap imperfect execution only with recovery accounting.** A cheap draft may fail final acceptance and still save money if a calibrated verifier rejects it and the repair cascade is cheaper per finally accepted task without lowering final quality. `h economy workflows` now measures exactly that. No real workflow outcomes or score gains have been invented from this pilot.
5. **Pruning and summary are separate experiments.** This transaction pruned nothing; its evidence cannot credit model-free masking. A cheaper mask-only policy needs its own controlled trial and original-result recovery check.

Raw numeric evidence for the session is in the DSH session log for `session-3672e403-b2f5-4ae0-9583-98aeb4e25c96` under `C:\Users\Administrator\.dsh\sessions\--C-Games-RimWorld--`; only numbers and timestamps are reproduced here, not prompt or summary content. The logs are machine-local, not deliverables.
