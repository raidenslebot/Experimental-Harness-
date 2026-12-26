# Efficiency at preserved final quality — research brief and live pilot, 2026-12-26

Cost feedback from the human: DeepSeek's total USD cost is high for the work being produced. This brief prioritizes late-2026 evidence, separates published measurements from what we measured ourselves, and does not call a cheaper-but-worse **final result** a saving.

## Human correction: lossless end result, not lossless intermediate stages

The human clarified on 2026-12-26: *"one thing you do does not have to be lossless. the goal is the end result is lossless. you can combine an endless amount of techniques and make them all synergize so cost is 2000x cheaper, but loss is only 1% in quality and that would be infinitely worth it."* They then asked to continue finding efficiency and quality improvements together, combining them, finding the right balance and synergy.

This supersedes the earlier framing in this file that treated every technique or step as needing standalone zero loss. The facts and source measurements below stand; their deployment classification changes. A cheap draft may be imperfect, a router may cover only most tasks, or a context transformation may lose some intermediate detail. What must not be lost is the **quality of the result finally delivered to the user**. Verification, retries, repair and escalation may recover intermediate loss; the expected value of the savings may fund that work. The complete cascade must still cost less per finally accepted outcome. `2000×` is the human's illustrative ambition, not a measured result; no quality loss is accepted at the final boundary. `notes/economy.md` now has `h economy workflows` to measure this end to end.

## The short answer

The main opportunity is not buying a cheaper model, and it is not merely shrinking token counts. It is reducing how much irrelevant material remains in the hot context, how many full inference passes we force, and how often harness rituals trigger unnecessary work — while keeping the exact facts and constraints recoverable.

The strongest current directions are:

1. **Make the working context shorter and cleaner, with lossless retrieval outside it.** Longer input measurably degrades quality as well as raising cost; focused context can be both better and cheaper. Keep raw records outside the prompt and retrieve on demand.
2. **Do not rewrite a hot cached prefix casually.** Late-2026 work finds agent prompt rewrites break prefix-cache reuse. Batch rewrites deliberately; route across models at fresh-task boundaries, not halfway through a warm session.
3. **Remove harness-added ceremony before optimizing the model.** Anthropic's recent internal experiments show verification rituals, reviewing every tool call, forced specialist delegation and urgency boosters adding cost without quality gains on their benchmark. Audit only with our own evals, because their toy support-desk results are illustrative, not universal proof.
4. **Use tool results as references or aggregates, not as resident essays.** Tool definitions and intermediate outputs can dominate the prompt. Progressive tool discovery and programmatic orchestration are proven patterns, though the vendor-specific features are not automatically available in DSH/DeepSeek.
5. **Use cheaper execution where recovery restores final quality for less total cost.** Route at task start; let cheap drafts be imperfect; verify with deterministic checks calibrated against real failures; repair or escalate what fails; account for every draft, checker, retry and cache rebuild. A 95%-of-frontier router is not lossless alone, but it can be a useful first stage if the other 5% are actually caught and recovered without final loss. The final reliability, tail quality and cascade cost decide.

## What our own captured turn says

The real DSH attempt `A-my4nh7k5-wx0pk3` (turn 5, 2026-12-26, `deepseek-account/deepseek-flash`) recorded:

| Bucket | Tokens | Share of reported total |
| --- | ---: | ---: |
| Uncached input | 673 | 0.34% |
| Cache-read input | 195,712 | 99.22% |
| Output | 869 | 0.44% |
| **Reported total** | **197,254** | **100%** |

One call, zero errors, 4,870 ms. Billed prompt input is 196,385 tokens; 99.66% of it was already cache-hit. So our cache continuity was already excellent on that turn. The problem was that **almost 200k tokens of standing context were reread to generate 869 output tokens**. Every extra tool round repeats that carry cost; every added instruction can trigger more rounds; and any rewrite that breaks the prefix turns cheap cache reads into expensive cache misses.

### Official list-price equivalent — not our invoice

