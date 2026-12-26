# Durable agents: re-arming at the cost of the task, not the whole past

Research and design input for the Agnostic Harness bank, 2026-12-26. A fresh worker read current literature; the recommendations below are proposed architecture, not measured properties of this Harness. `E` marks a publication or primary provider document, `V` a vendor-reported result, and `I` an inference for our design. Links were gathered by that worker; all local claims must be tested here before adoption.

## Why the bank matters economically

The existing Claude-facing bank preserves useful agents as append-only transcripts. It offers full cold replay or a new light agent with the character plus manual keyword recall. Full records in the local bank are 1.5–4.1 MB each. Cold arming works because the whole history can be replayed again; the cost is that every dormant lesson arrives in the first prompt. Light arming is cheap but makes the new agent ask for memory one keyword at a time. Neither is a cost-aware memory policy by itself.

The right target is not "zero cost" literally. It is **near-zero marginal cost for reusing proven competence**: load a small, current, provenance-backed working set; search unchanged evidence only when needed; pay for full replay only on a named trigger; count every consolidation, retrieval and verifier token in the cascade. Durable memory is valuable only if it improves final accepted quality or lowers total cost per accepted result.

## Ranked directions

### 1. Make a compact, evidence-linked re-arm packet the normal path

A `strict resume` should restore identity, authority, role, standing rules, goal and acceptance criteria, verified task state, decisions, open loops, next actions, and exact episode pointers. It need not restore every historical tool output. Escalation triggers: missing or conflicting evidence, low confidence, high stakes or novelty. This is a ladder—packet, bounded retrieval, full cold replay—not "always summarize".

- **E:** Restoring a tool-result-inclusive conversation snapshot reproduced each uninterrupted run's outcome, token count and call sequence at every crash depth. Without it, recovery passed 78% TauBench/95% AppWorld but cost 22–25% more tokens when successful. This establishes the value of faithful state and its cost, not that every resume needs all of it. [arXiv:2612.00477](https://arxiv.org/abs/2612.00477).
- **I:** Reuse the existing write-record-then-note crash protocol. Keep packet entries tied to episode IDs and artifact hashes; never replace the raw archive with a model-generated summary.

### 2. Give re-armed agents bounded search over unchanged logs first

Keyword/BM25 search plus bounded reads and provenance should precede embeddings, knowledge graphs or learned compression. Untrusted retrieved text must stay labelled as evidence, not instructions.

