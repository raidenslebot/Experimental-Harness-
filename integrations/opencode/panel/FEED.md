# Harness panel feed: contract and functions for Vermeer

Server half of the panel plugin plus the data functions the view calls. Reads OpenCode's own
records (SQLite, read-only), the project folders and the harness files, and gives the panel one
snapshot of what the harness is doing and what it costs. Nothing here designs what is seen: see
"Draft for Vermeer" at the end.

- Package: `opencode-harness-panel`; server entry `server/index.ts`; RPC definition `server/rpc.ts`
- RPC id **`harness-panel`**, method **`snapshot()`** (`{}` -> one snapshot), event **`changed`**
  (`rpc.harness-panel.changed`, data = new snapshot, at most once a second, only when the snapshot
  minus `at` differs)
- Shared cost rules: `integrations/opencode/cost.mjs` (used by `spend.mjs` and `server/feed.js`)
- Server: `server/feed.js` (plain ESM, no plugin imports)
- Data functions for the view (CommonJS, proven without a screen):
  `gui/needs.js`, `gui/acts.js`, `gui/words.js` (`outcome`), one-second clock in `gui/feed.js`
- Tests: `test/feed.test.mjs`, `test/live.test.mjs`, `test/gui.test.mjs`, `test/acts.test.mjs`,
  `test/cost.test.mjs`; private-server proof `test/proof-server.mjs`; load measure `test/perf.mjs`;
  anonymized real snapshot `test/snapshot.json`

## Listening and time

A panel calls `snapshot()` when it mounts / reconnects and once a second while visible (it is also
the "a panel listens" signal; the server stops its 500 ms tick, git query and network calls 5 s
after the last call, and closes the database). While it listens the server checks
`PRAGMA data_version` every 500 ms and rebuilds only when the database changed or a minute passed;
per-session detail is cached by the session's own recorded state and by the newest message/part
write. `changed` is sent at most once a second and only when the snapshot really changed (`at`
alone is not a change). The view keeps `startedAt`/`lastAt` clocks true by a one-second client
clock (`gui/feed.js` `tick()`), with no server wait.

## Snapshot

Fields as before, plus the row data below.

```json
{
  "at": "ISO", "project": {"name","harness","folder","live":{"version","behind"}},
  "minds": [{
    "id","name","task",
    "tier": "0.5 | 1 | 1.5 | 2 | 3 (always a number)",
    "role": "\"tier1\" | \"tier15\" | \"caterer\" | \"teacher\" | \"artist\" | \"manager\" | \"scout\" | \"worker\" (teacher and artist are tier 3 with their role)",
    "agent","parent","lead","project",
    "model": "provider/id", "modelName": "Opus 5.6 | Haiku 5.5 | DeepSeek Flash", "effort": "low|high|...|null",
    "provider": "\"claude\" | \"deepseek\" | null",
    "state": "working | waiting | done | failed | silent", "waitingFor": [ids],
    "startedAt","lastAt","lastStep": "plain words, <=90", "toolSince": "ISO start of a running tool or null",
    "steps": "completed assistant steps", "cost": "corrected USD of this conversation (steps + compaction + running estimate)",
    "spent5": "own USD in the last 5 minutes (with running estimate)",
    "output": {
      "added","removed","files","commits","tests":{"passed","failed"},"handedIn",
      "code":{"added","removed","files"},"text":{"added","removed","files"},
      "source": "\"app\" | \"calls\" | \"git\" | null", "unknown": "why not known, or null"
    },
    "perDollar": "added code lines per dollar, null below $0.05 or without code",
    "rollup": {"cost","output": same shape, "perDollar"} or null (null when a mind has no helpers; leads carry own + all descendants),
    "error": "last error text or null", "context":{"used","window"}, "said": "last text <=280"
  }],
  "money": {
    "claude": {"today","hour","left","note","readAt":"ISO of the last true reading or null"},
    "deepseek": {"today","hour","left","hoursLeft"},
    "course": [{"t","claude","deepseek"}],
    "byModel": [{"model","today","steps"}],
    "byTier": [{"tier":0.5|1|1.5|2|3,"today","hour"}],
    "byProvider": [{"provider":"claude"|"deepseek","today","hour"}]
  },
  "results": [{"at","kind":"commit|picture|report|test","title":"plain words only","by","project","ok","proof","path"}],
  "attention": [{"level","text","mind","at"}],
  "unknown": [{"what","why"}]
}
```

### Row data

- **tier** is always numeric: fixme agent 0.5; id in the lead file 1.5; top conversation of its
  folder 1; manager agent 2; everyone else 3 — including a direct helper of tier 1 without helpers
  of its own, the teacher and the artist (their role differs, their tier is 3).
- **provider** `"claude"` / `"deepseek"` from the model; **modelName** in the way people say it;
  **effort** from the model variant.
- **output** — lines and files really changed:
  1. the app's own count per conversation (`session_v2.summary_additions/-deletions/-files/-diffs`)
     when present (`source:"app"`);
  2. else the completed `edit` and `write` calls (`source:"calls"`; write content lines added,
     edit old/new lines removed/added, patch +/- lines);
  3. else git: new or changed files under the folders it worked in between its start and end, only
     if no other mind changed them (`source:"git"`, from `git log --numstat` of the folder, not more
     often than every 30 s and only after activity);
  4. else `source:null` and `output.unknown` says why.
  `code` holds files/lines with extensions cs, xml, mjs, js, ts, tsx, py, rs, wgsl, css, json,
  toml, ps1; `text` holds reports and other text such as md, txt, pdf — counted apart from code.
  `commits` counts commits in its folder inside its start..end window touching its own files.
  `tests.passed/failed` sums the pass/fail counts of its test runs.
  `handedIn` counts unique files in a queue folder (queue, inbox, outbox, hand-in) or report files
  named in its last answer.
