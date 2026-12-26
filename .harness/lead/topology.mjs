/**
 * topology.mjs - pure projection from normalized, adapter-supplied records
 * into a workspace-rooted Harness hierarchy.
 *
 * No imports, no I/O, no clock. Nothing here reads a path, process, session
 * tree or display name to decide authority.
 *
 * API
 *   projectTopology({ workspaces?, agents?, bonds? }) -> {
 *     workspaces: [{
 *       id, name, harness, folder,
 *       tier1: agent | null,
 *       tiers: { 1: [agent], 2: [agent], 3: [agent] },
 *       unassigned: [agent],
 *       ledBy: workspaceId | null,
 *       leads: [workspaceId]
 *     }],
 *     bonds: [{
 *       id, leaderWorkspaceId, ledWorkspaceId,
 *       leaderConfirms, ledConfirms, since,
 *       status: 'active' | 'pending' | 'invalid',
 *       missing?: ['leader'] | ['led'],          // pending only
 *       reason?: string,                          // invalid only
 *       unknownWorkspaceIds?: [id],               // dangling only
 *       conflictingLeaderIds?: [id]               // conflicting-leaders only
 *     }],
 *     unplaced: [agent-like + { reason: 'unknown-workspace'|'missing-workspace' }],
 *     diagnostics: [{ code, ... }]               // sorted, serializable
 *   }
 *
 * Agent shape in this projection:
 *   { id, workspaceId, tier: 1|2|3|null, name, state, roleSource,
 *     parentId, managerId }
 * Absent strings become null; an absent/unknown state becomes 'unknown'.
 *
 * Placement and authority rules
 * - A workspace's stable `id` is its only identity. `name`, `harness`,
 *   `folder`, a shared provider parent or equal display names never merge
 *   workspaces, move an agent, or create a bond.
 * - An agent belongs to the workspace named by its `workspaceId`. Unknown or
 *   missing membership puts it in `unplaced` and a diagnostic, never into
 *   some nearby workspace. Duplicate ids: the first accepted row wins and
 *   later duplicates are reported.
 * - An agent's `tier` is trusted only when explicitly recorded:
 *     tier 1: roleSource omitted/'recorded'/'root'
 *     tier 2 or 3: roleSource omitted/'recorded' (a provider root, parent,
 *                  guessed or other source never promotes a worker)
 *   Anything else is unassigned. parentId and managerId are carried as local
 *   reporting data only; they never change workspace, tier or authority.
 * - `workspace.tier1` is `{agentId}` / `{sessionId}` or a bare id string.
 *   References match agents in that same workspace only (against agent.id).
 *   A foreign or unresolved reference leaves tier1 null and is reported; it
 *   never picks another workspace's agent. A reference to an agent whose
 *   recorded tier is 2 or 3 is a reported conflict, tier1 null.
 * - With no reference supplied, the sole recorded tier-1 agent of the
 *   workspace becomes tier1. Several recorded tier-1 agents without a
 *   reference are reported ambiguous (tier1 null, all stay in tiers[1]).
 * - The workspace's `tier1` is also the one agent in tiers[1] that received
 *   its place by designation. Every accepted agent is in exactly one of
 *   tiers[1], tiers[2], tiers[3] or unassigned of its own workspace.
 *
 * Bond rules (explicit two-sided Tier 1.5, lead -> led workspace)
 * - Confirmation must be the boolean true. Only one confirmed half is
 *   'pending' and names the missing confirmation half in `missing`; it never
 *   produces an edge, even if the named workspace is unknown or itself.
 *   Neither half confirmed is not a bond: it is omitted and reported as
 *   `bond-unconfirmed`. Malformed ids are reported as invalid bonds.
 * - Both halves confirmed and the workspaces must exist and differ. A
 *   dangling or self bond is 'invalid' and is kept in the returned bonds.
 * - Among usable confirmed candidates, first every candidate whose leader is
 *   itself the led workspace of a candidate is invalid (`leader-is-led`).
 *   This refuses chains and every cycle. Then, among the survivors, every
 *   candidate whose led workspace has more than one distinct leader is
 *   invalid (`conflicting-leaders`); all of them are invalidated, with no
 *   arbitrary winner. Invalidated candidates do not revive. The remaining
 *   active bonds are the only source of `leads` and `ledBy`; there is no
 *   transitive inference. One leader may lead several workspaces and the
 *   same pair may be confirmed by more than one bond record (the edge is
 *   listed once).
 */

