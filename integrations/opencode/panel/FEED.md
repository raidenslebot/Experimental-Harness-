# Harness panel feed: the contract

The server half of the panel plugin. It reads OpenCode's own records (SQLite, read-only), the
project folders and the harness files, and gives the panel one snapshot of what the harness is
doing and what it costs. One RPC, one event.

- Package: `opencode-harness-panel` (`package.json`)
- Server entry: `server/index.ts` (plugin id `harness-panel`)
- RPC definition: `server/rpc.ts` (`./rpc` export), id **`harness-panel`**
- RPC method: **`snapshot()`** with input `{}`, returns one snapshot object
- RPC event: **`changed`** (`rpc.harness-panel.changed`), data = the new snapshot object.
  Sent at most once a second and only when the snapshot really changed (`at` alone is not a change).
- GUI manifest: `./gui-experimental` -> `gui/plugin.toml` (built by the artist, not in this folder's work)

A panel calls `snapshot()` when it mounts and when it reconnects. Calling it is also the
"a panel listens" signal: the server starts its one-second tick, the git query (at most every 30 s,
only after database activity) and the DeepSeek balance request (at most every 2 minutes) only
after a `snapshot()` call, and stops all of them 15 minutes after the last call (closes the
database too). While no panel listens there is no timer, no query, no request. A panel that stays
open should call `snapshot()` again (a heartbeat) at least every 10 minutes, or whenever it becomes
visible again, to keep the 15-minute window open and to resync after a reconnect.

## Snapshot

```json
{
  "at": "ISO-8601 time the snapshot was built",
  "project": {
    "name": "project name from <folder>/.harness/project.json, else the folder name",
    "harness": "harness name from project.json, else the project name",
    "folder": "the folder this plugin instance is attached to (ctx.location.directory)",
    "live": {
      "version": "published commit from .harness/state/live/current, else .harness/VERSION, else null",
      "behind": "commits in HEAD after the live commit touching .harness (number), or null when not known"
    }
  },
  "minds": [
    {
      "id": "session id",
      "name": "first part of the title 'Name: task', or null when the title has no colon",
      "task": "second part of the title, or the whole title when it has no colon, or null",
      "tier": "0.5 | 1 | 1.5 | 2 | 3 | \"teacher\" | \"artist\"",
      "agent": "session agent id",
      "parent": "parent session id or null",
      "lead": "id of the tier 1 of its folder, or for tier 1.5 the id from harness-leads.json; null for a root",
      "project": "project name of the session folder (see project.name), else the folder name",
      "model": "\"providerID/modelID\" or null",
      "effort": "model variant (e.g. high, max, low, xhigh) or null",
      "state": "working | waiting | done | failed | silent",
      "waitingFor": ["ids of the busy direct children while state is waiting; else []"],
      "startedAt": "ISO time the conversation was created",
      "lastAt": "ISO time of the last recorded activity",
      "lastStep": "the last tool call in plain words, at most 90 characters",
      "steps": "completed assistant steps (assistant messages that carry tokens)",
      "cost": "the conversation's own recorded cost in USD (includes its title/compaction usage)",
      "context": { "used": "prompt tokens of the last completed step (input + cache read + cache write), or null", "window": "model context window or null" },
      "said": "the last assistant text, whitespace collapsed, at most 280 characters"
    }
  ],
  "money": {
    "claude": { "today": 0, "hour": 0, "left": null, "note": "why left is known or unknown" },
    "deepseek": { "today": 0, "hour": 0, "left": null, "hoursLeft": null },
    "course": [{ "t": "ISO start of a 10-minute bucket", "claude": 0, "deepseek": 0 }],
    "byModel": [{ "model": "providerID/modelID", "today": 0, "steps": 0 }]
  },
  "results": [
    { "at": "ISO", "kind": "commit | picture | report | test", "title": "subject / file / command",
      "by": "mind name or id, or commit author", "project": "project name", "ok": "true | false | null",
      "proof": "sha / line of output / null", "path": "file or repo folder or null" }
  ],
  "attention": [
    { "level": "high | medium", "text": "plain words", "mind": "session id or null", "at": "ISO" }
  ],
  "unknown": [
    { "what": "a fact the feed cannot know yet", "why": "the reason in plain words" }
  ]
}
```

### How the fields are decided (facts only)

- **Which minds:** every conversation (root and child) whose `session_updated` is within the last
  24 hours and which is not archived, in every folder.
- **Title:** `name` and `task` come from the title `Name: task` split at the first colon. Without a
  colon `name` is `null` and `task` is the whole title. A title such as `/fixme ...` stays `task`.
- **Tier**, in this order:
  1. agent `fixme` -> `0.5`
  2. session id listed in the lead file `~/.config/opencode/harness-leads.json`
     (`{"<id>": "<id of the leader>"}`) -> `1.5`, `lead` = that leader id
  3. agent `judge` -> `"teacher"`; agent `artist` -> `"artist"`
  4. agent `manager` -> `2`
  5. no `parent_id` (top conversation in its folder) -> `1`
  6. everything else -> `3`
  A missing lead file means no tier 1.5. `lead` for a child is the id of the root conversation it
  hangs under.
- **State** (from recorded times only, never from guessing):
  - `working`: busy (`time_busy > time_idle` recorded by the app) and last activity less than 5 minutes ago
  - `silent`: busy, but nothing new for 5 minutes or more
  - `waiting`: not busy, but one or more direct children are busy; `waitingFor` lists their ids
  - `failed`: not busy, and the last run or last step ended in an error
    (`idle_outcome = failed`, or the last assistant message carries an error)
  - `done`: not busy, last run ended normally
- **lastStep:** plain words of the newest tool call part: shell -> `runs a command: ...`,
  read -> `reads x`, edit/write/patch -> `changes y`, execute -> `runs code: ...`,
  glob/grep -> `searches ...`, subagent -> `starts helper <agent>: ...`, webfetch/websearch ->
  `opens ...` / `searches the web: ...`, skill -> `loads skill ...`, question -> `asks the human`.
  At most 90 characters.
- **said:** newest `text` part of the conversation, whitespace collapsed, at most 280 characters.
- **Money:** from the token counts of every completed assistant step and the app's own price list
  (USD per million tokens: input, output, cache read, cache write; reasoning tokens count as
  output). Claude = provider `anthropic` / model id containing `claude`; DeepSeek = provider
  `deepseek` / model id containing `deepseek`. `today` starts at local midnight; `hour` is the last
  60 minutes; `course` is 10-minute buckets over the last 24 hours (aligned to 10 minutes,
  including empty buckets). `byModel` covers today only. Title, compaction and `/generate` usage is
  recorded by OpenCode only in session totals (no per-step token counts), so it is not in `money`;
  it is named under `unknown`.
  - `deepseek.left` is the USD balance from `https://api.deepseek.com/user/balance` with the key
    `opencode.jsonc` refers to (`{file:...}` or `DEEPSEEK_API_KEY`), asked at most every 2 minutes
    and only while a panel listens. The first request is started by `snapshot()` but never
    blocks it: until the answer arrives `left` is `null` (with `unknown` naming it), then a
    `changed` event carries the filled value. The key never appears in the snapshot, logs or
    errors. `hoursLeft = left / hour` when `hour > 0`, else `null`.
  - `claude.left` is `null` with a note, because Anthropic gives no balance for an ordinary key.
    If `~/.config/opencode/harness-money.json` holds `{"claude":{"left":<number>,"at":"<iso>"}}`,
    then `left` = that number minus Claude spend since `at` and the note is
    `counted from your entry`.
- **Results:**
  - `commit`: `git log` of the last 24 hours in the folders of the minds (not more often than every
    30 seconds and only after database activity). `proof` = short sha, `path` = repo folder.
  - `picture`: a completed `write`/`edit`/`patch` to an image path or a `generate_image` call.
  - `report`: a completed `write`/`edit`/`patch` to a `.md`, `.txt` or `.pdf` path.
    A picture or report path written more than once is one result (the newest write wins).
  - `test`: a completed shell/code command that runs tests (`node --test`, `npm test`, `pytest`,
    `cargo test`, `go test`, `dotnet test`, `h test`, `*.test.mjs`, ...). `ok` and `proof` come from
    the output's own pass/fail lines; `ok` is `null` when the output does not say.
  - Newest first, at most 300.
- **attention:** failed minds, silent minds, DeepSeek balance below 2 hours at the present hourly
  rate, and a live harness version with commits ahead of it.
- **unknown:** what cannot be known yet, each with its reason: the state of each request of the
  human (the harness's request record is not read by this feed yet), Claude balance without an
  entry, DeepSeek balance when not asked or the request failed, spend not stored as steps, and a
  folder without `.harness/project.json`.

### Reading and cost

- The database is opened `readOnly: true` with `busy_timeout = 5000`; it never blocks the app
  writer. A malformed row is skipped, never fatal, and counted under `unknown`.
- Computes only what changed: a full rebuild happens only when `PRAGMA data_version` changed or a
  minute boundary passed. Per-session detail is cached by the session's recorded state, so only
  changed conversations are read again; git and the balance request have their own rate limits.
- No timer exists before the first `snapshot()` call, and all timers, the DB handle and the
  network are given up after 15 minutes without a `snapshot()` call.

### Files

- `server/feed.js` — the snapshot builder and the incremental `Feed` (plain ESM, no plugin imports; imported by tests and by the private-server proof)
- `server/rpc.ts` — the RPC contract (`harness-panel`: method `snapshot`, event `changed`)
- `server/index.ts` — the OpenCode server plugin entry, registers the RPC and calls the feed's emit
- `test/` — node tests on a made-up database, the private-server proof, and `snapshot.json`
  (a real snapshot with all names, texts, paths and ids replaced, for the artist)
