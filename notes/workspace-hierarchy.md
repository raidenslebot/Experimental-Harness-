# Workspace-rooted hierarchy and continuity

Established product invariant, restated by the human on 2026-12-26. This is an architecture requirement, not an implemented claim about the current bridge.

## Rules

1. **A workspace is a folder with its own installed `.harness`.** Its `project.json` supplies its own project and Harness identity. Each workspace has its own Tier 1 agent.
2. **A provider process is not the hierarchy.** DSH's session tree or a shared parent process does not merge two workspaces. An agent working on files in another folder does not thereby become an agent of that folder. Working-directory ownership, explicit workspace membership and project identity decide placement.
3. **Tier 1.5 is a deliberate cross-workspace bond.** A lead Tier 1 may lead the Tier 1 of another workspace. The led Tier 1 remains that workspace's own Tier 1 and keeps its local Tier 2/3 hierarchy. The relation is lead → led workspace/Tier 1, with the parent lead retained; it is not “all names from both folders are one flat roster”.
4. **Continuity follows the project, not the provider session.** A workspace keeps its identity and roster through re-arming, new/conversation replacement, folder rename and provider adapter changes. Human authority stays with that workspace; rights do not leak through delegation. A copied/forked conversation is not automatically the lead of the original workspace.
5. **Each provider adapter supplies facts; shared policy owns hierarchy.** Claude Desktop/Code and DSH adapters report observed agents, sessions, working directories and lifecycle state. They must not invent cross-workspace ownership. The shared Harness records explicit bonds and projects them into every UI consistently.
6. **Display names come from the instance itself.** Never hardcode a generic core brand into a tailored workspace's surface. The bridge previously did this in the header and prompt; round 9 changed both to use `project.harness` / `project.name`.

## Existing material found in this checkout

- `.harness/lead/leader.mjs` implements one leader per project conversation/folder for the Claude adapter (`leader.json`), with that authority checked through hooks. It is local workspace leadership, not the cross-workspace Tier 1.5 implementation.
- `.harness/state/briefs/led-contract.md` is a detailed **draft contract** for a Tier 1 leading another project's Tier 1. It names separate per-project register/bond records, words checked as typed in the original workspace, project-ID continuity through folder rename, explicit separation, one-level limit, and rights that never rise. It explicitly describes proposed files and jobs.
- A read-only inventory on round 9 found no implemented `.leads.json` / `.led.json` writer in the active Harness code and no existing register directory at the two checked home locations. The draft must not be reported as shipped functionality. Its handover implementation lives outside the accepted working tree or remains unfinished.
- `.harness/ledger/NOW.md` and `minds.jsonl` preserve the history of named minds including the led-tier-1 researcher. `h roster` now returns the seven actual named minds with their saved characters and local state. It does not yet return Tier 1.5 edges or other workspaces.

## Current bridge boundary after round 9

- The DSH Session-header `Agents` menu shows actual attached DSH agents in the requested session's workspace plus non-banked named minds returned by that workspace's own `h roster`. Those named minds are local to the project invoking the command.
- Round 10: `h roster` now returns a versioned document with `workspace: { name, harness, folder }` from that installation's own `project.json` and folder, alongside `agents`. The names are local to that workspace; the document carries no cross-workspace bond or parent-lead claim.
- The bridge's attached roster is scoped to attached agents sharing the normalized project root. It is not a cross-workspace registry.
- The current composer dock is still the legacy compact text box. The full 3D workspace is deferred for cost, by direct human decision. It must not be built by flattening or inventing this hierarchy.
- The DSH root in this work session had a RimWorld working directory while editing the Agnostic checkout through tools. Its UI must not be treated as an agent owned by the Agnostic workspace merely because it changed files there.

## Required shared projection before a spatial workspace

For each workspace: stable project ID, display name, Harness identity, folder/root, provider adapter and Tier 1 conversation/agent identity with evidence freshness. For each named mind: owning workspace/project ID, local parent/manager/lead, state, identity character, and provenance. For each Tier 1.5 relation: leader project/Tier 1 → led project/Tier 1, direction, since, status and both-side confirmation from authoritative records. Missing or unconfirmed halves must display as unknown/open, never as a complete bond. The spatial UI then groups by workspace and draws cross-workspace leadership only along those explicit edges.