- **perDollar** = `output.code.added / cost` when cost >= $0.05 and code lines > 0, else null.
- **rollup** for every mind that has helpers (children): own + all descendants' cost and output
  sums, with its own `perDollar`.
- **money.byTier / byProvider** — today (local midnight) and the actual last 60 minutes, recorded
  steps + compaction + running estimates; `hour` in `claude`/`deepseek` is the hourly rate from the
  last 5 minutes (x12), so a stop is seen at once; `byTier`/`byProvider` `hour` is real last-hour
  spend. Tiers 0.5, 1, 1.5, 2, 3 and both providers are always present.

### Money (repaired count, one place shared with spend.mjs)

- Prices from the app's list; reasoning tokens count as output.
- **Cache write price follows the lifetime in force**: Opus 5.6 and Sonnet 5.6 run with a 1-hour
  cache since `2026-12-27T01:50:21Z` (write price 2x input: Opus $8/M, Sonnet $4/M), before that
  and Haiku as configured 5 minutes (1.25x input: Opus $5/M, Sonnet $2.50/M, Haiku $0.125/M).
- **Compaction rows** (`session_message.type='compaction'`) are counted with their tokens/model
  and the same rules, for Claude and DeepSeek; a step's end time is `data.time.completed` (a
  compaction row has none: its `time_updated`).
- **A running step** is shown as an estimate: input from the last completed step's tokens, output
  from the characters streamed so far in its text/reasoning/tool parts (chars per token: DeepSeek
  3.27, Claude 2.42); it disappears and is replaced by the recorded step when the step ends, never
  both.
- `claude.left` = last true reading minus Claude spend since (reading time - 2.5 minutes console
  lag, by step end time); note `counted from your entry`; `claude.readAt` is that reading time.
  `deepseek.left` = last balance read minus DeepSeek spend since (read time - 3 minutes lag);
  balance asked at most every 60 s while visible; key never appears anywhere.
- `hour` (5-minute rate), `hoursLeft = left / hour`; no "empty in" when nobody spends.

## Functions the view calls (no screen needed)

### `gui/needs.js` (pure)

- `needs.list(snap, now, t, who)` -> entries, most urgent first:
  `{key, kind, level, id, mind, keyName, time, text, why}` where `kind` is `"failed" | "silent" |
  "human" | "key" | "told"`, `level` 1..3, `mind` the mind object (failed/silent/human) or null,
  `keyName` `"claude"|"deepseek"` for empty-in, `why` the cause in one plain sentence (first
  sentence of error/said). One empty-in entry per key; duplicate notices of the same kind merge;
  nothing wrong -> `[]`.
- `needs.spenders(snap, key, max=5)` -> minds of that provider with `spent5 > 0`, largest first.
- `needs.helpers(snap, key)` -> working minds of that provider except tier 1 and 1.5 (to pause).

### `gui/acts.js` (`acts.create(ctx, feed)`)

- `acts.stop(mind)` -> interrupts the session (`POST /api/session/{id}/interrupt`), toasts, then
  tells its lead (`mind.parent || mind.lead`) by a synthetic notice (`POST
  /api/session/{lead}/synthetic`, fallback queued prompt with `resume:false`; no paid step is
  started). Proven on a really working helper in the private server: idle in ~0.4 s, lead told in
  the same second.
- `acts.pause(key, helpers)` -> interrupts every helper given, toasts the count, sends one notice
  per distinct lead with the helper names. Proven the same way (idle in ~0.3 s, lead told).
- `acts.askKey(key, entry, spenders)` -> lays a plain note ("About DeepSeek ...") into tier 1's
  message box through `Composer.AttachNote`; `acts.hand(mind, stateText, stepText)` does the same
  for one mind.
- `acts.open(id)`, `acts.back()`, `acts.goOn(mind)` unchanged.

### `gui/words.js`

- `words.outcome(result)` -> the plain-words last line (server result titles are already plain:
  `Tests passed: 12`, `Committed: ...`, `Wrote ...`, `Drew ...`), or `null` for empty titles and
  raw-command-looking titles ("No plain words, no line").

### `gui/feed.js`

- `BEAT = 1` second polling while visible; `tick()` fires the client clock every second while the
  pill or list draws (a view calls `feed.tick()` on each draw; hides stop timers and asks; no draw
  for 2.5 s stops the clock; hidden starts nothing).

## Draft for Vermeer (already in this copy, not released by me)

These changes were made before the order that only the artist designs what is seen; they stay in
this copy as a draft for Vermeer, untouched from now on:
`gui/list.js` (crew/needs modes, warning panel, key problem with top-5 Stop, second-press Pause,
Ask tier 1, failed/silent opened detail), `gui/views.js` (problem detail, toolSince age),
`gui/pill.js` (warning opens needs mode), `gui/words.js` (`outcome`), `gui/needs.js`, `gui/acts.js`,
`gui/locales/en.json` (new strings). `server/feed.js`, `FEED.md`, `test/`, `cost.mjs`, `gui/needs.js`
and `gui/acts.js` are finished and tested; Vermeer designs the visible layout and releases.
