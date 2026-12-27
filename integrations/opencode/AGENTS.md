# Working under the Agnostic Harness

Where a project has `.harness`, `node .harness/h.mjs` knows it: `now` (where the work stands), `pack "<task>"`, `find <name>`, `show <file:lines>`, `work status`, `help`. Ask it before searching broadly.

**Money.** Claude's key is extremely limited. Claude is used for two things only: teaching and quality control (`judge`) and everything that is seen (`artist`). All leading, reading, searching, building, testing and writing runs on DeepSeek.
- Reading many files, logs, long documents, web pages and test output: `scout`. Changing code to a clear brief with a check that proves it: `deepseek`, short tasks `worker`. A goal with several parts: `manager`.
- The work is cheap and good because `judge` teaches the one who does it: at a plan that is hard to undo, at a dead end after two tries, and at the finished result after its own checks passed. One message with everything it needs, answered back and forth in one and the same conversation (sessionID) until it accepts. It never gets raw logs or a question that a file or a run answers. What it teaches is stored with `h learn` and looked up first with `h lessons`, so that no lesson is paid twice.
- `artist` gets a complete brief with the originals named; data, wiring and tests around a picture are done by the others.
- Whoever leads helpers and has a lead of their own doesn't end the turn while helpers work: each end wakes the lead above for an empty report. Run `node ~/.config/opencode/harness/wait.mjs` (timeout 600000; `--all` for all of them) as often as needed; it costs nothing and returns with the next report or message. The turn ends with the result, or with a question only the lead can answer. Tier 1, whom the human talks to, does end its turn.
- `deepseek` thinks at low. When its own check stays red after two tries, a fresh one gets the measured state with the model `deepseek/deepseek-flash#high` (the human has ordered this step). The level of a conversation that is open is never changed: that pays its whole history again.
- Every step costs the whole conversation again. Several looks belong in one command that prints only what matters; never print a whole file to find ten lines.
- `node ~/.config/opencode/harness/spend.mjs` shows what was spent and what is left. Whoever leads looks at it with every report.

**Truth.** Say what was run and what it showed. A test with a stand-in is not a run in the real app; say which one it was.