const ALLOWED_STATES = new Set(['working', 'primed', 'summoned', 'idle', 'running', 'unknown']);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function read(object, key) {
  try {
    return object[key];
  } catch {
    return undefined;
  }
}

function cleanString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeSince(value) {
  if (typeof value === 'string') return cleanString(value);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function publicAgent(agent, tier) {
  return {
    id: agent.id,
    workspaceId: agent.workspaceId,
    tier,
    name: agent.name,
    state: agent.state,
    roleSource: agent.roleSource,
    parentId: agent.parentId,
    managerId: agent.managerId,
  };
}

function readCollection(input, field, diagnostics) {
  if (input === undefined || input === null) return [];
  let value;
  try {
    value = input[field];
  } catch {
    diagnostics.push({ code: 'unreadable-input', field });
    return [];
  }
  if (value === undefined || value === null) return [];
  let isArray = false;
  try {
    isArray = Array.isArray(value);
  } catch {
    isArray = false;
  }
  if (!isArray) {
    diagnostics.push({ code: 'invalid-collection', field });
    return [];
  }
  try {
    return Array.from(value);
  } catch {
    diagnostics.push({ code: 'unreadable-collection', field });
    return [];
  }
}

/**
 * Project normalized adapter records into workspace-rooted hierarchy.
 * Pure: the input is only read, never modified; bad rows are ignored and
 * reported, never thrown. Safe on null/undefined input (empty projection).
 *
 * @param {{workspaces?: unknown[], agents?: unknown[], bonds?: unknown[]}} [input]
 * @returns {{workspaces: object[], bonds: object[], unplaced: object[], diagnostics: object[]}}
 */
export function projectTopology(input) {
  const diagnostics = [];

  let topIsRecord = false;
  try {
    topIsRecord = isRecord(input);
  } catch {
    topIsRecord = false;
  }
  if (input !== undefined && input !== null && !topIsRecord) {
    diagnostics.push({ code: 'invalid-input' });
  }

  const rawWorkspaces = readCollection(input, 'workspaces', diagnostics);
  const rawAgents = readCollection(input, 'agents', diagnostics);
  const rawBonds = readCollection(input, 'bonds', diagnostics);

  // ---- workspaces ---------------------------------------------------------
  const workspaceById = new Map();
  for (let index = 0; index < rawWorkspaces.length; index += 1) {
    try {
      const row = rawWorkspaces[index];
      if (!isRecord(row)) {
        diagnostics.push({ code: 'invalid-workspace-row', index });
        continue;
      }
      const id = cleanString(read(row, 'id'));
      if (!id) {
        diagnostics.push({ code: 'workspace-missing-id', index });
        continue;
      }
      if (workspaceById.has(id)) {
        diagnostics.push({ code: 'duplicate-workspace', workspaceId: id, index });
        continue;
      }

      let tier1Ref = null;
      const rawTier1 = read(row, 'tier1');
      if (rawTier1 !== undefined && rawTier1 !== null) {
        if (typeof rawTier1 === 'string') {
          const agentId = cleanString(rawTier1);
          if (agentId) tier1Ref = { agentId, sessionId: null };
          else diagnostics.push({ code: 'invalid-tier1-reference', workspaceId: id });
        } else if (isRecord(rawTier1)) {
          const agentId = cleanString(read(rawTier1, 'agentId'));
          const sessionId = cleanString(read(rawTier1, 'sessionId'));
          if (agentId || sessionId) tier1Ref = { agentId, sessionId };
          else diagnostics.push({ code: 'invalid-tier1-reference', workspaceId: id });
        } else {
          diagnostics.push({ code: 'invalid-tier1-reference', workspaceId: id });
        }
      }

      workspaceById.set(id, {
        id,
        name: cleanString(read(row, 'name')),
        harness: cleanString(read(row, 'harness')),
        folder: cleanString(read(row, 'folder')),
        tier1Ref,
      });
    } catch {
      diagnostics.push({ code: 'unreadable-workspace-row', index });
    }
  }

  // ---- agents -------------------------------------------------------------
  const agentById = new Map();
  const seenAgentIds = new Set();
  const unplaced = [];
  const agentsByWorkspace = new Map();

  for (let index = 0; index < rawAgents.length; index += 1) {
    try {
      const row = rawAgents[index];
      if (!isRecord(row)) {
        diagnostics.push({ code: 'invalid-agent-row', index });
        continue;
      }
      const id = cleanString(read(row, 'id'));
      if (!id) {
        diagnostics.push({ code: 'agent-missing-id', index });
        continue;
      }
      if (seenAgentIds.has(id)) {
        diagnostics.push({ code: 'duplicate-agent', agentId: id, index });
        continue;
      }
      seenAgentIds.add(id);

      const workspaceId = cleanString(read(row, 'workspaceId'));
      const rawTier = read(row, 'tier');
      const rawRoleSource = read(row, 'roleSource');

      let roleSource = null;
      let sourceKind = 'absent';
      if (typeof rawRoleSource === 'string') {
        const source = rawRoleSource.trim();
        if (source.length > 0) {
          roleSource = source;
          sourceKind = source === 'recorded' || source === 'root' ? source : 'other';
        }
      } else if (rawRoleSource !== undefined && rawRoleSource !== null) {
        sourceKind = 'invalid';
      }

      let recordedTier = null;
      if (rawTier === 1 || rawTier === 2 || rawTier === 3) {
        const trusted = rawTier === 1
          ? sourceKind === 'absent' || sourceKind === 'recorded' || sourceKind === 'root'
          : sourceKind === 'absent' || sourceKind === 'recorded';
        if (trusted) {
          recordedTier = rawTier;
        } else {
          diagnostics.push({
            code: 'untrusted-role-source',
            agentId: id,
            tier: rawTier,
            roleSource: sourceKind === 'invalid' ? null : roleSource,
          });
        }
      } else if (rawTier !== undefined && rawTier !== null) {
        diagnostics.push({ code: 'invalid-agent-tier', agentId: id });
      }

      const rawState = read(row, 'state');
      const stateText = typeof rawState === 'string' ? rawState.trim() : '';
      const state = ALLOWED_STATES.has(stateText) ? stateText : 'unknown';

      const agent = {
        id,
        workspaceId,
        recordedTier,
        name: cleanString(read(row, 'name')),
        state,
        roleSource,
        parentId: cleanString(read(row, 'parentId')),
        managerId: cleanString(read(row, 'managerId')),
      };

      if (!workspaceId || !workspaceById.has(workspaceId)) {
        const reason = workspaceId ? 'unknown-workspace' : 'missing-workspace';
        unplaced.push({ ...publicAgent(agent, recordedTier), reason });
        diagnostics.push({
          code: workspaceId ? 'agent-unknown-workspace' : 'agent-missing-workspace',
          agentId: id,
          workspaceId,
        });
        continue;
      }

      agentById.set(id, agent);
      let list = agentsByWorkspace.get(workspaceId);
      if (!list) {
        list = [];
        agentsByWorkspace.set(workspaceId, list);
      }
      list.push(agent);
    } catch {
      diagnostics.push({ code: 'unreadable-agent-row', index });
    }
  }

  unplaced.sort((a, b) => compareStrings(a.id, b.id));

  // ---- workspace projection and local Tier 1 ------------------------------
  const workspaceIdsSorted = [...workspaceById.keys()].sort(compareStrings);
  const projectedById = new Map();
  const allPlacedAgents = [...agentById.values()];

  for (const wsId of workspaceIdsSorted) {
    const ws = workspaceById.get(wsId);
    const members = (agentsByWorkspace.get(wsId) || [])
      .slice()
      .sort((a, b) => compareStrings(a.id, b.id));

    let primary = null;
    if (ws.tier1Ref) {
      const { agentId, sessionId } = ws.tier1Ref;
      const matches = (agent) =>
        (agentId !== null && agent.id === agentId) ||
        (sessionId !== null && agent.id === sessionId);
      const local = members.filter(matches);

      if (local.length === 1) {
        primary = local[0];
      } else if (local.length > 1) {
        diagnostics.push({
          code: 'ambiguous-tier1',
          workspaceId: wsId,
          agentIds: local.map((agent) => agent.id),
        });
      } else {
        const foreign = allPlacedAgents.filter(
          (agent) => agent.workspaceId !== wsId && matches(agent),
        );
        if (foreign.length > 0) {
          diagnostics.push({
            code: 'tier1-foreign',
            workspaceId: wsId,
            referencedId: agentId ?? sessionId,
            ownerWorkspaceIds: [...new Set(foreign.map((agent) => agent.workspaceId))].sort(compareStrings),
          });
        } else {
          diagnostics.push({
            code: 'tier1-unresolved',
            workspaceId: wsId,
            referencedId: agentId ?? sessionId,
          });
        }
      }

      if (primary && (primary.recordedTier === 2 || primary.recordedTier === 3)) {
        diagnostics.push({
          code: 'tier1-conflict',
          workspaceId: wsId,
          agentId: primary.id,
          recordedTier: primary.recordedTier,
        });
        primary = null;
      }
    } else {
      const recordedRoots = members.filter((agent) => agent.recordedTier === 1);
      if (recordedRoots.length === 1) {
        primary = recordedRoots[0];
      } else if (recordedRoots.length > 1) {
        diagnostics.push({
          code: 'ambiguous-tier1',
          workspaceId: wsId,
          agentIds: recordedRoots.map((agent) => agent.id),
        });
      }
    }

    const buckets = { 1: [], 2: [], 3: [] };
    const unassigned = [];
    for (const agent of members) {
      const tier = agent === primary ? 1 : agent.recordedTier;
      const projectedAgent = publicAgent(agent, tier);
      if (tier === 1 || tier === 2 || tier === 3) buckets[tier].push(projectedAgent);
      else unassigned.push(projectedAgent);
    }

    const tier1Out = primary
      ? buckets[1].find((agent) => agent.id === primary.id) || null
      : null;

    projectedById.set(wsId, {
      id: ws.id,
      name: ws.name,
      harness: ws.harness,
      folder: ws.folder,
      tier1: tier1Out,
      tiers: buckets,
      unassigned,
      ledBy: null,
      leads: [],
    });
  }

  // ---- bonds --------------------------------------------------------------
  const bondRows = [];
  const seenBondIds = new Set();

  for (let index = 0; index < rawBonds.length; index += 1) {
    try {
      const row = rawBonds[index];
      if (!isRecord(row)) {
        diagnostics.push({ code: 'invalid-bond-row', index });
        continue;
      }
      const id = cleanString(read(row, 'id'));
      if (!id) {
        diagnostics.push({ code: 'bond-missing-id', index });
        continue;
      }
      if (seenBondIds.has(id)) {
        diagnostics.push({ code: 'duplicate-bond-id', bondId: id, index });
        continue;
      }
      seenBondIds.add(id);

      const leaderWorkspaceId = cleanString(read(row, 'leaderWorkspaceId'));
      const ledWorkspaceId = cleanString(read(row, 'ledWorkspaceId'));
      const rawLeaderConfirms = read(row, 'leaderConfirms');
      const rawLedConfirms = read(row, 'ledConfirms');
      const leaderConfirms = rawLeaderConfirms === true;
      const ledConfirms = rawLedConfirms === true;
      if (rawLeaderConfirms !== undefined && typeof rawLeaderConfirms !== 'boolean') {
        diagnostics.push({ code: 'bond-nonboolean-confirmation', bondId: id, side: 'leader' });
      }
      if (rawLedConfirms !== undefined && typeof rawLedConfirms !== 'boolean') {
        diagnostics.push({ code: 'bond-nonboolean-confirmation', bondId: id, side: 'led' });
      }
      const since = normalizeSince(read(row, 'since'));
      const malformed = leaderWorkspaceId === null || ledWorkspaceId === null;

      if (!leaderConfirms && !ledConfirms) {
        diagnostics.push({
          code: 'bond-unconfirmed',
          bondId: id,
          ...(malformed ? { issue: 'malformed-workspace-reference' } : {}),
        });
        continue;
      }

      bondRows.push({
        id,
        leaderWorkspaceId,
        ledWorkspaceId,
        leaderConfirms,
        ledConfirms,
        since,
        malformed,
        status: 'row',
        reason: null,
        missing: null,
        unknownWorkspaceIds: null,
        conflictingLeaderIds: null,
      });
    } catch {
      diagnostics.push({ code: 'unreadable-bond-row', index });
    }
  }

  // Structural validation and pending/open halves first.
  const candidates = [];
  for (const bond of bondRows) {
    if (bond.malformed) {
      bond.status = 'invalid';
      bond.reason = 'malformed-workspace-reference';
      continue;
    }
    if (bond.leaderConfirms !== bond.ledConfirms) {
      bond.status = 'pending';
      bond.missing = [bond.leaderConfirms ? 'led' : 'leader'];
      continue;
    }
    // Both halves confirmed here.
    const unknownWorkspaceIds = [];
    if (!projectedById.has(bond.leaderWorkspaceId)) {
      unknownWorkspaceIds.push(bond.leaderWorkspaceId);
    }
    if (!projectedById.has(bond.ledWorkspaceId) && !unknownWorkspaceIds.includes(bond.ledWorkspaceId)) {
      unknownWorkspaceIds.push(bond.ledWorkspaceId);
    }
    if (unknownWorkspaceIds.length > 0) {
      bond.status = 'invalid';
      bond.reason = 'dangling-workspace';
      bond.unknownWorkspaceIds = unknownWorkspaceIds.sort(compareStrings);
      continue;
    }
    if (bond.leaderWorkspaceId === bond.ledWorkspaceId) {
      bond.status = 'invalid';
      bond.reason = 'self-bond';
      continue;
    }
    bond.status = 'candidate';
    candidates.push(bond);
  }

  // One-level rule: a leader may not itself be led by a candidate bond.
  // This refuses chains (the deeper link) and every cycle (all links).
  const ledAmongCandidates = new Set(candidates.map((bond) => bond.ledWorkspaceId));
  const tentative = [];
  for (const bond of candidates) {
    if (ledAmongCandidates.has(bond.leaderWorkspaceId)) {
      bond.status = 'invalid';
      bond.reason = 'leader-is-led';
    } else {
      bond.status = 'tentative';
      tentative.push(bond);
    }
  }

  // At most one distinct leader per led workspace among the survivors.
  const tentativeByLed = new Map();
  for (const bond of tentative) {
    let group = tentativeByLed.get(bond.ledWorkspaceId);
    if (!group) {
      group = [];
      tentativeByLed.set(bond.ledWorkspaceId, group);
    }
    group.push(bond);
  }
  for (const group of tentativeByLed.values()) {
    const conflictingLeaderIds = [...new Set(group.map((bond) => bond.leaderWorkspaceId))].sort(compareStrings);
    if (conflictingLeaderIds.length > 1) {
      for (const bond of group) {
        bond.status = 'invalid';
        bond.reason = 'conflicting-leaders';
        bond.conflictingLeaderIds = conflictingLeaderIds;
      }
    } else {
      for (const bond of group) bond.status = 'active';
    }
  }

  // Direct edges only, from active bonds only.
  for (const bond of bondRows) {
    if (bond.status !== 'active') continue;
    const leader = projectedById.get(bond.leaderWorkspaceId);
    const led = projectedById.get(bond.ledWorkspaceId);
    if (!leader.leads.includes(bond.ledWorkspaceId)) leader.leads.push(bond.ledWorkspaceId);
    led.ledBy = bond.leaderWorkspaceId;
  }
  for (const workspace of projectedById.values()) workspace.leads.sort(compareStrings);

  const bonds = [];
  for (const bond of bondRows) {
    if (bond.status === 'pending') {
      bonds.push({
        id: bond.id,
        leaderWorkspaceId: bond.leaderWorkspaceId,
        ledWorkspaceId: bond.ledWorkspaceId,
        status: 'pending',
        leaderConfirms: bond.leaderConfirms,
        ledConfirms: bond.ledConfirms,
        since: bond.since,
        missing: bond.missing,
      });
    } else if (bond.status === 'invalid') {
      const entry = {
        id: bond.id,
        leaderWorkspaceId: bond.leaderWorkspaceId,
        ledWorkspaceId: bond.ledWorkspaceId,
        status: 'invalid',
        leaderConfirms: bond.leaderConfirms,
        ledConfirms: bond.ledConfirms,
        since: bond.since,
        reason: bond.reason,
      };
      if (bond.unknownWorkspaceIds) entry.unknownWorkspaceIds = bond.unknownWorkspaceIds;
      if (bond.conflictingLeaderIds) entry.conflictingLeaderIds = bond.conflictingLeaderIds;
      bonds.push(entry);
      diagnostics.push({ code: 'bond-invalid', bondId: bond.id, reason: bond.reason });
    } else if (bond.status === 'active') {
      bonds.push({
        id: bond.id,
        leaderWorkspaceId: bond.leaderWorkspaceId,
        ledWorkspaceId: bond.ledWorkspaceId,
        status: 'active',
        leaderConfirms: true,
        ledConfirms: true,
        since: bond.since,
      });
    }
  }
  bonds.sort((a, b) => compareStrings(a.id, b.id));

  diagnostics.sort(
    (a, b) => compareStrings(a.code, b.code) || compareStrings(JSON.stringify(a), JSON.stringify(b)),
  );

  return {
    workspaces: workspaceIdsSorted.map((id) => projectedById.get(id)),
    bonds,
    unplaced,
    diagnostics,
  };
}
