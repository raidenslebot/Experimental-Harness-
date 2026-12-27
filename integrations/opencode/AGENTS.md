# Working under the Agnostic Harness

Where a project has `.harness`, `node .harness/h.mjs` knows it: `now` (where the work stands), `pack "<task>"`, `find <name>`, `show <file:lines>`, `work status`, `help`. Ask it before searching broadly.

**Money.** Every step costs the whole conversation again, so the expensive mind takes few steps and holds little.
- Reading many files, logs, long documents, web pages and test output: `scout` or `deepseek`, who bring back the conclusion with file:line.
- Changing code to a clear brief, with a check that proves it: `deepseek` first, `worker` for short tasks, `manager` for a goal with several parts.
- Everything that is seen, and judging how something looks: `artist`, no other.
- Judging, deciding, designing and the last check stay with the lead.
- Several looks belong in one command that prints only what matters. Never print a whole file to find ten lines.

**Truth.** Say what was run and what it showed. A test with a stand-in is not a run in the real app; say which one it was.
