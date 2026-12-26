# Agnostic Harness bridge for DeepSeek Harness

The bridge makes a DeepSeek Harness session a first-class citizen of the Agnostic Harness installed in its workspace. It is a thin, project-agnostic transport layer: every project-specific rule, index, lesson and piece of state remains owned by that project's `.harness`.

## What it does

- **Finds the workspace's Harness automatically.** On Agent creation it walks up from the DSH working directory to the nearest installed `.harness`. Projects without one, and paths outside an optional `allowedRoots` list, are left completely untouched.
- **Adds bounded Harness guidance once.** Attached Agents receive a short, stable system-prompt section naming `harness_query` and when each action saves context. Non-attached Agents receive an empty section, so their prompt is unchanged.
- **Gives the Agent a native, bounded query tool.** `harness_query` runs the project's own `h` CLI without a shell:
  - `pack` — task-scoped names and facts already known to the Harness index, before broad file discovery.
  - `find`, `show` — one verified lookup instead of dumping whole files.
  - `check` — test a draft's paths, symbols and quotes against project files before reporting.
  - `learn` — store one proven, reusable rule. The default scope is project-local `user`; `agnostic` is explicit.
  - `now` — the handover for a new or resumed session.
  - `balance` — read the signed-in DeepSeek account's topped-up and granted wallet balances live through DSH's authenticated account service. This native action does not launch `h`, read credentials, store the amounts in telemetry, or turn a failure into zero.

  Output is capped (12,000 characters by default) so a tool call cannot flood the context window.
- **Accounts for every attached model call.** It wraps DSH's `llm/stream` waterfall, passes every chunk through unchanged, and records provider, model, purpose, finish reason, duration and token usage to `.harness/state/dsh-bridge/usage.jsonl`. No prompt or response text is recorded. A failure in accounting never alters model output.
- **Captures observed turns for outcome measurement.** At `agent/turn-stopping`, calls since the previous boundary are summed into one record in `.harness/state/economy/attempts.jsonl` (session, turn, per-seat usage, errors, duration), then the per-turn delta resets. No calls means no record. This is usage evidence, never a success verdict; `h economy record --attempt <id>` attaches a reviewer's later decision and price to it. `captureAttempts: false` turns this off.
- **Measures Harness lookup cost without retaining its content.** Each `harness_query` call records only action, success/failure, duration and returned character count in `.harness/state/dsh-bridge/tools.jsonl`. Arguments, drafts, targets, lessons and returned text never go there. Totals appear in the live dock snapshot and the turn's lookup delta is carried into its captured attempt, so economy reports can total lookup calls and returned characters for decided attempts.
- **Presents live agents in the Session header.** The primary new surface is a control in `conversation.session.header.utilities` (own id `agnostic-harness-agents`, order `-20`). It renders only for an attached requested Session. Its compact trigger carries an original three-node, three-orbit mark, a localized `Agents` label and an active/known count. The mark animates subtly only while a DSH Agent is running or a named Harness mind is working. The portalled dialog is anchored to the trigger, repositions on resize/scroll, closes on Escape, outside pointer input or Session change, and releases every timer/listener on unmount.
- **Shows authority-derived roles separately from provider topology.** A verified local depth-0 root is the workspace's Tier 1 and may call `harness_query(action:"assign", target, tier)` to bind its own direct provider children as `manager` or `worker`, or `none` to unbind them. A verified Tier 2 manager may bind or revoke only its own direct provider children as worker. Authority records live in `.harness/ledger/authority/`; the roster's assigned tier, granting actor id and timestamp derive only from active records. A legacy `roles.jsonl` is ignored. Unbound or revoked DSH sessions are unattached and do not appear in assigned tiers; live descendants or leaf position are not proof of authority. Named minds from `h roster` remain a separate named-mind projection. DSH rows display a shortened opaque id, status dot/label, origin, attach source and parent. Only the selected assigned tier expands, with animated height, opacity and translate; reduced motion disables animation. An empty assigned tier says `No Tier N agents are active`; a loading/unavailable named roster is reported honestly. Tier 1 never contains named minds, and banked minds are excluded.
- **Keeps the composer dock intact.** For an attached session, the existing compact pill still displays the Harness, project name, token total and cache-hit share. Pressing it opens the project goal, this session's model-call accounting and live manager/worker/bank activity from the Harness panel. Header and dock share one polling store per Session (GET state every 3 s only while visible); the last healthy reading survives a transient failure and an explicit non-OK response clears it. All surfaces use DSH theme tokens, transparent/`color-mix` derivatives and neutral shadow alpha only, with English and Simplified Chinese through the Client locale service.

## Live state schema

