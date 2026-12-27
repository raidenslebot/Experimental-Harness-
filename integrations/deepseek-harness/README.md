# Agnostic Harness bridge for DeepSeek Harness

## Retired (2026-12-26)

The DeepSeek Harness application is retired: `/fixme` and the OpenCode integration live in `integrations/opencode`. Nothing of this path was thrown away; the kernel-side files it used (`.harness/claude-agent.mjs`, `lead/anthropic.mjs`, `lead/tier05.mjs`) moved here under `lib/`, and the kernel tests that imported this folder moved here under `tests/` (`native-work.test.mjs`, which passes; `dsh-bridge.test.mjs` runs `bridge.test.mjs`). The kernel no longer imports anything from this folder.

Known red in `tests/bridge.test.mjs` (11 of 18), from the Tier 0.5 work that added a third client registration and extra routes to `index.js`/`lib/tier05-guard.mjs`; they are not maintained while the application is retired:

- lines 101, 436: registration/route counts and `ctx.routes[0]` assume the state route is the first registered and that there are two client registrations (now three).
- lines 505, 557, 633, 733, 841, 974, 1127: same route assumption, the state route is no longer `ctx.routes[0]`.
- line 606: runs `h now` in the repository and expects `STATE`; a clean checkout without a ledger answers `Nothing recorded yet.`
- line 1101: copies the package to a temp folder and imports it; `lib/tier05-guard.mjs` -> `lib/tier05.mjs` imports `../../../.harness/core/util.mjs`, which an installed package does not carry.

This package connects a DeepSeek Harness (`dsh`) Agent to the Agnostic Harness installed at the root of its workspace. It is generic: no project names, private records, API keys or model-provider logic live here.

## Install

The bundle is a local DSH plugin. Add the folder `integrations/deepseek-harness` through **Plugins → Add plugin**, or let an Agent with plugin management install this absolute directory.

After it is active, any **new or resumed** DSH Agent whose working directory is inside a project with a valid `.harness/h.mjs` and `.harness/project.json` attaches automatically. To retrofit Agents already running, set `attachExisting: true` in the plugin row and recompose the profile.

The package in this checkout was installed into the local `desktop` profile on 2026-12-26. Its installed row is on probation: `allowedRoots` permits only `C:/Games/Experimental Harness`, and `attachExisting` is `false`. Remove those two rollout settings to enable the bridge for every project with a Harness.

## What the Agent gets

- One stable, compact system-prompt section (about 75 tokens) telling it to use `harness_query` for task-scoped context before broad file reads and before reporting cited claims.
- A native `harness_query` tool with bounded output:

| Action | Arguments | What the project's own `h` CLI does |
| --- | --- | --- |
| `pack` | `task` | Names and facts its index already knows about the task |
| `find` | `name` | Declaration lookup |
| `show` | `target` | One symbol, file, line range, or file#Name |
| `check` | `text` | Tests a draft's paths, symbols and quotes against the files |
| `learn` | `rule`, `id`, `when`, `proof`, optional `scope` | Stores a proven reusable rule; default is project-local `user` |
| `now` | — | The current handover for a new or resumed session |
| `balance` | — | Native DSH action: reads the signed-in DeepSeek account's live wallet balances; it does not launch `h` |
| `assign` | `target`, `tier` (`manager`, `worker`, or `none`) | Authority-only action: a verified local Tier 1 root binds/unbinds its own direct provider children as manager or worker; a verified Tier 2 manager binds/unbinds only its own direct provider children as worker. Uses durable `.harness/ledger/authority/` actor and binding records; `roles.jsonl` is ignored. |

The bridge starts `h.mjs` directly as a child process (no shell), with a timeout, abort support, bounded output and `HARNESS_BRIDGE=dsh`. Project-private data stays under that project's `.harness`.

`balance` is the one native account action rather than a project query. The Host calls DSH's authenticated `deepseekAccount.getBalance` with normal client metadata and returns the topped-up and granted wallet amounts in their reported currencies. It never reads credentials or returns tokens. Signed-out, unavailable, failed and thrown lookups report plainly that no live amount is available; they never become a zero balance. The result is live tool output only, not written into project usage records.

## What the user gets

