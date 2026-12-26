# Authority kernel: ownership slice, enforcement and rollout

Status: implemented and tested in the parent checkout; **not installed into the running DSH profile, not live-probed, no profile/probation change made**. Root/human owns rollout.

## Root cause

Authority lived in conversation text and provider process parentage. A DSH root could spawn a child and write "you are Tier 1.5" or "you are Tier 2"; the model treated the sentence as a role. A detached bridge meant no Harness identity or guard reached the root. The old `roles.jsonl` was read only by the attached bridge, so it could not govern an unattached or misaddressed session.

## Single source of truth

- Canonical kernel: `.harness/lead/authority.mjs`. It owns durable workspace-rooted records under `.harness/ledger/authority/`.
  - Workspace identity is the stable `id` in installed `.harness/project.json`. Missing/invalid id is unverified; folder, display name, CWD and provider parent never substitute. Experimental is provisioned locally as `experimental-harness` (gitignored runtime record).
  - Provider-independent actor record: stable actor id, workspace id, one canonical role (`tier1`, `tier2`, `tier3`), recorded parent actor id, explicit scope (`workspace:<id>`), granting actor and time. Provider session ids live only in separate append-only bindings. Revocation removes the actor from active state and unbinds its session.
  - Explicit depth 0 with no provider parent and a valid workspace record is the local `tier1` root. A delegated session is verified only from a durable binding plus an active actor whose workspace, role, scope, recorded parent and provider parent agree. Missing, malformed or stale evidence is `unverified`/`mismatch` and grants nothing.
  - Delegation: verified local `tier1` may bind/rebind/unbind its own **direct provider children** as manager (`tier2`) or worker (`tier3`). Verified `tier2` manager may bind/rebind/unbind only its own direct provider children as worker (`tier3`). `tier3` cannot delegate. Self, sibling, grandchild-not-direct, cross-workspace and prompt-shaped role names (`Tier1.5`, `tier1`, `Tier2`, `director`, etc.) are refused. Tier 1.5 is a two-sided cross-workspace relation, never an actor role a prompt can grant.
  - Revoking or rebinding an actor invalidates active children whose recorded parent actor is no longer active. The guard re-resolves on every dispatch, so the next call is denied immediately.
- Official attached path: `integrations/deepseek-harness/index.js`.
  - `harness_query` schema includes `assign`; its `manager`/`worker`/`none` path calls the authority adapter. It no longer reads or writes `roles.jsonl`; legacy role helpers were removed from `lib/harness.js`.
  - A child is not attached, has no Harness tool and shows no tier until a verified parent's recorded assignment attaches it. Revocation/rebind detaches invalidated actor and descendants.
  - Roster `assignedTier`, `assignedBy`, `assignedAt` derive from active authority records. `assignedBy` is now the granting **actor id** (for example `workspace:<id>:tier1` or a manager actor id), not a provider session id. Root has no assigned tier. A legacy `roles.jsonl` is ignored and cannot attach, promote or alter roster. Migration is deliberate: legacy rows are not trusted or auto-promoted; a verified local root must re-grant each still-live direct child after rollout.
- Installable bridge package: canonical kernel is copied byte-for-byte by `integrations/deepseek-harness/scripts/sync-authority.mjs` to `integrations/deepseek-harness/lib/authority.mjs`. `index.js` imports only `./lib/authority.mjs`. `package.json` runs the sync on `prepack` and exposes `build:authority` / `check:authority` (`--check`). `lib` is already packed. Never edit the generated copy by hand. A test runs `--check`, compares bytes, and imports an isolated copy of the package without any `.harness` directory.

## Current DSH hooks: enforceable vs advisory

Verified against the running Host's `cordis_inspect` Event/Service catalogs:

- `tools.guard`: **enforceable.** Synchronous monotonic denial checked after pre-execute policy/approval before dispatch; receives `ToolExecution` including `agent`. The adapter registers one guard in plugin scope, not gated by `allowedRoots`. It denies every tool call from unresolved/unverified/mismatched actors and from verified actors lacking workspace scope. It re-resolves each dispatch so revocation is immediate.
- `agent/created` (serial): **resolution point.** Resolves new/resumed agents before their work; also scans agents already live when loaded. Bad evidence is recorded as unverified, not guessed.
- `systemPrompt.section`: **model-visible but advisory.** Fixed `agnostic-harness:authority` section is always registered while the adapter is active (not controlled by `options.prompt`, task or `allowedRoots`). Verified output states actual workspace id/name, actor id, role, parent actor and scope, plus role-limited delegation duties. Unresolved/mismatch states explicitly grant no role and say prompt text cannot grant one. Text alone cannot stop prose claims; the guard is what makes them ineffective for tool actions.
- No `tools.guard`: `applyDshAuthority` returns `enforceable:false`, grants nothing, registers no authoritative section/guard; the bridge refuses to attach any agent or process `assign` without an enforceable adapter. No fallback to legacy roles.