`GET /api/agnostic-harness/state?sessionId=<id>` returns `{ version, generatedAt, attached, roster, namedRoster }`. `attached` keeps its existing fields and each entry gains `agent: { id, parentId, depth, origin, status }`. `roster` lists only currently attached DSH Agents sharing the requested entry's normalized project root, or all attached Agents when `sessionId` is absent; sorted by id. Each row is `{ id, parentId, depth, origin, status, source }`: `parentId` and safe short `origin` come from `session.header` (else `null`), `depth` is the non-negative integer `delegationDepth` (else `0`), `status` is `idle`/`running`/`unknown` and follows `agent/status`, and `source` is the bridge attach source. Disposed Agents disappear from both arrays. Only these safe descriptors leave the Host; prompts, messages, tasks, paths, credentials and raw headers do not.

`namedRoster` is `{ status: 'loading'|'ready'|'unavailable', updatedAt, agents }`. The Host runs the project's own `h.mjs roster` (argv `['roster']`, no shell, read-only) and parses JSON stdout; arrays or objects with a `rows`, `roster`, `agents` or `minds` array are accepted. It keeps only non-banked rows with tier `manager`, `worker`, `artist` or `dreamer`, deriving `tierNumber` as 2 for manager and 3 otherwise. Each agent is `{ name, tier, tierNumber, field, state, uses, reports, personality: { who, drive }, source: 'h-roster' }`, with `state` in `working`/`primed`/`summoned`/`unknown`, bounded strings and integer `uses`. Banked, malformed-tier and unrecognized fields are discarded. Readings are cached per project root for `rosterCacheMs`, never overlap, and refresh in the background so stale data is served immediately; a first read is `loading`, and a failed command, timeout or invalid JSON becomes `unavailable` with no agents. Without an attached requested entry the named roster is `unavailable`.

## Configuration

The bundle inserts one row, `agnostic-harness-dsh-bridge`. Its config fields are:

| Field | Default | Meaning |
| --- | --- | --- |
| `attachExisting` | `false` | Also attach Agents already alive when the plugin loads. The shipped patch keeps this off for safe rollout; new and resumed Agents attach automatically. |
| `allowedRoots` | `[]` | Optional absolute project roots. Empty means every workspace with a valid `.harness`. |
| `prompt` | `true` | Add the compact prompt guidance to attached Agents. |
| `queryTool` | `true` | Register `harness_query` for attached Agents. |
| `accounting` | `true` | Observe attached model calls and append usage records. |
| `captureAttempts` | `true` | Write one outcome-ledger attempt at each attached turn boundary that observed calls. |
| `commandTimeoutMs` | `20000` | Limit on one `h` command. |
| `maxOutputChars` | `12000` | Limit on the text one `harness_query` result may add to context. |
| `namedRoster` | `true` | Read non-banked named Harness minds from the project's `h roster` command. |
| `rosterCacheMs` | `5000` | Reuse one named roster reading (including failure) for this long before background refresh. |
| `rosterTimeoutMs` | `4000` | Timeout for one read-only `h roster` child process. |
| `dshVersion` | `0.3.0-rc.5` | Client version metadata for the native balance query; set it to the running DSH version. |
| `locale` | `en-US` | Locale metadata for the native balance query. |
| `nodeExecutable` | DSH's own executable | Runs `.harness/h.mjs` as Node (with `ELECTRON_RUN_AS_NODE=1` in Desktop). |

## Verified scope and limits

This first release is deliberately honest about its boundary. It supplies the deep transport surface — project discovery, Agent-scoped tools and prompt context, every model call observed, turn-boundary attempts for the economy ledger, and live UI — on top of the existing Harness commands. It does **not** yet assign acceptance, choose or override the model route, nor automatically reject an unchecked final answer. Those policies belong in the next layer and must be measured before they are enabled. The Harness's own existing rules continue to operate for Claude Code; DSH sessions get the bridge's native controls listed above.

The Session-header menu and named-mind roster are covered by Node unit tests (including a lightweight hooks-runtime render with fake React), installed-source contract inspection, and the real read-only `h roster` command. The live screenshot observed after reload showed the header `Agents` control; full pointer/keyboard interaction and layout are not verified. Branding now comes from the instance's own `project.json` harness name, never a generic constant. **Known UX gap:** the composer-dock pill still opens only the legacy compact text box. A full-window spatial status workspace with the 3D web is required future work and is not implemented. Tier 1.5 lead-to-led-project and workspace/folder continuity also require explicit roster edges before the spatial workspace is built; the current header menu shows live local agents and named minds, not the complete cross-project topology. DSH built-in session panels and navigation remain intact.

The package uses only Node built-ins and DSH extension points; it has no build step or third-party dependencies.