- **Primary: a live Agents control in the Session header.** It registers at `conversation.session.header.utilities` with its own id `agnostic-harness-agents` and order `-20`, beside the built-in utilities. It does not replace the built-in DSH subagent panel or navigation. The control renders only while the requested Session is attached.
- The trigger is a compact pill with an original three-node, three-orbit mark, the localized label `Agents`, and an active/total count. The orbit turns subtly only while a DSH Agent is running or a named Harness mind is working. Clicking opens a portalled dialog anchored to the trigger; it closes on Escape, outside pointer input, or Session disposal. The dialog uses only DSH theme tokens (plus transparent/`color-mix` derivatives and neutral black shadow alpha), supports `prefers-reduced-motion`, and scrolls within the viewport for many agents.
- **Authority comes only from durable workspace-rooted records.** A verified depth-0 local root appears as Tier 1 and may bind its own direct provider children as manager or worker, or revoke them with `none`. A verified Tier 2 manager may bind or revoke only its own direct provider children as worker. Records live in `.harness/ledger/authority/`; the roster's `assignedTier`, `assignedBy` (granting actor id) and `assignedAt` come from them. Cache, event status and provider parentage never grant authority. Unbound sessions are unattached and unverified; a legacy `roles.jsonl` is inert and cannot attach, promote or override. Named Agnostic Harness minds from `h roster` remain a separate named-mind projection. Having children or being a leaf proves nothing about Harness authority.
- **Named minds are real, or honestly unavailable.** The expanded tier shows each named mind's real name, field, state and a short line from its persona (`drive`, else `who`). DSH rows show a shortened opaque id, status dot/label, origin, attach source and (outside Tier 1) the parent's shortened id. A missing/failed `h roster` shows `Named Harness roster unavailable` (or a loading line); it never becomes an empty claim or invented rows. Tier buttons summarize real counts such as `1 running · 1 working`; an empty tier says `No Tier 2 agents are active` only when the named roster is known.
- Opening a Tier expands only that Tier; clicking it again collapses it. The default is Tier 1 when it has agents, otherwise the first non-empty Tier. Counts include both live DSH Agents and non-banked named minds.
- **Preserved: the composer dock.** An attached Session still shows the **Agnostic Harness** pill with project name, total tokens and cache-hit share, plus the existing details: goal, this Session's input/cache/output/call accounting, `harness_query` usage, and panel manager/worker/bank activity. Header and dock share one `GET /api/agnostic-harness/state` polling loop per Session (3 s, only while the document is visible); a transient failure keeps the last healthy reading and an explicit non-OK response clears it. Both release timers and document listeners on unmount.
- English and Simplified Chinese labels are registered through DSH's locale service with matching key sets.

## Live state and agent data

`GET /api/agnostic-harness/state?sessionId=<id>` remains authenticated (`auth: 'required'`, `cache-control: no-store`; GET/HEAD only). Its JSON is:

```
{
  version: 1, generatedAt: <ms>,
  attached: [ <existing public entry> + agent: { id, parentId, depth, origin, status } ],
  roster:   [ { id, parentId, depth, origin, status, source,
                assignedTier: 'manager'|'worker'|null, assignedBy: <root id>|null, assignedAt: <ms>|null } ],
  namedRoster: {
    status: 'loading' | 'ready' | 'unavailable', updatedAt: <ms|null>,
    workspace: { name, harness, folder } | null,
    agents: [ { name, tier, tierNumber, field, state, uses, reports, personality: { who, drive }, source: 'h-roster' } ]
  }
}
```

- `namedRoster.workspace` is copied only from the read-only roster's own workspace identity (`h roster`). Named minds are local to that workspace; this field asserts no Tier 1.5 bond or membership in another folder. A loading or unavailable reading has `workspace: null`.
- `attached` is unchanged in scope: with a `sessionId`, only that attached entry (or none); without one, every attached entry. `agent` is read at attach from `session.header.parentSession`, `delegationDepth`, `origin` and `agent.status`. Invalid ids/origins become `null`, a non-negative integer depth is kept (otherwise `0`), and status is `idle`, `running` or `unknown`.
- `roster` with a `sessionId` contains only currently attached DSH Agents whose normalized project root equals the requested attached entry's root; an unattached request returns `[]`. Without a `sessionId`, it contains every attached Agent. It is sorted by id. `parentId` is the header's parent session id when it is a safe opaque string; `depth` comes from `delegationDepth`; `origin` must be a short `[A-Za-z0-9._:-]` token; `status` follows `agent/status`; `source` is the bridge attach source. The Agent list is updated on `agent/status` and removed on `agent/disposed`. Prompts, messages, tasks, credentials, project paths and raw headers are never included.
- `namedRoster` is read only for the requested attached entry, using the project's own `h.mjs roster` (argv `['roster']`, no shell) and parsing its JSON stdout. Arrays and objects carrying `rows`, `roster`, `agents` or `minds` arrays are accepted. Only `manager`, `worker`, `artist` and `dreamer` tiers survive; `state: 'banked'` and unrecognized tiers are dropped. `tierNumber` is derived from the tier (`manager` -> 2, others -> 3); `state` is `working`, `primed`, `summoned` or `unknown`; `uses` is a non-negative integer; `reports` is a short string; `personality` keeps only bounded `who` and `drive` strings. Every row carries `source: 'h-roster'`.
- The command is cached per project root for `rosterCacheMs`, never overlaps itself, and refreshes in the background: a stale cached reading is served while the new one runs, so the route and model calls never wait on it. A first read reports `loading`; a failure or invalid JSON reports `unavailable` with no agents and is cached briefly too. Unrecognized fields are discarded. Without a requested attached entry (or with `namedRoster: false`) the status is `unavailable`.

## Accounting