- **E:** AACL-IJCNLP 2026 compared 12 baselines over five scenarios; grep plus bounded reads (DCI-Lite) ranked among the strongest, and exposing raw plus indexed views (AutoMEM) had the best mean rank. [ACL Anthology](https://aclanthology.org/2026.aacl-long.211/).
- **I:** Extend the existing `h recall` byte/line search into an explicit episode API with source IDs, spans, caps and a "more available" marker. Measure attribution and retrieval misses before paying for semantic infrastructure.

### 3. Maintain a provenance-aware project ledger, separate from raw episodes

Store typed facts, decisions, constraints, open loops, artifacts, tests and lessons with source event/span, timestamp, confidence and active/superseded status. Separate observed facts from hypotheses and from the agent's own claims. A compact packet is a view over this ledger plus open work, not an opaque paraphrase.

- **V:** Mem0 reports 92.5 LoCoMo and 94.4 LongMemEval at about 7k tokens/query on its platform. [Memory evaluation](https://docs.mem0.ai/core-concepts/memory-evaluation).
- **E:** Memory evaluations are sensitive to judges and prompting: LoCoMo scores moved up to 7.2 points by judge and 9.3 by answer prompt. [arXiv:2611.19199](https://arxiv.org/abs/2611.19199). A HEAMS survey found no system leading every benchmark and strong scores alongside poor privacy/security. [arXiv:2611.20144](https://arxiv.org/abs/2611.20144).
- **I:** Our verifier must inspect source-grounded correctness; a judge's mean score is not proof. Retention/poisoning and stale facts require adversarial exam cases.

### 4. Consolidate asynchronously at idle/banking boundaries, with a budget

At disarm or idle time, deterministically project reports, decisions, file hashes, failed attempts and next actions into a packet. Use a cheap model only for optional extraction/dedup if measured savings exceed its price. Precompute likely re-arm packets while information is hot; leave an unanticipated-query holdout to detect overfitting. Never overwrite originals.

- **E:** Sleep-time compute reduced test-time compute about 5× at equal accuracy on synthetic Stateful GSM-Symbolic/AIME. More offline work yielded up to 13%/18% gain, amortised cost fell 2.5× across related queries; gains depend on query predictability, and SWE was only a case study. [arXiv:2504.13171](https://arxiv.org/abs/2504.13171).
- **I:** Do not treat a speculative consolidation as free. Charge model work to the re-arm cascade; keep it only when total tokens for the task set fall at equal final quality. Begin with deterministic projection from existing reports, not an LLM summary.

### 5. Bank procedural cards and scripts, not just prose memories

A skill worth keeping is a short trigger + exact script/command + file paths + verification + version. Loading a dozen generic tips can hurt. Retire cards that fail controlled A/B tests; load bodies only when the task matches.

- **E:** Skill bodies load on trigger (~100 metadata tokens, <5k body); deferred tool search cut a ~55k catalogue by >85% in vendor tests. [Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview), [tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool). But 31 WebDev skills on 1,000 tasks lowered mean Pass@2 by 1.3–4.2 points and raised token cost 72–394%; gains appeared in only 17–36% of pairs. [arXiv:2608.23067](https://arxiv.org/abs/2608.23067). Rules naming exact commands/paths helped (action rate +0.23, correctness +0.10). [arXiv:2610.04832](https://arxiv.org/abs/2610.04832). Progressive disclosure was near-useless for a strong harness on one book but decisive across many. [arXiv:2607.17598](https://arxiv.org/abs/2607.17598).
- **I:** Our bank should store versioned executable procedure cards only for repeated proven work. Keep 5–10 per hot domain, not a growing prompt appendix.

### 6. Use provider caching only for hot chains; dormant agents are cold by definition

Keep provider instructions/tools/project rules stable and volatile material last. On Claude/DeepSeek activity, cache reads can be cheap; a rewritten prefix forces a costly miss. Never assume another provider's TTL, cache price, retention or write behavior.

- **E:** Anthropic lists cache reads at 0.1×, writes 1.25×/2× depending on TTL, and edits to tools/system/earlier messages invalidate the suffix. [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching). OpenAI GPT-5.6+ lists a minimum prefix, reads at 0.1×, writes at 1.25×/2.5× for its durations, and best-effort machine-local hits. [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching). Batching history rewrites cut prefill per call 40% on 100 live SWE-bench tasks without measurable success change; eviction dominates small caches. [arXiv:2612.11419](https://arxiv.org/abs/2612.11419).
- **I:** Do not switch providers mid-hot-chain for a nominal token discount. Re-arm cold from a compact provider-neutral packet; let the adapter place provider-native system content/tools first. Our DSH checkpoint measurement already showed a shorter resident context can cost more because the new prefix was uncached.

### 7. Disarm like a transaction: checkpoint work, side effects and next action

Before banking, persist the task graph/status, verified outputs, artifact hashes, environment diff, idempotency keys and completed external effects. Resume must not repeat a side effect. On restart recovery, validate archive freshness; never silently substitute an older vault.

- **E:** AgentRewind aligns context and environment checkpoints and reports improved success/checklist progress. [arXiv:2608.14380](https://arxiv.org/abs/2608.14380). A runtime-independent persistent-agent study reports mechanical continuity but not behavioural equivalence, arbitrary portability, exactly-once effects or unattended reliability. [arXiv:2609.00546](https://arxiv.org/abs/2609.00546).
- **I:** Banking must fail closed if newest state cannot be saved. The bank audit identified a stale-same-size overwrite risk and restart fallback to an older vault; fix those before adding smarter summaries.

### 8. Defer learned/latent compression and provider-specific fine-tuning

Portable text, tools and source records first. Learned memory can silently forget facts that were irrelevant before the query appeared; fine-tuning locks to a provider/model version and has retraining cost.

- **E:** With the future question hidden, a fact mentioned in passing survived at 20% budget only 0–1% of runs versus 97% with full memory across 100 PA-Bench conversations. [arXiv:2609.05767](https://arxiv.org/abs/2609.05767). Attention/recency compression can discard pre-query-needed facts irreversibly. [arXiv:2607.08032](https://arxiv.org/abs/2607.08032). Skill-to-LoRA beat skill text by 5.2 points on 21 SWE skills but cut per-step tokens only 6.6%. [arXiv:2606.16769](https://arxiv.org/abs/2606.16769). DuoMem's 4B ALFWorld rise (4.3→77.9%) used a 72B teacher and LoRA. [arXiv:2606.29961](https://arxiv.org/abs/2606.29961).
- **I:** Not an early infrastructure bet. Revisit only if packet + bounded retrieval miss the target on 100 held-out tasks, and then count training, drift and lock-in.

## First falsifiable experiments

1. **Re-arm ladder replay.** Select completed tasks with verified outputs and accepted scores. For each, compare cold-full record, current light start, and new compact packet + bounded retrieval within the same tier/model. A blinded reviewer scores final reconstructed work; measure evidence coverage, missing rare constraints, wrong/stale facts, turns, total tokens (including packet construction), and final accepted quality. Predeclare non-inferiority and tail requirements; the research worker suggested −2 points only as an example floor, not our accepted standard.
2. **Evidence retrieval exam.** Plant facts and updates in disposable records, ask exact and paraphrased questions, measure gold-evidence recall, false memory rate, stale-fact use, calls and tokens. Compare keyword only to any proposed index.
3. **Crash/disarm matrix.** Interrupt before record save, after record save/before note, after repair output, and after an external side effect. Verify archive exactness, no stale fallback, no duplicate effects, and complete open work.
4. **Skill A/B.** Same tasks with no card, length-matched irrelevant card, and a specific script card. Keep only cards that improve final accepted quality or reduce total tokens/checker cost; never ship generic advice from this note as proven.

## Provider boundaries

Claude Desktop/Code banking relies on its record format, subagent lifecycle and resumable transcript behavior. DSH has its own Agent lifecycle, append-only events, native subagents, account service and profile plugins. Only the policy concepts (identity, evidence, tiers, cost, verdicts, packet content, retire/merge) are portable. The specific capture, disarm/re-arm, permission, cache and verification mechanics must come from a provider adapter with explicit capabilities and honest unsupported states. A packet written by one adapter may inform another, but it must not be presented as native resumption on the other.

## Local cost observation, 2026-12-26

Fresh-context delegation is not automatically economical. A bounded read-only audit worker took 45 ordinary calls and about 68k output tokens; its native off-peak list-price equivalent was about ¥0.432, roughly 3.5× the reported ¥0.124 first five-call audit snapshot and comparable to the root's spending. Several verbose test loops and long outputs drove this. Action: cap delegated briefs with expected deliverable and turn budget, request concise closure when evidence suffices, prefer one batched test run, and record actual tokens per accepted finding—not just claimed fresh-context savings. The DSH bridge's live account-balance action supplies actual wallet balance, which must not be confused with the published-list-rate proxy or committed as project state.
