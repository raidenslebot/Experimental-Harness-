# Frame — state after the independent check (Atlas)

Done and proven:
- B2 rule: judge/artist/fixme as before; other helpers: no model named -> own HELPER_MODEL (never the lead's);
  anthropic/claude-haiku-5-5 named on purpose -> allowed; Opus/Sonnet/Fable/other anthropic -> refused, one sentence.
- Free offers ("free" in id, or cost 0 when the model carries cost): refused in subagent, session create, and the
  context hook (every request, hand starts included).
- tests: 60 pass (node --test integrations/opencode/frame/tests/*.test.mjs).
- probes/duties.mjs: RESULT pass=true.
- probes/slice1.mjs: all pass except digest.read and pointer.clearedAtCompaction (cause below); b2.refused PASS.

Open:
- The two read-pointer FAILs are caused by the duties note, not by the digest: the note is the last user message
  of requests 012, 020, 026 in capture/ and quotes "READ_BIG_FILE please"; the stand-in replies with a new read
  to any last text containing that word, so the second read is a pointer. The duties note quoting a human demand
  verbatim as a user message is a real hazard (a real model may act on it again). Fix: quote in the note as
  reference-only text, or inject as a non-user part. Not done.
- Free-model refusal: a throw in session.hook("context") is not yet proven to stop the request; the probe must show
  zero captured requests for a free model. Not done.
- Not run: 550,000-token warm conversation, two conversations, locked/damaged book, throwing hook, human message during
  a second round, loop of second rounds, desk/note token measurement.
