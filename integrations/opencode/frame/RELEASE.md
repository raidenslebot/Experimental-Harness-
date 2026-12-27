# Frame — first usable release

Switch it on in the running app with one line (safe for warm conversations; no edit of opencode.jsonc):

```
node integrations/opencode/frame/enable.mjs
```

It links `~/.config/opencode/plugins/frame` to this folder; the app's plugin watcher loads it into running
locations. Switch off: remove that junction (or add `"-harness.frame"` to `plugins` in opencode.jsonc).

## What this release does (plugin id `harness.frame`, server part `server/index.ts`, pure core `core/*.mjs`)
- **Frozen beginning** (`core/beginning.mjs`): first-seen `system` + `tools` per session+model are stored on disk
  (`<frame dir>/beginnings/`); every later request is restored byte-identical (added tools removed, changed
  descriptions/schemas restored, missing re-added). Warm load: own `h` tool is removed before the first snapshot.
  Permissions stay current (B2/B3 policy runs before every call); new agents do not enter a frozen tool list.
  A real schema change (a tool the registry no longer has, or an invalid snapshot) unfreezes and is logged.
  `cache.ttl` of the conversation's first request is kept through `http.request` (rewrite logged).
- **Large results outside** (`core/digest.mjs`): `tool.execute.after` (never for nested Code Mode calls) digests
  results by receiving model — Claude: read/shell/execute/webfetch above N (default 3000 tokens, configurable);
  DeepSeek: shell/execute/webfetch only (never reads). Full text is redacted BEFORE it is written to
  `<project>/.harness/state/out/<sha>.txt`; the conversation gets head+tail+error lines+sha+path+`h more` hint.
  Explicit slices are never re-digested (capped, next range named). An unchanged reread gives a one-line pointer;
  pointers are cleared at compaction.
- **Book of duties, first form** (`core/duties.mjs`): append-only `<frame dir>/duties.jsonl`, entries with id,
  kind (`demand|promise|gap|report`), state, owner, verbatim quote, what is wanted, next look.
  - human message in a root conversation → raw `demand` entry in the `session.prompt` hook, before work starts
    (helper/child prompts, `sessionOrigin`, frame notes are never human);
  - lead answer → `promise`/`gap` candidates by a phrase net (verbatim sentences only; nothing is closed by them);
  - finished helper (child `experimental.idle`) → `report` entry owned by its parent; the parent closes it by
    writing `<D-xxxx> used|passed|dropped <target/reason>` in its answer;
  - desk at the end of the view: injected through `experimental.step` ONLY when the top open entries changed,
    headed "FRAME DESK (replaces the earlier desk)" (never a transient context note);
  - comparison before a turn ends (`experimental.idle`, root): open loose entries for that session → one second
    round via `session.synthetic`; if the same set is still loose at the second end, the frame takes them over
    (owner `frame`, handed) and lets the turn end. Frame notes are never read as a source.
- **Guards kept from slice 1**: B2 (helpers never Anthropic; judge/artist/fixme only; subagent input rewritten),
  B3 (key/secret paths and env names refused before read/grep/glob/shell; redaction in logs/digests),
  B6 (judge/artist new sessions trimmed to a small tool set + stripped skill/code-mode text, measured).

## Proof (private `--standalone`-style server, own temp XDG dirs, local capture proxy, no Claude/DeepSeek spend)
- `node --test integrations/opencode/frame/tests/*.test.mjs` → `# tests 57 # pass 57 # fail 0`.
- `node integrations/opencode/frame/probes/duties.mjs` → `RESULT pass=true failed=[]` (10 checks): plugin loaded by
  watcher into a warm location; child report owned by parent; human demand recorded before first request;
  promise+gap extracted verbatim; disposition closes report; loose set injected once and continued; second end
  hands the same set to the frame and ends; desk appears once per change (3 changes, 3 unique signatures, counts
  per request grow by one, prefix identical); own notes never a source; no hook errors.
- `node integrations/opencode/frame/probes/slice1.mjs` (run after duties were added) → freeze proofs PASS:
  `warmLoad.identical`, `agentEdit.identical`, `restart.identical`, `ttl.kept`, `ttl.rewriteLogged`;
  digest: `digest.redactedBeforeWrite`, `digest.shell`, `pointer.unchangedRead` PASS; B3/B6/B2/state PASS.
  The two read-pointer checks (`digest.read`, `pointer.clearedAtCompaction`) fail in this old probe because the
  new duties hook injects loose-entry notes into its probe conversation (it has no dispositions); `digest.applied`
  for both reads is logged. (Clean full pass before duties were added: see PLAN/probe history.)

## Not in this release (state on disk in OPEN-TASKS.md)
Own ground / red-first check / idle check loop / report-facts landing, index prelude, ladder, queue intake,
item 5/3/10/8, `h` tool as harness entry (exists minimal in plugin already; direct `h` in shell), tier 1.5 bonds,
verdict+LESSON booking, counted Claude money/watch/effort watch, Claude balance warnings, free-model refusal in
executor, exam suite integration. See OPEN-TASKS.md.