DeepSeek's published direct-API table fetched on 2026-12-26 lists `deepseek-flash` as DeepSeek-V4.1-Flash-1214, 1M context, thinking supported and default, with these **CNY per million tokens**:

| | Off-peak | Peak |
| --- | ---: | ---: |
| Input, cache hit | ¥0.02 | ¥0.04 |
| Input, cache miss | ¥1 | ¥2 |
| Output | ¥4 | ¥8 |

The documented peak is Beijing time Mon–Fri 09:00–12:00 and 14:00–18:00 excluding statutory holidays; all other times are off-peak at these rates. The captured call's timestamp is Saturday/Sunday in Beijing, so applying the off-peak direct-API list price as a diagnostic:

`673×¥1/M + 195,712×¥0.02/M + 869×¥4/M = ¥0.00806324`

At peak list rates the same usage is `¥0.01612648`. If the same prompt had been a peak-time cache miss it would be `¥0.399722` before any extra tool round. This shows why prefix stability matters far more than the headline total-token count. It is **not** an assertion about the actual `deepseek-account` bill: the account plan, discounts, model alias and currency must come from the real invoice/usage source before we call anything an actual USD cost. Source: [DeepSeek model and price table](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) and [V4.1-Flash-1214 release, 2026-12-14](https://api-docs.deepseek.com/zh-cn/news/news261214).

DeepSeek's cache documentation states that only an exact prefix from token zero is reused, caching is automatic, and cache-hit tokens cost much less; their older announcement reported up to 90% savings with cache-aware work and first-token latency from 13 s to 500 ms on a repetitive 128K example. The mechanism is still described for the current model. Source: [DeepSeek context-cache announcement and rules](https://api-docs.deepseek.com/zh-cn/news/news0802).

### Second own measurement: a live DSH checkpoint, including its full cost

After scoping an earlier checkpoint policy to the observed account route, DSH 0.3.0-rc.5 actually ran a `compaction/summary` transaction in this session. The first ordinary call after it fell from **392,880 to 66,031 input tokens (−83.2%)**, and the adjacent 10-call window used **79.6% fewer total tokens**. But:

- The checkpoint request itself reported **358,546 uncached input + 896 cache-read + 7,488 output = 366,930 tokens**, about **¥0.38852 off-peak list equivalent**, or ~46× the preceding ordinary call. Published rates are not an invoice.
- That first shorter post-checkpoint call still cost ~6.2× the preceding call because rebuilding its changed prefix meant 49,775 uncached input tokens.
- The first 10 post-checkpoint calls saved ~¥0.02655 versus the prior 10 calls, recovering only **6.8% of the checkpoint request's list-price equivalent**. By 47 post-checkpoint calls the matched window had saved ~¥0.16395, or **42.2%** of the checkpoint cost; it was not yet repaid then. A later matched snapshot of **266 ordinary calls on each side** showed ¥6.63965 before vs ¥2.75129 after at the same off-peak proxy: **¥3.88836 saved, ~10.01× the checkpoint's own ¥0.38852 cost, about ¥3.49984 net lower**, with context regrown to 489,433 tokens and no second checkpoint. Those windows did different work, so the amount is descriptive rather than a controlled causal saving; it does demonstrate slow early payback followed by large long-horizon benefit. Summary-call cache-read was only 896 tokens; the installed documentation's warm-prefix design did not materialize as billed reuse there.
- The aggressive trigger was raised again immediately. No frozen-suite final-quality comparison was run, so this is cost telemetry, not evidence that summarization preserves final quality. The native pruner made no replacements in that transaction, so none of this measures mask-only savings.

Full numeric evidence, the exact policy, and next steps are in `notes/dsh-compaction-pilot-2026-12-26.md`. This local result reinforces the priority: avoid resident bloat with lean task-scoped sessions, and charge every compression or cache rebuild to the cascade before adopting it.

## What the late-2026 research says

### 1. Shorter, focused context can raise quality — so this is not automatically a trade

- **Chroma, Context Rot (2025-07-14), 18 models.** Holding task complexity fixed and varying only input length, performance degraded with longer context, with distractors compounding failure. On LongMemEval, focused prompts averaging ~300 tokens performed substantially better than full prompts averaging ~113k tokens across model families. This supports a "right-sized context" policy, not blind truncation. Source: [Context Rot](https://www.trychroma.com/research/context-rot).
- **Anthropic, The new rules of context engineering for Claude 5 generation models (2026-07-24).** They report removing **over 80%** of Claude Code's system prompt for newer models with **no measurable loss** on their coding evaluations. Recommendations: give judgment where appropriate, simpler tool descriptions, progressive disclosure, remove repeated instructions. Internal coding eval, not a guarantee for DeepSeek/DSH or every project. Source: [new rules of context engineering](https://claude.dev/blog/the-new-rules-of-context-engineering-for-claude-5-generation-models/).
- **Anthropic, Unhobbling agent harnesses (2026-12-08).** On their 44-ticket toy support-desk benchmark: a re-lookup verification ritual raised cost ~23% with no gain; reviewing **every** tool call raised cost ~89% with no accuracy gain; mandating a specialist subagent raised cost ~55%; "be extra careful" raised cost ~11%; an undersized visible token budget cut late-shift resolution from 100% to 41%. Prompt/harness audits over planted anti-patterns averaged cost per ticket down ~23% while accuracy rose ~0.8 points. They explicitly caution this is illustrative and must be measured on one's own harness. Source: [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/).
- **Anthropic, Rethinking Claude Code best practices (2026-12-16).** Keep only what the model cannot see in code; remove stale stack descriptions, generic "think hard", shouting boosters and step-by-step procedures; move enforceable checks into hooks/CI. Deterministic enforcement is stronger and doesn't rely on hoping the model remembers a rule after compaction. Source: [rethinking best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/).

**Harness implication.** Every Tier 2 manager or harness instruction that says "always double-check" or "review every step" can itself be a cost center. Keep hard, non-negotiable boundaries deterministic. Put verification at completion against explicit acceptance criteria. Offer narrow helpers but don't force delegation. Our bridge repeats the same usage advice in both its system section and `harness_query` description; this is small (~75 tokens once) but is a clean deduplication candidate for a controlled trial.

### 2. Prefix-cache continuity is now a first-class harness design constraint

- **Residency Is Not Enough (2026-12-07/08).** Across production Claude Code traces and 19 harnesses, two losses: the agent rewrites earlier text (breaks reuse even with unlimited server cache), and cache eviction under memory pressure. A serving-layer **history stabilizer batches history rewrites**; alone it cut prefill compute per call **40% on 100 live SWE-bench tasks with no measurable change in task success**. A residency scheduler plus stabilizer removed a further 38% of the prefill the scheduler still leaves. This is serving-layer proof, not a packaged DSH feature. Source: [Residency Is Not Enough, arXiv:2612.11419](https://arxiv.org/abs/2612.11419).
- **TokenPilot (EMNLP 2026 Findings, October 2026).** Naive pruning/eviction mutates layouts and invalidates prefixes. It proposes ingestion-aware compaction to stabilize prefixes plus lifecycle-aware eviction at conservative batch-turn boundaries. Reported cost reductions **61% and 56% in isolated modes, 61% and 87% continuous** on PinchBench/Claw-Eval while staying "competitive" with prior systems. "Competitive" is not "no quality loss", and we have not reproduced it. Source: [TokenPilot, ACL Anthology](https://aclanthology.org/2026.findings-emnlp.899/).
- **CARTA (2026-12-09).** Compaction plans for idle sessions that selectively mask older tool results and are applied only if reusable cached tokens are preserved. Reported **36% fewer cumulative context tokens**, throughput +14–32% in constrained replays, but continuation resolution **71.7% vs 72.6%** without compaction. Under the corrected policy, that −0.9 percentage-point intermediate regression is not an automatic disqualification: it is a candidate compression stage if downstream checks catch the affected continuations, repair restores final quality, and the whole cascade costs less. The paper does not establish that recovery. Our live DSH measurement also shows why the billing mechanism, not just cached-token selection, must be checked. Source: [CARTA, arXiv:2612.14381](https://arxiv.org/abs/2612.14381).

**Harness implication.** Keep stable prompt/system/tool schema prefixes append-only during a live task. Do not rewrite old messages one at a time. If compression is needed, do it at a planned boundary, in a batch, and account for cache writes/misses against future savings. The DSH bridge already appends and leaves chunks unchanged; its observed cache-hit ratio was 99.66%. The next gain is reducing the *size* of the reusable prefix through clean task-scoped sessions, not merely chasing a higher hit rate.

### 3. Mask stale observations before paying another model to summarize them

- **The Complexity Trap (v3 2025-10-27).** SWE-agent on SWE-bench Verified across five model configurations; initial evidence on OpenHands. Simple masking of old environment observations **halved cost** relative to the raw agent while **matching and sometimes exceeding** the solve rate of LLM summarization. A hybrid cut cost another 7% vs masking and 11% vs summarization alone. Benchmark-specific evidence, not a guarantee of identical per-task accuracy. Source: [arXiv:2508.21433](https://arxiv.org/abs/2508.21433).
- **ACON (ICML 2026; arXiv v3 2026-06-01).** Optimizes compression guidelines from agent failure analysis for observations and history; reports **26–54% lower peak tokens** and improved success over prior compression baselines, with up to 46% gain for smaller models by reducing distraction. It requires an optimization/distillation setup; it is not proven equal to the uncompressed baseline on every task. Under the corrected policy it is a candidate intermediate compressor whose final results need independent verification, not a rejected idea merely because it cannot prove per-step preservation. Source: [ACON, arXiv:2510.00615](https://arxiv.org/abs/2510.00615).

**Harness implication.** First experiment is **recoverable observation masking**, not generated prose summaries: after an old tool result has served its purpose, replace only its model-visible body with a short typed placeholder (original saved outside context, exact re-open pointer available). Keep decisions, errors, constraints and current-file contents verbatim. Mask in batches at explicit checkpoints. Compare against the full transcript on real tasks. If masking loses state, ACON-style learned compression is a heavier next step.

### 4. Tool orchestration should keep intermediate data out of the conversation

- **Anthropic Advanced Tool Use (2025, still current API docs).** Examples: deferred tool definitions reduced upfront context from ~77K tokens to ~8.7K in their MCP analysis (85% reduction), and improved selection accuracy in large tool libraries. Programmatic tool calling keeps intermediate results in code; reported average usage **43,588 → 27,297 tokens (37% less)** on complex research, with retrieval accuracy 25.6%→28.5% and GIA 46.5%→51.2% on their internal tests. Vendor evidence; benefits are greatest for large tool libraries and multi-step data processing, less for simple lookups. Sources: [Tool Search Tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool), [Programmatic Tool Calling docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/programmatic-tool-calling), [engineering report](https://www.anthropic.com/research/advanced-tool-use).
- **Anthropic multi-agent research (2025).** Subagents with clean isolated contexts act as filters before findings return to the lead, and artifact/file references avoid copying large outputs through the coordinator. But agents used ~4× chat tokens and multi-agent systems ~15×; it pays only on valuable parallel breadth and poorly fits tightly coupled coding. Source: [multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system).

**Harness implication.** Our goal is Tier 3 cheap execution in a **small task-specific context**, returning a compact diff/report/reference — not giving every worker a clone of Tier 1's huge conversation. Use code/programs to search/filter/aggregate before the model sees output. Our `harness_query` is already one small definition with bounded output; lookup counts and returned characters are now measured. DSH's provider and model features differ, so verify actual availability before relying on programmatic tool calling or deferred definitions.

### 5. Route at cold boundaries; don't degrade a warm conversation for a token discount

- **Harness Tokenomics: A Router for the Enterprise Agentic Control Plane (arXiv v3, 2026-12-21).** A harness decides who reads what and when; one turn is many requests sharing one model's prompt cache. Their router moves work only at session start, side lanes and subagent launch where no running conversation rebuilds cache, and models when a mid-task switch pays back. Repricing ~10k real sessions found situations where the highest-priced model costs less than the next tier on long tool-heavy sessions. Emulated router recovered 15.6–16.1% of spend with predicted labels, 20.8% with perfect labels. Vendor-independent research, not a DSH integration. Source: [Harness Tokenomics, arXiv:2609.28919](https://export.arxiv.org/abs/2609.28919).
- **RouteLLM (LMSYS, 2024).** Strong early evidence for preference-trained routing: reported >85%/45%/35% cost reductions on MT Bench/MMLU/GSM8K while reaching **95% of GPT-4 performance**. That is explicitly **not zero loss as a standalone answer system**. Under the corrected policy it is a plausible cheap-draft generator whose uncovered failures need independent detection and recovery. Its evaluation is stateless QA and does not supply that verifier; it is a design input, not a turnkey lossless pipeline. Source: [RouteLLM](https://www.lmsys.org/blog/2024-07-01-routellm/).
- **Certainty-Guided Reasoning (v2 2026-02-09).** Periodic certainty probes can stop chain-of-thought early; on AIME2025 preserved baseline accuracy while reducing tokens and could abstain under low certainty. Requires answer-token probabilities and is a research procedure, not an available DSH knob. Source: [arXiv:2509.07820](https://arxiv.org/abs/2509.07820).

**Harness implication.** Do not override `agent.model` midway through a cached DSH turn. Change seat/effort for a fresh task or side lane, and value the avoided cache rebuild as part of the routing calculation. Cheap-first only with independent verification and escalation; record accepted quality, not just how many attempts passed a weak check. Lowering effort or switching models on a hot session without measuring total billed cost can lose both money and quality.

## What "lossless at the end" must mean operationally

No paper above proves identical output quality on every task. Vendor benchmarks and even "no measurable change" on 100 tasks are evidence, not a theorem. The Harness should enforce the strongest practical version:

1. **The final delivered result is the quality unit.** On a frozen task suite, final acceptance and quality must equal or exceed direct Tier 1 by class, and deterministic checks of facts/constraints must all pass. Intermediate draft scores, first-pass rates and per-step changes are diagnostics, not gates. A candidate that lowers final quality is inadmissible until the lost cases are caught and recovered.
2. **Optimize total cascade cost subject to that quality constraint.** `cost per finally accepted, quality-preserving task = all draft + verifier + judge + retry + escalation + compression + cache-rebuild + tool costs / number of finally accepted tasks`. Savings from cheap, lossy stages finance recovery. A stage being cheap is irrelevant if its failures go undetected, or if undoing them costs more than it saved. Report both mean and worst final quality, reliability and total cost; the human's 2000× target is an ambition, not a guarantee or claim.
3. **Test that recovery actually works.** Measure how many failures deterministic checks and reviewer passes catch, how many false passes reach delivery, and how repair quality compares with direct Tier 1. Prefer exact tests, hashes, compilers and reproducible checks before model judges. Intermediate acceptance can be low when those checks recover it; final acceptance cannot silently fall.
4. **Protect hard cases and the tail deliberately:** rare constraints, errors, safety boundaries, exact quotes, file references, one-time instructions. Averages cannot excuse a worse delivered result on these cases.
5. **Measure money from the real invoice/pricing source**, including uncached input, cache reads, **cache writes**, output, verifier/compressor tokens, retries and tool compute. Keep list-price diagnostics separate from actual USD billed. Our checkpoint pilot shows why: an 83% shorter prompt can be followed by a more expensive first call and an auxiliary summarization call that is not repaid quickly.
6. **Keep original evidence available outside the hot context.** Masked or compacted material stays in an append-only log or artifact with an exact re-open path. Raw evidence need not occupy every inference prompt, but it must be recoverable when verification finds a gap. Never delete raw logs to save disk.
7. **Test on our own mix of task classes and retain deterministic boundaries.** Route and workflow evidence are per class and effort. Support-ticket or AIME results do not authorize compression of code edits or high-stakes decisions. Sandboxes, permissions and hooks enforce irreversible-action rules; prompt rituals are not safety enforcement.

## Recommended experiments, in order

| Priority | Experiment | Expected mechanism | Quality gate | Cost/efficiency signals |
| --- | --- | --- | --- | --- |
| E1 | **Short-task fresh sessions with compact handoff** for Tier 3; keep Tier 1 root lean and refer to files | Cuts resident tokens from long conversation; avoids copy of unrelated history | Accepted outcomes and reviewer scores non-inferior; every handoff fact still available | Prompt pressure, tokens per accepted task, cache-hit price, calls, wall time |
| E2 | **Harness prompt/tool dedupe and ceremony audit** | Removes repeated guidance and forced extra checks/delegation | Same acceptance/check pass on frozen suite; no missed rare constraint | Calls per accepted task, output tokens, reviewer tokens, USD/accepted |
| E3 | **Recoverable observation masking and checkpoint payback** | Drops stale large tool bodies from hot context, keeps exact pointer; summarization only if its own cascade pays | Final delivered quality matches baseline, including rare constraints; restore-on-demand works | Context tokens, cache-miss/write cost at boundary, checker outputs, USD per finally accepted task |
| E4 | **Aggregate/route tool output through programs or bounded summarizers** | Keeps intermediate rows/logs outside the model context | Exact final answers verified; no extra corrected errors | Tool calls, returned characters, prompt tokens, accuracy |
| E5 | **Cold-start route/effort selection only** | Avoids paying premium seat where measured cheaper route accepted; never rebuilds hot cache mid-turn | Per-class acceptance + accepted score >= Tier 1 observed baseline | Total invoice cost including cache rebuild and retries per accepted task |
| E6 | **Lossy draft + calibrated verifier + targeted repair cascade** | Cheap attempts need not be perfect; deterministic checks filter, reviewer repairs or escalates only where needed | Final acceptance, mean and worst final quality >= direct Tier 1 baseline; measure verifier false passes and unrecovered failures | Sum of drafts, checks, retries and escalation per finally accepted task; compare with direct baseline on the same frozen tasks |

E1, E2 and E6 are the strongest next experiments. E3 has a real first measurement now, but the checkpoint did not yet repay its extra call; test native model-free pruning separately and never assume a shorter context is a saving. E4 can use existing `h`/DSH programmatic tools where available. E5 should wait for enough real accepted task-class outcomes; our ledger intentionally still has zero real decided outcomes. Workflow evidence has unit tests on synthetic fixtures only until real tasks are run and judged.

## Sources checked on 2026-12-26

- [DeepSeek model & pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/), [V4.1-Flash-1214 release](https://api-docs.deepseek.com/zh-cn/news/news261214), [disk-cache rules](https://api-docs.deepseek.com/zh-cn/news/news0802)
- [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [new context-engineering rules (2026-07-24)](https://claude.dev/blog/the-new-rules-of-context-engineering-for-claude-5-generation-models/), [Unhobbling agent harnesses (2026-12-08)](https://claude.dev/blog/unhobbling-agent-harnesses/), [Rethinking Claude Code best practices (2026-12-16)](https://claude.dev/blog/rethinking-claude-code-best-practices/)
- [Residency Is Not Enough (2026-12-07)](https://arxiv.org/abs/2612.11419), [CARTA (2026-12-09)](https://arxiv.org/abs/2612.14381), [TokenPilot (EMNLP Findings 2026)](https://aclanthology.org/2026.findings-emnlp.899/)
- [The Complexity Trap](https://arxiv.org/abs/2508.21433), [ACON](https://arxiv.org/abs/2510.00615), [Chroma Context Rot](https://www.trychroma.com/research/context-rot)
- [Harness Tokenomics (v3 2026-12-21)](https://export.arxiv.org/abs/2609.28919), [RouteLLM](https://www.lmsys.org/blog/2024-07-01-routellm/), [Certainty-Guided Reasoning](https://arxiv.org/abs/2509.07820)
- [Anthropic Advanced Tool Use](https://www.anthropic.com/research/advanced-tool-use), [multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system)