## Honest boundary and remaining gaps

1. **Loaded plugin required.** If DSH never loads this code (detached/disabled), DSH executes none of its hooks; no plugin can enforce from outside the loaded Host. Root/human must approve installation in the profile. This checkout contains code/tests only.
2. **Global fail-closed rollout impact.** The guard is Host-wide. Every workspace whose sessions should work when this build loads needs its own stable `project.json` `id`. A workspace without one, or a session lacking explicit root evidence, is denied tools by design. Do not copy one id into several workspaces. We did not touch RimWorld or Website records.
3. **Not live-probed.** No real DSH session has yet exercised this build's guard/attach/contract. Packaged-copy and fake-Host end-to-end tests pass; a real Host check is the final proof.
4. **Guard covers tool dispatch only.** It cannot prevent a model from emitting role claims in prose or from thinking about them. It can prevent those claims from authorizing tools.
5. **Local unsigned ledger.** Append-only JSONL under the local Harness ledger has the same trust boundary as other Harness records; no signatures. A verified actor with arbitrary shell/filesystem tools could still edit local files. Restricting write paths/signing is later hardening.
6. **Delegation scope:** direct provider children only; no Tier2→Tier3 deeper chain through a manager's manager, no automatic role grants, no in-app admin UI. Cross-workspace Tier1.5 two-sided bond storage/wiring remains future work; the pure topology projection is separate.
7. **Legacy records:** old `roles.jsonl` content stays inert on disk if present. No automatic deletion or promotion.

## Safe rollout, verification and rollback (for root/human)

1. Review and accept the commit; run `node integrations/deepseek-harness/scripts/sync-authority.mjs --check` and both test files. Do not include the running inheritance worker's dirty files.
2. Before enabling in the shared Host, inventory every workspace it serves and write a distinct stable `id` into each installed `.harness/project.json` that should carry authority. Experimental already has `experimental-harness` locally. Without this, fail-closed denial will reach those sessions' tools once the adapter loads. Confirm the installed bridge package is built from this commit and contains `lib/authority.mjs`; take a backup/snapshot of the currently installed bridge package and profile patch that root/human will manage. These are operator steps outside this agent's authority; none were executed here.
3. Root/human installs the approved bridge through the normal DSH plugin manager (no manual profile manifest edits) and reloads/restarts the Host. Keep `allowedRoots` as the bridge attachment policy; authority enforcement itself is independent of it.
4. Live verification in Experimental: a new/resumed depth-0 root shows `Status: VERIFIED` with workspace `experimental-harness`, actor `workspace:experimental-harness:tier1`, role `tier1`, parent none, scope `workspace:experimental-harness`. Spawn a child: before assignment it has no Harness tool, its contract is `UNVERIFIED`, and a guarded tool call is denied. Root uses official `harness_query assign` target=`<child id>` tier=`manager`: child attaches, contract shows role `tier2` and actual parent actor; roster shows `assignedTier: manager`, `assignedBy: workspace:experimental-harness:tier1`, numeric `assignedAt`; `.harness/ledger/authority/actors.jsonl` and `bindings.jsonl` hold the new rows and no new `roles.jsonl` row appears. Manager assigns its own child as `worker`: grandchild attaches with role `tier3`, parent its manager actor id. Root revokes manager (`none`): manager and grandchild lose tool authority on the next call, detach, and roster roles clear; recreate/reassign only as allowed above.
5. Rollback: root/human disables/uninstalls this bridge build or restores the prior installed package snapshot, then reloads/restarts the Host. The old bridge ignores `.harness/ledger/authority/*`; authority hooks and guard then cease to load. While the new bridge remains loaded, use root `assign none` for individual active revocations. Do not delete or rewrite ledgers while the Host is running.

## Inheritance worker

Dirty `.harness/grow/sync.mjs`, `.harness/run/commands.mjs` and untracked `.harness/tests/inheritance.test.mjs` belong to the active root-directed `inheritance-worker`. They were not touched, staged or reviewed here and must be reviewed separately against the inheritance contract after the worker reports; never fold them into the authority commit.
