# Frame - state after the second subagent round (point 1 done, points 2-5 open)

Done and proven (point 1, desk):
- The desk is no longer pushed into the conversation (experimental.step hook removed). `addFrameDesk` in
  server/index.ts adds it ONCE, as the LAST message of the outgoing request only (session.context hook).
  Earlier messages are never edited, so no earlier desk accumulates. Header: "FRAME DESK (current: ...".
- Proof, private-server probe `probes/slice1.mjs` (real OpenCode 2.6.7 CLI, own XDG dirs, stand-in proxy):
  RESULT pass=true failed=[]
  `node probes/desk-check.mjs <capture>`:
  {"requests":31,"maxDeskPerRequest":1,"desksPerRequest":"0 1E 1E ... 1E","earlierChanged":["021.json:orOCik"]}
  Before the change (same 31-request capture size): 171 desk messages. Now: 28 requests with one desk each, at the end.
- earlierChanged 021 is the first request after a compaction (020 is the summarizer request): expected.
  Earlier messages are compared without cache_control markers: OpenCode moves the last-message marker per
  request, which it does with or without the desk.
- proxy.mjs: the stand-in skips a FRAME DESK message when choosing the user prompt (it was the probe's own bug).

OPEN in point 1: the loose messages ("[frame] loose entries ...", sent by session.synthetic at idle) still
accumulate: 154 occurrences in the same 31-request capture. Changing them needs the steer wake-up kept; not done.

Open (not run, not built):
- 2 550k-token warm conversation on Opus: OPEN. Not built. The plugin's warm-load path (deleteOwnTools,
  freeze.snapshot, restore) is size-independent; slice1 shows R1..R5 shapes identical. No 550k run.
- 3 a hook that throws / damaged, locked or missing book -> request goes out as it was: OPEN. The context hook
  wraps freeze in try/catch, but addFrameDesk runs before it; a throw there is caught in its own try.
  Not yet proven with a forced throw.
- 4 20 ends in a row (one second round max, human message first, helpers, two conversations): OPEN.
- 5 tokens and dollars for a day of 150 steps on Opus: OPEN (no measure run).