Every attached model call crosses the bridge's `llm/stream` observer. The observer yields every chunk unchanged; it only reads `usage` and `finish` frames. One JSON line per call is appended to `.harness/state/dsh-bridge/usage.jsonl` with:

`version, at, durationMs, sessionId, provider, model, purpose, finish, error, usage{inputTokens, outputTokens, totalTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens}`

No prompt or response content is written. Counts follow DSH's disjoint-bucket rule: `inputTokens` is uncached input, cache read/write are separate, and reasoning tokens are already inside output tokens. Cache-hit share is `cacheRead / (uncachedInput + cacheRead + cacheWrite)`.

Each `harness_query` call appends one telemetry row to `.harness/state/dsh-bridge/tools.jsonl`: `version, at, sessionId, action, ok, durationMs, outputChars`. Invalid arguments are recorded as action `invalid`. It stores no task text, draft, lookup target, rule, proof, result or error message—only which bounded action ran, whether it succeeded, how long it took and how many characters it returned to the model. The live snapshot exposes cumulative counts via `tools.calls`, `tools.failed`, `tools.outputChars` and `tools.byAction[action]`.

### From observed calls to an outcome

When an attached Agent reaches `agent/turn-stopping`, the calls observed since its previous boundary are summed into one append-only record in `.harness/state/economy/attempts.jsonl` (default `captureAttempts: true`). It contains the session, turn number, provider/seat mix, call count, disjoint token buckets, errors and duration, plus the `tools` delta for lookup calls, failures and returned characters during that turn. A boundary with no calls writes nothing. Both per-turn deltas reset, so a later turn never inherits an earlier turn's usage or lookups. The usage observer remains pass-through.

An attempt is evidence, **not** acceptance. A reviewer later runs `h economy record "<task-id>" --tier <1|2|3> --model "<seat>" --result accepted|rejected --attempt <id>`. The economy command prices the captured seats from the shared price table when complete and links the decision to exactly that turn and its lookup counters. `h economy attempts` lists captured attempts and whether a verdict exists.

## Configure

Override the row's config in the profile:

| Field | Default | Meaning |
| --- | --- | --- |
| `attachExisting` | `false` | Attach Agents already alive when the plugin applies |
| `allowedRoots` | `[]` | Exact project roots allowed to attach; empty means any valid `.harness` |
| `prompt` | `true` | Add the compact system guidance |
| `queryTool` | `true` | Offer `harness_query` |
| `accounting` | `true` | Observe model calls and append usage |
| `captureAttempts` | `true` | Append one economy attempt at each attached turn boundary that observed calls |
| `commandTimeoutMs` | `20000` | One `h` command's timeout |
| `maxOutputChars` | `12000` | Tool-result cap returned to the model |
| `namedRoster` | `true` | Read non-banked named Harness minds from the project's read-only `h roster` command |
| `rosterCacheMs` | `5000` | How long a `h roster` reading (including a failure) is reused before background refresh |
| `rosterTimeoutMs` | `4000` | Timeout for one `h roster` child process |
| `dshVersion` | `0.3.0-rc.5` | Client version sent with the native account balance query; match the running Host |
| `locale` | `en-US` | Client locale metadata for the balance query |
| `nodeExecutable` | running executable | Runs `h.mjs` as Node; Desktop reuses its Electron executable |

## Test

```sh
node --test integrations/deepseek-harness/tests/bridge.test.mjs
```

`tests/bridge.test.mjs` covers manifest/resources, browser registration (dock plus header utility), dictionary parity, topology tiers, a lightweight hook-runtime render of the header menu (open, tier selection, DSH and named rows, empty/unavailable/loading states), root discovery, Agent scoping, allowlist, disposal, tool validation and bounds, privacy-preserving lookup telemetry and shape, real child-process `h` execution, stream pass-through, usage persistence, turn-boundary attempt capture and per-turn lookup/usage delta reset, same-root DSH roster metadata/status/disposal, read-only named roster filtering/caching/refresh/failure, failure handling, and hostile/missing panel values. `.harness/tests/dsh-bridge.test.mjs` includes the same tests in the core suite.

## Current boundary

Version 0.1.0 is the transport and observation layer. It captures attempts and usage, but does **not** yet assign a verdict, override model selection, enforce a spend budget, or force a verification retry before a turn closes. Those are separate, measurable policies for the tier-economy layer; claiming them here would be false. The header agent menu and named-mind reading are verified by Node tests, installed-source contract inspection, and the real `h roster` command. The live screenshot showed the new header `Agents` control; full pointer/keyboard interaction, counts and layout are not verified. Branding comes from the instance's own harness identity, not the generic core name. **Known UX gap:** the composer-dock pill still opens only the compact text status. The required full-window status workspace with the 3D spatial web is not implemented. Tier 1.5 parent-lead → led-project and workspace/folder continuity must be represented before that spatial view is complete; the current header menu is local live topology plus named minds, not the full cross-project graph. Built-in DSH panels and subagent navigation remain intact. The temporary live probe was restored to probation and its test-only RimWorld telemetry removed.
