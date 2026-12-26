# Authority kernel: ownership slice and DSH enforcement boundary

Status: implemented in the parent checkout as a candidate slice; **not installed into the running DSH profile and not live-probed**. Root's review and an explicit rollout decision remain required.

## Root cause

Authority lived in conversation text and provider process parentage. A DSH root could spawn a child and write "you are Tier 1.5" or "you are Tier 2"; the model treated the sentence as a role. A detached bridge meant no Harness identity or guard reached the root at all. `roles.jsonl` was consulted only by the attached bridge, so it could not govern an unattached or misaddressed session.

## Implemented slice

- `.harness/lead/authority.mjs`: provider-independent durable records under `.harness/ledger/authority/`.
  - Workspace identity is the stable `id` in the installed `.harness/project.json`. A missing/invalid id is unverified; folder name, display name, CWD and provider parent never substitute. The Experimental checkout is provisioned locally with id `experimental-harness`.
  - An actor has a stable actor id, workspace id, one canonical role (`tier1`, `tier2`, `tier3`), recorded parent actor, and explicit scope (`workspace:<id>`). A provider session is a separate append-only binding to an actor. A revoked binding grants nothing.
  - Only a verified local `tier1` root session (explicit depth 0, no provider parent) is implicit. A non-root session is verified only from a durable binding and active actor whose workspace, role, scope and recorded parent agree with the provider facts. Anything else is `unverified` or `mismatch` and grants no role.
  - Only that verified local root may bind/rebind/unbind a live direct child as manager (`tier2`) or worker (`tier3`). `Tier1.5`, `tier1`, `Tier2`, `director` and any other spelling are refused as assigned roles. Tier 1.5 is a two-sided cross-workspace leadership relation, never an actor role a prompt can grant.
- `integrations/deepseek-harness/index.js`: the bridge installs the authority adapter before attachment. In an enforceable DSH host, only verified actors attach to the bridge; assignment/delegation logic is implemented on the authority adapter, but the existing `harness_query assign` action is deliberately not rewired in this slice. Its `roles.jsonl` path is legacy display telemetry only and never grants authority. In a real host a new child stays unattached/unverified until a recorded binding is made through the authority API; an in-band operator command is the next wiring step.
- `.harness/tests/authority.test.mjs`: durable identity, unverified and mismatched actors, wrong role names, root-only delegation, revocation/reassignment, provider separation, guard denials, contracts, and the no-guard case.

## What current DSH hooks make enforceable

Inspected on the running Host (`cordis_inspect` Event/Service catalogs):

- `tools.guard`: **enforceable.** A synchronous monotonic denial checked after pre-execute policy and approval, before dispatch; receives the `ToolExecution` including `agent`. The adapter denies every tool call for an unresolved, unverified or mismatched actor, and for any verified actor whose scope lacks the workspace. Since invocation proceeds under a verified actor only, an unresolved child cannot use tools (including spawning or `harness_query`) merely because its prompt claims a role. The guard is registered in plugin scope, not gated by `allowedRoots`.
- `agent/created` (serial): **resolution point.** Runs when a new or resumed agent enters, before its work. The adapter resolves every created agent and also every agent already live when the plugin loads. A failed resolution is recorded as unverified, not guessed.
- `systemPrompt.section`: **model-visible but advisory.** A fixed section `agnostic-harness:authority` always renders for every agent while the adapter is active: verified identity/role/parent/scope contract or an explicit UNVERIFIED/MISMATCH refusal. It is not controlled by `options.prompt`, attach allowlist or task. Text alone cannot stop a model from *saying* it holds a role; pairing it with the guard is what prevents that claim from buying a tool action.
- `tools.guard` absence: adapter returns `enforceable:false` and grants nothing. No enforcement claim is made there.

## Honest limits / next slice

1. **Plugin must be loaded.** When DSH has not loaded this code (detached/disabled plugin), DSH executes no Harness hook. This slice cannot enforce from inside a process that never loads it. Rollout therefore needs root/human approval to include this adapter in the installed Host profile; no profile or probation change was made here. The candidate is not yet live-proved against real `ctx.get('tools').guard`.
2. **Packaging/deployment gap.** `index.js` imports the kernel from the parent checkout. The installed bridge package is `integrations/deepseek-harness`; packaging/installation must carry the kernel and verify the import in the installed copy before rollout.
3. **No in-band delegation command yet.** The authority adapter's `assign` is tested directly; `harness_query assign` still follows its old attached-target path and never grants kernel authority. Until that action is rewired to `authority.assign`, a newly spawned child remains unverified/unattached. Root's next slice can connect it without changing kernel semantics.
4. **Text/read-only outputs remain outside a tool guard.** The guard controls DSH tool dispatch. It cannot stop a model from emitting prose role claims or reading an unstored prompt. The contract labels such claims invalid and the guard makes them ineffective for tools.
5. **Only local root → direct child binding is automated.** Tier2 → Tier3 delegation is not yet a recorded operation; managers can work only within the role already granted. Cross-workspace Tier1.5 bond storage/wiring and its UI remain future work (the pure topology projection is accepted separately).
6. **Local ledger integrity.** Records are append-only JSONL under the local Harness ledger, with the same local trust boundary as other Harness records; no cryptographic attestation. A verified actor with arbitrary filesystem/shell tools could still edit local files. Restricting write paths for non-root actors and signing/durable storage belong to the next hardening slice.
7. **No live profile enrollment claim.** Current DSH sessions were not retroactively enrolled; this work is code, fixtures, and local provisioning only.
