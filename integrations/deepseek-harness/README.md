# Agnostic Harness bridge for DeepSeek Harness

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

The bridge starts `h.mjs` directly as a child process (no shell), with a timeout, abort support, bounded output and `HARNESS_BRIDGE=dsh`. Project-private data stays under that project's `.harness`.

## What the user gets

- A live **Agnostic Harness** pill in the DSH composer dock for attached sessions, with project name, total tokens and cache-hit share. No pill appears in an ordinary project.
- Pressing the pill opens the project goal, this session's input/cache/output/call accounting, and live manager/worker/bank activity from `.harness/state/panel.json`.
- When `harness_query` has been used, the expanded view also shows its cumulative call count, returned characters and failures for this session.
- English and Simplified Chinese labels registered through DSH's locale service; colours come from DSH theme tokens.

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
| `nodeExecutable` | running executable | Runs `h.mjs` as Node; Desktop reuses its Electron executable |

## Test

```sh
node --test integrations/deepseek-harness/tests/bridge.test.mjs
```

`tests/bridge.test.mjs` covers manifest/resources, browser registration, root discovery, Agent scoping, allowlist, disposal, tool validation and bounds, privacy-preserving lookup telemetry and shape, real child-process `h` execution, stream pass-through, usage persistence, turn-boundary attempt capture and per-turn lookup/usage delta reset, failure handling, and hostile/missing panel values. `.harness/tests/dsh-bridge.test.mjs` includes the same tests in the core suite.

## Current boundary

Version 0.1.0 is the transport and observation layer. It captures attempts and usage, but does **not** yet assign a verdict, override model selection, enforce a spend budget, or force a verification retry before a turn closes. Those are separate, measurable policies for the tier-economy layer; claiming them here would be false. Visual verification in the running desktop window remains outstanding because Screen access was not granted; live DSH Slot inspection confirms the composer entry is active.
