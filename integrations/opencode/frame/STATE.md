# Frame - state after Argos's round (fix + partial proof)

Done and proven:
- Point 1 (notes are status only): core/duties.mjs entry lines now carry entry number, kind, state, owner,
  creation time, kind words, size and sha of the wording; the wording is never rendered in desk or loose text;
  both headers say status only. Unit test added (tests/duties.test.mjs, 'notes are status only').
  tests: 61 pass, 0 fail (beginning, context, digest, duties, keys, policy, state).
  slice1 private-server probe: RESULT pass=true failed=[]; digest.read PASS; pointer.clearedAtCompaction PASS.
  capture: 0 requests with a quote field in a note.
- Point 4 (measured, 31-request slice1 capture, not a 150-step run): 171 desk messages and 154 loose messages
  sit in the 31 captured requests (avg desk 619 chars, avg loose 433 chars). Each request carries an average of
  about 3,400 chars of desk and 2,150 of loose text. The desk says it "replaces the earlier desk", but the wire
  shows earlier desks still in later requests: OPEN fault, not fixed.

Open (not run, not built):
- 2a 550k-token warm conversation on Opus: OPEN
- 2b two conversations at once: OPEN
- 2c book damaged/locked/gone: OPEN
- 2d throwing hook sends request as it was: OPEN
- 2e human writes during a second round: OPEN
- 2f turn ends while helpers work, allowed for tier 1: OPEN
- 2g loop of second rounds impossible (code + 20 ends): OPEN
- 3 free-model refusal live with stand-in; no-price case: OPEN (STATE before: throw not yet proven to stop request)
- 4 dollar figure for 150 steps: OPEN (estimate only: notes add roughly 0.4 USD/day under stated assumptions)
- 5a/5b/5c three cut-corner rules as programs with tests, separate commits: OPEN
- Fix the desk accumulation in 4 before a day-length measure.
