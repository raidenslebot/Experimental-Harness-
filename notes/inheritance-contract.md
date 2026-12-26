# Bidirectional inheritance between the parent and every child

Human requirement, 2026-12-26: the Agnostic Harness must automatically receive every generally reusable capability developed by any child; every child must automatically receive accepted parent improvements and missing general capabilities. Manual copying or remembering to run a command is not sufficient. This is a required capability, not a claim that the current `sync` command already provides it.

## Directions

### Child → parent (promotion)

1. Detect a child improvement through real repository changes, accepted lessons, experiment results or adapter reports.
2. Classify it. General kernel/policy/provider-adapter capability is a promotion candidate. Project-specific rules, branding, records, credentials, game/mod content and private words stay in the child.
3. Extract a general patch/lesson with provenance (source workspace, commit/version, evidence, tests). Remove identifying/private terms; never promote transcripts or raw records.
4. Validate in the Agnostic parent using its own gate: applicable tests, lint, compatibility and measured value. A child's acceptance is evidence, not automatic parent acceptance.
5. Accepted parent improvement gets a version. Rejected or project-specific items stay local with the reason recorded; the child should not silently keep trying to promote them.
6. Propagate the accepted parent version to every maintained child whose declared version is older.

### Parent → child (inheritance)

1. Each child records its parent/upstream identity and the accepted parent version it last reconciled.
2. At a safe boundary—startup, update check or explicit adapter health check—compare versions/capabilities automatically. Network checks must be bounded, cached and never block model work indefinitely.
3. Missing generally applicable accepted files/capabilities are installed from the parent/repository through the supported adapter. A newly installed child should obtain the current accepted base automatically.
4. Preserve the child's identity (`project.json`), declared adapter/private surface, local values, local lessons and state. General files are overwritten only with validated accepted versions; tailored subclasses remain intact.
5. Run the child's applicable verification after update. Record applied version and results. Failure rolls back to last healthy version and reports plainly; it never leaves a half-updated Harness.
6. Protected/gate files follow the parent's acceptance gate, not an unverified child write. A capability the child genuinely cannot run is reported as unsupported, not left silently missing.

## Current assets and gap

- `.harness/grow/sync.mjs` already computes shared-file differences, supports promotion/pull/merge through git and accepted commits, and `.harness/shared.json` defines shared/private/guarded surfaces. `.harness/prove/lessons.mjs` has lesson carry/privacy helpers. These are valuable foundations.
- Existing `h sync` is invoked manually and its shared-file rules are repository/path oriented. Broad `**` sharing is not by itself a capability-level classifier; there is no measured automatic two-way reconciliation loop for DSH and website instances yet.
- Need automatic triggers, parent-version identity per child, capability manifest, privacy classification, rollback and end-to-end tests for both directions. Do not report manual sync as fulfilling this requirement until those are verified.

## Acceptance test

Use disposable parent and two child workspaces with different identities/adapters. Prove:

1. a general fix made in child A is promoted to the parent only after its gate passes, then automatically reaches child B without losing B's identity;
2. a project-private change in A is not promoted and remains local;
3. an accepted parent improvement reaches an older child and updates its recorded version;
4. failed validation leaves the child on its last healthy version; interrupted update recovers safely;
5. a missing parent capability is installed or explicitly reported unsupported;
6. the same flow works through both Claude and DSH adapters without either provider's internal format becoming the shared policy.
