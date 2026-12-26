import test from 'node:test';
import assert from 'node:assert/strict';

import { projectTopology } from '../lead/topology.mjs';

// Every fixture below is invented for this test file. No id, name, folder or
// "agent" here describes a real person, workspace, session or provider.

function ws(id, extra = {}) {
  return {
    id,
    name: `SYNTHETIC display ${id}`,
    harness: `SYNTHETIC harness ${id}`,
    folder: `/synthetic/folders/${id}`,
    ...extra,
  };
}

function agent(id, workspaceId, extra = {}) {
  return { id, workspaceId, name: `SYNTHETIC agent ${id}`, state: 'idle', ...extra };
}

function bond(id, leaderWorkspaceId, ledWorkspaceId, leaderConfirms, ledConfirms, extra = {}) {
  return { id, leaderWorkspaceId, ledWorkspaceId, leaderConfirms, ledConfirms, ...extra };
}

function byId(projection, id) {
  return projection.workspaces.find((workspace) => workspace.id === id);
}

function count(projection, code) {
  return projection.diagnostics.filter((diagnostic) => diagnostic.code === code).length;
}

function root(workspaceId) {
  return agent(`fixture:root-${workspaceId}`, workspaceId, {
    tier: 1,
    roleSource: 'recorded',
    name: `SYNTHETIC Tier 1 of ${workspaceId}`,
  });
}

function computedTopologyInput() {
  return {
    workspaces: [
      ws('fixture:site-a', { name: 'SYNTHETIC Site A (not real)', folder: '/synthetic/a' }),
      ws('fixture:site-b', { name: 'SYNTHETIC Site B (not real)', folder: '/synthetic/b' }),
      ws('fixture:site-c', { name: 'SYNTHETIC Site C (not real)', folder: '/synthetic/c' }),
    ],
    agents: [
      agent('fixture:worker-z-deep', 'fixture:site-a', { tier: 3, roleSource: 'recorded', state: 'working' }),
      agent('fixture:worker-b-loose', 'fixture:site-b', { name: 'SYNTHETIC unassigned worker', state: 'primed' }),
      agent('fixture:root-a', 'fixture:site-a', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:root-c', 'fixture:site-c', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:worker-a-mid', 'fixture:site-a', { tier: 2, roleSource: 'recorded', state: 'running' }),
      agent('fixture:root-b', 'fixture:site-b', { tier: 1, roleSource: 'recorded' }),
    ],
    bonds: [
      bond('fixture:bond-cb', 'fixture:site-c', 'fixture:site-b', true, true, { since: 2 }),
      bond('fixture:bond-bb-self', 'fixture:site-b', 'fixture:site-b', true, true),
      bond('fixture:bond-ab-open', 'fixture:site-a', 'fixture:site-b', true, false),
      bond('fixture:bond-ca', 'fixture:site-c', 'fixture:site-a', true, true, { since: '2026-12-26T00:00:00Z' }),
    ],
  };
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

test('two workspaces keep their own Harness identity and their own Tier 1, never merged', () => {
  const projection = projectTopology({
    workspaces: [
      ws('fixture:alpha', { name: 'SYNTHETIC Alpha Lab', harness: 'Alpha Harness Label' }),
      ws('fixture:beta', { name: 'SYNTHETIC Beta Lab', harness: 'Beta Harness Label' }),
    ],
    agents: [
      agent('fixture:root-alpha', 'fixture:alpha', { tier: 1, roleSource: 'recorded', name: 'SYNTHETIC Root Alpha' }),
      agent('fixture:root-beta', 'fixture:beta', { tier: 1, roleSource: 'recorded', name: 'SYNTHETIC Root Beta' }),
      agent('fixture:worker-alpha', 'fixture:alpha', { tier: 3, roleSource: 'recorded' }),
    ],
    bonds: [],
  });

  assert.equal(projection.workspaces.length, 2);
  const alpha = byId(projection, 'fixture:alpha');
  const beta = byId(projection, 'fixture:beta');

  assert.equal(alpha.harness, 'Alpha Harness Label');
  assert.equal(beta.harness, 'Beta Harness Label');
  assert.equal(alpha.tier1.id, 'fixture:root-alpha');
  assert.equal(beta.tier1.id, 'fixture:root-beta');
  assert.deepEqual(alpha.tiers[1].map((a) => a.id), ['fixture:root-alpha']);
  assert.deepEqual(beta.tiers[1].map((a) => a.id), ['fixture:root-beta']);
  assert.deepEqual(alpha.tiers[2], []);
  assert.deepEqual(beta.tiers[2], []);
  assert.deepEqual(beta.tiers[3], []);
  assert.deepEqual(alpha.tiers[3].map((a) => a.id), ['fixture:worker-alpha']);
  assert.ok(alpha.tiers[1].every((a) => a.workspaceId === 'fixture:alpha'));
  assert.ok(beta.tiers[1].every((a) => a.workspaceId === 'fixture:beta'));
  assert.ok(alpha.tiers[3].every((a) => a.workspaceId === 'fixture:alpha'));
  assert.deepEqual(alpha.tiers[1].map((a) => a.id).concat(alpha.tiers[2].map((a) => a.id), alpha.tiers[3].map((a) => a.id), alpha.unassigned.map((a) => a.id)).includes('fixture:root-beta'), false);
  assert.equal(alpha.ledBy, null);
  assert.equal(beta.ledBy, null);
  assert.deepEqual(alpha.leads, []);
  assert.deepEqual(beta.leads, []);
  assert.deepEqual(projection.bonds, []);
  assert.deepEqual(projection.unplaced, []);
  assert.deepEqual(projection.diagnostics, []);
});

test('recorded Tier 3 is trusted; absent, malformed and untrusted tiers stay unassigned', () => {
  const agents = [
    agent('fixture:a-root', 'fixture:alpha', { tier: 1, roleSource: 'recorded' }),
    agent('fixture:a-t2', 'fixture:alpha', { tier: 2, roleSource: 'recorded' }),
    agent('fixture:a-t3', 'fixture:alpha', {
      tier: 3,
      roleSource: 'recorded',
      name: 'SYNTHETIC Named Worker Three',
      parentId: 'fixture:a-t2',
      managerId: 'fixture:a-t2',
    }),
    agent('fixture:a-no-tier', 'fixture:alpha', { name: 'SYNTHETIC Unassigned No Tier' }),
    agent('fixture:a-null-tier', 'fixture:alpha', { tier: null, roleSource: 'recorded' }),
    agent('fixture:a-string-tier', 'fixture:alpha', { tier: '3', roleSource: 'recorded' }),
    agent('fixture:a-four', 'fixture:alpha', { tier: 4, roleSource: 'recorded' }),
    agent('fixture:a-provider', 'fixture:alpha', {
      tier: 2,
      roleSource: 'provider-parent',
      parentId: 'fixture:a-root',
    }),
    agent('fixture:a-root-claim', 'fixture:alpha', { tier: 3, roleSource: 'root' }),
  ];

  const projection = projectTopology({ workspaces: [ws('fixture:alpha')], agents, bonds: [] });
  assert.equal(projection.workspaces.length, 1);
  const alpha = byId(projection, 'fixture:alpha');

  assert.equal(alpha.tier1.id, 'fixture:a-root');
  assert.deepEqual(alpha.tiers[1].map((a) => a.id), ['fixture:a-root']);
  assert.deepEqual(alpha.tiers[2].map((a) => a.id), ['fixture:a-t2']);
  assert.deepEqual(alpha.tiers[3].map((a) => a.id), ['fixture:a-t3']);

  const named = alpha.tiers[3][0];
  assert.equal(named.name, 'SYNTHETIC Named Worker Three');
  assert.equal(named.tier, 3);
  assert.equal(named.roleSource, 'recorded');
  assert.equal(named.workspaceId, 'fixture:alpha');
  assert.equal(named.parentId, 'fixture:a-t2');
  assert.equal(named.managerId, 'fixture:a-t2');

  assert.deepEqual(alpha.unassigned.map((a) => a.id), [
    'fixture:a-four',
    'fixture:a-no-tier',
    'fixture:a-null-tier',
    'fixture:a-provider',
    'fixture:a-root-claim',
    'fixture:a-string-tier',
  ]);
  assert.ok(alpha.unassigned.every((a) => a.tier === null));
  assert.equal(count(projection, 'invalid-agent-tier'), 2);
  assert.equal(count(projection, 'untrusted-role-source'), 2);
  assert.equal(projection.diagnostics.length, 4);

  const placed = [
    ...alpha.tiers[1], ...alpha.tiers[2], ...alpha.tiers[3], ...alpha.unassigned,
  ].map((a) => a.id).sort();
  assert.deepEqual(placed, agents.map((a) => a.id).sort());
  assert.equal(placed.length, new Set(placed).size);
});

test('DSH-like parent and manager links neither promote authority nor move an agent', () => {
  const projection = projectTopology({
    workspaces: [ws('fixture:alpha'), ws('fixture:beta')],
    agents: [
      agent('fixture:root-alpha', 'fixture:alpha', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:root-beta', 'fixture:beta', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:manager-beta', 'fixture:beta', { tier: 2, roleSource: 'recorded' }),
      agent('fixture:loose-alpha', 'fixture:alpha', {
        name: 'SYNTHETIC Unassigned Worker Under A Foreign Root',
        state: 'working',
        parentId: 'fixture:root-beta',
        managerId: 'fixture:manager-beta',
      }),
      agent('fixture:worker-alpha', 'fixture:alpha', {
        tier: 3,
        roleSource: 'recorded',
        parentId: 'fixture:root-beta',
        managerId: 'fixture:manager-beta',
      }),
    ],
    bonds: [],
  });

  const alpha = byId(projection, 'fixture:alpha');
  const beta = byId(projection, 'fixture:beta');

  assert.equal(alpha.tier1.id, 'fixture:root-alpha');
  assert.equal(beta.tier1.id, 'fixture:root-beta');
  assert.deepEqual(alpha.unassigned.map((a) => a.id), ['fixture:loose-alpha']);
  assert.deepEqual(beta.unassigned, []);
  assert.deepEqual(alpha.tiers[3].map((a) => a.id), ['fixture:worker-alpha']);
  assert.deepEqual(beta.tiers[2].map((a) => a.id), ['fixture:manager-beta']);

  const loose = alpha.unassigned[0];
  assert.equal(loose.tier, null);
  assert.equal(loose.parentId, 'fixture:root-beta');
  assert.equal(loose.managerId, 'fixture:manager-beta');
  assert.equal(loose.workspaceId, 'fixture:alpha');
  assert.equal(alpha.tiers[3][0].workspaceId, 'fixture:alpha');

  assert.deepEqual(projection.bonds, []);
  assert.deepEqual(alpha.leads, []);
  assert.deepEqual(beta.leads, []);
  assert.equal(alpha.ledBy, null);
  assert.equal(beta.ledBy, null);
  assert.deepEqual(projection.diagnostics, []);
});

test('a Tier 1 reference naming another workspace\'s root is refused, not followed', () => {
  const projection = projectTopology({
    workspaces: [
      ws('fixture:alpha'),
      ws('fixture:beta', { tier1: { agentId: 'fixture:root-alpha' } }),
    ],
    agents: [
      agent('fixture:root-alpha', 'fixture:alpha', { tier: 1, roleSource: 'recorded', name: 'SYNTHETIC Root Alpha' }),
      agent('fixture:worker-beta', 'fixture:beta', { tier: 3, roleSource: 'recorded' }),
    ],
    bonds: [],
  });

  const alpha = byId(projection, 'fixture:alpha');
  const beta = byId(projection, 'fixture:beta');
  assert.equal(alpha.tier1.id, 'fixture:root-alpha');
  assert.deepEqual(alpha.tiers[1].map((a) => a.id), ['fixture:root-alpha']);
  assert.equal(beta.tier1, null);
  assert.deepEqual(beta.tiers[1], []);
  assert.deepEqual(beta.tiers[2], []);
  assert.deepEqual(beta.tiers[3].map((a) => a.id), ['fixture:worker-beta']);
  assert.deepEqual(beta.unassigned, []);
  assert.equal(count(projection, 'tier1-foreign'), 1);
  const foreign = projection.diagnostics.find((d) => d.code === 'tier1-foreign');
  assert.equal(foreign.workspaceId, 'fixture:beta');
  assert.equal(foreign.referencedId, 'fixture:root-alpha');
  assert.deepEqual(foreign.ownerWorkspaceIds, ['fixture:alpha']);
});

test('Tier 1 references accept agentId, sessionId and string shorthand, conservatively', () => {
  const projection = projectTopology({
    workspaces: [
      ws('fixture:agentid-ws', { tier1: { agentId: 'fixture:agentid-root' } }),
      ws('fixture:sess-ws', { tier1: { sessionId: 'fixture:sess-agent' } }),
      ws('fixture:str-ws', { tier1: 'fixture:str-agent' }),
      ws('fixture:conflict-ws', { tier1: { agentId: 'fixture:conflict-worker' } }),
      ws('fixture:stale-ws', { tier1: { agentId: 'fixture:stale-ghost' } }),
      ws('fixture:ambiguous-ws'),
      ws('fixture:badref-ws', { tier1: ['not', 'a', 'reference'] }),
    ],
    agents: [
      agent('fixture:agentid-root', 'fixture:agentid-ws'),
      agent('fixture:sess-agent', 'fixture:sess-ws'),
      agent('fixture:str-agent', 'fixture:str-ws'),
      agent('fixture:conflict-worker', 'fixture:conflict-ws', { tier: 2, roleSource: 'recorded' }),
      agent('fixture:stale-root', 'fixture:stale-ws', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:amb-one', 'fixture:ambiguous-ws', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:amb-two', 'fixture:ambiguous-ws', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:badref-root', 'fixture:badref-ws', { tier: 1, roleSource: 'recorded' }),
    ],
    bonds: [],
  });

  assert.equal(byId(projection, 'fixture:agentid-ws').tier1.id, 'fixture:agentid-root');
  assert.equal(byId(projection, 'fixture:agentid-ws').tier1.tier, 1);
  assert.equal(byId(projection, 'fixture:sess-ws').tier1.id, 'fixture:sess-agent');
  assert.equal(byId(projection, 'fixture:sess-ws').tier1.tier, 1);
  assert.equal(byId(projection, 'fixture:str-ws').tier1.id, 'fixture:str-agent');
  assert.equal(byId(projection, 'fixture:str-ws').tier1.tier, 1);

  const conflict = byId(projection, 'fixture:conflict-ws');
  assert.equal(conflict.tier1, null);
  assert.deepEqual(conflict.tiers[2].map((a) => a.id), ['fixture:conflict-worker']);
  assert.deepEqual(conflict.tiers[1], []);

  const stale = byId(projection, 'fixture:stale-ws');
  assert.equal(stale.tier1, null);
  assert.deepEqual(stale.tiers[1].map((a) => a.id), ['fixture:stale-root']);

  const ambiguous = byId(projection, 'fixture:ambiguous-ws');
  assert.equal(ambiguous.tier1, null);
  assert.deepEqual(ambiguous.tiers[1].map((a) => a.id), ['fixture:amb-one', 'fixture:amb-two']);

  const badref = byId(projection, 'fixture:badref-ws');
  assert.equal(badref.tier1.id, 'fixture:badref-root');
  assert.equal(count(projection, 'invalid-tier1-reference'), 1);
  assert.equal(count(projection, 'tier1-conflict'), 1);
  assert.equal(count(projection, 'tier1-unresolved'), 1);
  assert.equal(count(projection, 'ambiguous-tier1'), 1);
});

test('stable project ids survive display-name and folder changes; equal display labels never merge projects', () => {
  const agents = [
    agent('fixture:stable-root', 'fixture:stable', { tier: 1, roleSource: 'recorded' }),
    agent('fixture:stable-worker', 'fixture:stable', { tier: 3, roleSource: 'recorded' }),
  ];
  const before = projectTopology({
    workspaces: [{
      id: 'fixture:stable',
      name: 'SYNTHETIC Old Display Name',
      harness: 'SYNTHETIC Old Harness Label',
      folder: '/synthetic/old-folder',
    }],
    agents,
    bonds: [],
  });
  const after = projectTopology({
    workspaces: [{
      id: 'fixture:stable',
      name: 'SYNTHETIC New Display Name',
      harness: 'SYNTHETIC New Harness Label',
      folder: '/synthetic/renamed-folder',
    }],
    agents,
    bonds: [],
  });

  assert.equal(before.workspaces.length, 1);
  assert.equal(after.workspaces.length, 1);
  assert.equal(before.workspaces[0].id, 'fixture:stable');
  assert.equal(after.workspaces[0].id, before.workspaces[0].id);
  assert.equal(after.workspaces[0].tier1.id, before.workspaces[0].tier1.id);
  assert.deepEqual(after.workspaces[0].tiers, before.workspaces[0].tiers);
  assert.equal(before.workspaces[0].name, 'SYNTHETIC Old Display Name');
  assert.equal(after.workspaces[0].name, 'SYNTHETIC New Display Name');
  assert.equal(before.workspaces[0].folder, '/synthetic/old-folder');
  assert.equal(after.workspaces[0].folder, '/synthetic/renamed-folder');

  const twins = projectTopology({
    workspaces: [
      { id: 'fixture:twin-a', name: 'SYNTHETIC Same Label', harness: 'SYNTHETIC Same Harness', folder: '/synthetic/same' },
      { id: 'fixture:twin-b', name: 'SYNTHETIC Same Label', harness: 'SYNTHETIC Same Harness', folder: '/synthetic/same' },
    ],
    agents: [
      agent('fixture:twin-root-a', 'fixture:twin-a', { tier: 1, roleSource: 'recorded' }),
      agent('fixture:twin-root-b', 'fixture:twin-b', { tier: 1, roleSource: 'recorded' }),
    ],
    bonds: [],
  });
  assert.equal(twins.workspaces.length, 2);
  assert.equal(byId(twins, 'fixture:twin-a').tier1.id, 'fixture:twin-root-a');
  assert.equal(byId(twins, 'fixture:twin-b').tier1.id, 'fixture:twin-root-b');
  assert.deepEqual(byId(twins, 'fixture:twin-a').tiers[1].map((a) => a.workspaceId), ['fixture:twin-a']);
  assert.deepEqual(byId(twins, 'fixture:twin-b').tiers[1].map((a) => a.workspaceId), ['fixture:twin-b']);
  assert.deepEqual(twins.bonds, []);
});

test('a bilateral confirmed bond is active Tier 1.5 and touches only its direct edge', () => {
  const projection = projectTopology({
    workspaces: [ws('fixture:alpha'), ws('fixture:beta'), ws('fixture:gamma')],
    agents: [root('fixture:alpha'), root('fixture:beta'), root('fixture:gamma')],
    bonds: [
      bond('fixture:bond-ab', 'fixture:alpha', 'fixture:beta', true, true, {
        since: '2026-12-26T00:00:00Z',
      }),
    ],
  });

  const alpha = byId(projection, 'fixture:alpha');
  const beta = byId(projection, 'fixture:beta');
  const gamma = byId(projection, 'fixture:gamma');
  assert.equal(projection.bonds.length, 1);
  assert.deepEqual(projection.bonds[0], {
    id: 'fixture:bond-ab',
    leaderWorkspaceId: 'fixture:alpha',
    ledWorkspaceId: 'fixture:beta',
    status: 'active',
    leaderConfirms: true,
    ledConfirms: true,
    since: '2026-12-26T00:00:00Z',
  });
  assert.deepEqual(alpha.leads, ['fixture:beta']);
  assert.equal(alpha.ledBy, null);
  assert.equal(beta.ledBy, 'fixture:alpha');
  assert.deepEqual(beta.leads, []);
  assert.equal(gamma.ledBy, null);
  assert.deepEqual(gamma.leads, []);
  assert.equal(beta.tier1.id, 'fixture:root-fixture:beta');
  assert.equal(alpha.tier1.id, 'fixture:root-fixture:alpha');
  assert.equal(gamma.tier1.id, 'fixture:root-fixture:gamma');
  assert.deepEqual(beta.tiers[1].map((a) => a.id), ['fixture:root-fixture:beta']);
  assert.deepEqual(projection.diagnostics, []);
  assert.deepEqual(projection.unplaced, []);
});

test('one-sided confirmation stays pending, names the missing half and creates no edge', () => {
  const projection = projectTopology({
    workspaces: [ws('fixture:alpha'), ws('fixture:beta')],
    agents: [root('fixture:alpha'), root('fixture:beta')],
    bonds: [
      bond('fixture:bond-leader-only', 'fixture:alpha', 'fixture:beta', true, false),
      bond('fixture:bond-led-only', 'fixture:alpha', 'fixture:beta', false, true),
      bond('fixture:bond-neither', 'fixture:alpha', 'fixture:beta', false, false),
    ],
  });

  assert.equal(projection.bonds.length, 2);
  assert.ok(projection.bonds.every((b) => b.status === 'pending'));
  const leaderOnly = projection.bonds.find((b) => b.id === 'fixture:bond-leader-only');
  assert.equal(leaderOnly.status, 'pending');
  assert.equal(leaderOnly.leaderConfirms, true);
  assert.equal(leaderOnly.ledConfirms, false);
  assert.deepEqual(leaderOnly.missing, ['led']);
  const ledOnly = projection.bonds.find((b) => b.id === 'fixture:bond-led-only');
  assert.equal(ledOnly.status, 'pending');
  assert.equal(ledOnly.leaderConfirms, false);
  assert.equal(ledOnly.ledConfirms, true);
  assert.deepEqual(ledOnly.missing, ['leader']);

  const alpha = byId(projection, 'fixture:alpha');
  const beta = byId(projection, 'fixture:beta');
  assert.deepEqual(alpha.leads, []);
  assert.equal(alpha.ledBy, null);
  assert.deepEqual(beta.leads, []);
  assert.equal(beta.ledBy, null);
  assert.equal(count(projection, 'bond-unconfirmed'), 1);
  assert.ok(projection.diagnostics.some((d) => d.code === 'bond-unconfirmed' && d.bondId === 'fixture:bond-neither'));

  // A pending bond must not disturb an already active edge or claim a leader.
  const withActive = projectTopology({
    workspaces: [ws('fixture:alpha'), ws('fixture:beta'), ws('fixture:gamma')],
    agents: [root('fixture:alpha'), root('fixture:beta'), root('fixture:gamma')],
    bonds: [
      bond('fixture:bond-active-ab', 'fixture:alpha', 'fixture:beta', true, true),
      bond('fixture:bond-pending-gb', 'fixture:gamma', 'fixture:beta', true, false),
    ],
  });
  assert.equal(byId(withActive, 'fixture:beta').ledBy, 'fixture:alpha');
  assert.deepEqual(byId(withActive, 'fixture:gamma').leads, []);
  assert.equal(byId(withActive, 'fixture:gamma').ledBy, null);
  const pending = withActive.bonds.find((b) => b.id === 'fixture:bond-pending-gb');
  assert.equal(pending.status, 'pending');
  assert.deepEqual(pending.missing, ['led']);
  const active = withActive.bonds.find((b) => b.id === 'fixture:bond-active-ab');
  assert.equal(active.status, 'active');
});

test('dangling workspaces, self-bonds and malformed workspace references are invalid and reported', () => {
  const projection = projectTopology({
    workspaces: [ws('fixture:alpha'), ws('fixture:beta')],
    agents: [root('fixture:alpha'), root('fixture:beta')],
    bonds: [
      bond('fixture:bond-dangling-led', 'fixture:alpha', 'fixture:ghost', true, true),
      bond('fixture:bond-dangling-both', 'fixture:ghost-b', 'fixture:ghost-a', true, true),
      bond('fixture:bond-self', 'fixture:alpha', 'fixture:alpha', true, true),
      {
        id: 'fixture:bond-malformed',
        leaderWorkspaceId: 'fixture:alpha',
        ledWorkspaceId: 17,
        leaderConfirms: true,
        ledConfirms: true,
        since: 'whenever',
      },
      bond('fixture:bond-pending-dangling', 'fixture:alpha', 'fixture:ghost', true, false),
    ],
  });

  assert.equal(projection.bonds.length, 5);
  const find = (id) => projection.bonds.find((b) => b.id === id);

  const danglingLed = find('fixture:bond-dangling-led');
  assert.equal(danglingLed.status, 'invalid');
  assert.equal(danglingLed.reason, 'dangling-workspace');
  assert.deepEqual(danglingLed.unknownWorkspaceIds, ['fixture:ghost']);
  assert.equal(danglingLed.leaderConfirms, true);
  assert.equal(danglingLed.ledConfirms, true);

  const danglingBoth = find('fixture:bond-dangling-both');
  assert.equal(danglingBoth.status, 'invalid');
  assert.equal(danglingBoth.reason, 'dangling-workspace');
  assert.deepEqual(danglingBoth.unknownWorkspaceIds, ['fixture:ghost-a', 'fixture:ghost-b']);

  const self = find('fixture:bond-self');
  assert.equal(self.status, 'invalid');
  assert.equal(self.reason, 'self-bond');

  const malformed = find('fixture:bond-malformed');
  assert.equal(malformed.status, 'invalid');
  assert.equal(malformed.reason, 'malformed-workspace-reference');
  assert.equal(malformed.leaderWorkspaceId, 'fixture:alpha');
  assert.equal(malformed.ledWorkspaceId, null);
  assert.equal(malformed.since, 'whenever');

  const pendingDangling = find('fixture:bond-pending-dangling');
  assert.equal(pendingDangling.status, 'pending');
  assert.deepEqual(pendingDangling.missing, ['led']);
  assert.equal(pendingDangling.leaderConfirms, true);
  assert.equal(pendingDangling.ledConfirms, false);

  assert.equal(projection.bonds.filter((b) => b.status === 'invalid').length, 4);
  assert.equal(count(projection, 'bond-invalid'), 4);
  assert.deepEqual(
    projection.diagnostics.filter((d) => d.code === 'bond-invalid').map((d) => d.reason).sort(),
    ['dangling-workspace', 'dangling-workspace', 'malformed-workspace-reference', 'self-bond'],
  );
  for (const id of ['fixture:alpha', 'fixture:beta']) {
    assert.deepEqual(byId(projection, id).leads, []);
    assert.equal(byId(projection, id).ledBy, null);
  }
});

test('chains, circles and a chain shortcut never create authority beyond one explicit level', () => {
  const worlds = () => [ws('fixture:alpha'), ws('fixture:beta'), ws('fixture:gamma')];
  const roots = () => [root('fixture:alpha'), root('fixture:beta'), root('fixture:gamma')];

  const chain = projectTopology({
    workspaces: worlds(),
    agents: roots(),
    bonds: [
      bond('fixture:bond-ab', 'fixture:alpha', 'fixture:beta', true, true),
      bond('fixture:bond-bc', 'fixture:beta', 'fixture:gamma', true, true),
    ],
  });
  const ab = chain.bonds.find((b) => b.id === 'fixture:bond-ab');
  const bc = chain.bonds.find((b) => b.id === 'fixture:bond-bc');
  assert.equal(ab.status, 'active');
  assert.equal(bc.status, 'invalid');
  assert.equal(bc.reason, 'leader-is-led');
  assert.equal(chain.bonds.length, 2);
  assert.equal(byId(chain, 'fixture:beta').ledBy, 'fixture:alpha');
  assert.equal(byId(chain, 'fixture:gamma').ledBy, null);
  assert.deepEqual(byId(chain, 'fixture:alpha').leads, ['fixture:beta']);
  assert.deepEqual(byId(chain, 'fixture:beta').leads, []);
  assert.deepEqual(byId(chain, 'fixture:gamma').leads, []);
  assert.equal(count(chain, 'bond-invalid'), 1);

  const circle2 = projectTopology({
    workspaces: worlds(),
    agents: roots(),
    bonds: [
      bond('fixture:bond-ab', 'fixture:alpha', 'fixture:beta', true, true),
      bond('fixture:bond-ba', 'fixture:beta', 'fixture:alpha', true, true),
    ],
  });
  assert.equal(circle2.bonds.length, 2);
  assert.ok(circle2.bonds.every((b) => b.status === 'invalid' && b.reason === 'leader-is-led'));
  for (const world of circle2.workspaces) {
    assert.deepEqual(world.leads, []);
    assert.equal(world.ledBy, null);
  }

  const circle3 = projectTopology({
    workspaces: worlds(),
    agents: roots(),
    bonds: [
      bond('fixture:bond-ab', 'fixture:alpha', 'fixture:beta', true, true),
      bond('fixture:bond-bc', 'fixture:beta', 'fixture:gamma', true, true),
      bond('fixture:bond-ca', 'fixture:gamma', 'fixture:alpha', true, true),
    ],
  });
  assert.equal(circle3.bonds.length, 3);
  assert.ok(circle3.bonds.every((b) => b.status === 'invalid' && b.reason === 'leader-is-led'));
  for (const world of circle3.workspaces) {
    assert.deepEqual(world.leads, []);
    assert.equal(world.ledBy, null);
  }

  // alpha -> beta -> gamma is refused at beta -> gamma, so alpha -> gamma may
  // stand as its own direct bond alongside alpha -> beta.
  const shortcut = projectTopology({
    workspaces: worlds(),
    agents: roots(),
    bonds: [
      bond('fixture:bond-ab', 'fixture:alpha', 'fixture:beta', true, true),
      bond('fixture:bond-bc', 'fixture:beta', 'fixture:gamma', true, true),
      bond('fixture:bond-ac', 'fixture:alpha', 'fixture:gamma', true, true),
    ],
  });
  assert.equal(shortcut.bonds.find((b) => b.id === 'fixture:bond-ab').status, 'active');
  assert.equal(shortcut.bonds.find((b) => b.id === 'fixture:bond-bc').status, 'invalid');
  assert.equal(shortcut.bonds.find((b) => b.id === 'fixture:bond-bc').reason, 'leader-is-led');
  assert.equal(shortcut.bonds.find((b) => b.id === 'fixture:bond-ac').status, 'active');
  assert.deepEqual(byId(shortcut, 'fixture:alpha').leads, ['fixture:beta', 'fixture:gamma']);
  assert.equal(byId(shortcut, 'fixture:gamma').ledBy, 'fixture:alpha');
  assert.deepEqual(byId(shortcut, 'fixture:beta').leads, []);
});

test('conflicting leaders make every bond to that led workspace invalid, independent of input order', () => {
  const workspaces = [ws('fixture:alpha'), ws('fixture:beta'), ws('fixture:gamma')];
  const agents = [root('fixture:alpha'), root('fixture:beta'), root('fixture:gamma')];
  const bonds = [
    bond('fixture:bond-ac', 'fixture:alpha', 'fixture:gamma', true, true),
    bond('fixture:bond-bc', 'fixture:beta', 'fixture:gamma', true, true),
  ];
  const forward = projectTopology({ workspaces, agents, bonds });
  const reversed = projectTopology({
    workspaces: [...workspaces].reverse(),
    agents: [...agents].reverse(),
    bonds: [...bonds].reverse(),
  });
  assert.deepEqual(forward, reversed);

  const ac = forward.bonds.find((b) => b.id === 'fixture:bond-ac');
  const bc = forward.bonds.find((b) => b.id === 'fixture:bond-bc');
  for (const conflict of [ac, bc]) {
    assert.equal(conflict.status, 'invalid');
    assert.equal(conflict.reason, 'conflicting-leaders');
    assert.deepEqual(conflict.conflictingLeaderIds, ['fixture:alpha', 'fixture:beta']);
    assert.equal(conflict.leaderConfirms, true);
    assert.equal(conflict.ledConfirms, true);
  }
  assert.equal(byId(forward, 'fixture:gamma').ledBy, null);
  assert.deepEqual(byId(forward, 'fixture:gamma').leads, []);
  assert.deepEqual(byId(forward, 'fixture:alpha').leads, []);
  assert.deepEqual(byId(forward, 'fixture:beta').leads, []);
  assert.equal(byId(forward, 'fixture:alpha').ledBy, null);
  assert.equal(byId(forward, 'fixture:beta').ledBy, null);
  assert.equal(count(forward, 'bond-invalid'), 2);
});

test('one leader may lead several workspaces; a repeated confirmation of one pair does not duplicate edges', () => {
  const projection = projectTopology({
    workspaces: [
      ws('fixture:leader'),
      ws('fixture:led-a'),
      ws('fixture:led-b'),
      ws('fixture:led-c'),
    ],
    agents: [
      root('fixture:leader'),
      root('fixture:led-a'),
      root('fixture:led-b'),
      root('fixture:led-c'),
    ],
    bonds: [
      bond('fixture:bond-la', 'fixture:leader', 'fixture:led-a', true, true),
      bond('fixture:bond-la-again', 'fixture:leader', 'fixture:led-a', true, true),
      bond('fixture:bond-lb', 'fixture:leader', 'fixture:led-b', true, true),
      bond('fixture:bond-lc', 'fixture:leader', 'fixture:led-c', true, true),
    ],
  });

  assert.equal(projection.bonds.length, 4);
  assert.ok(projection.bonds.every((b) => b.status === 'active'));
  const leader = byId(projection, 'fixture:leader');
  assert.deepEqual(leader.leads, ['fixture:led-a', 'fixture:led-b', 'fixture:led-c']);
  assert.equal(leader.ledBy, null);
  assert.equal(leader.tier1.id, 'fixture:root-fixture:leader');
  for (const id of ['fixture:led-a', 'fixture:led-b', 'fixture:led-c']) {
    const led = byId(projection, id);
    assert.equal(led.ledBy, 'fixture:leader');
    assert.deepEqual(led.leads, []);
    assert.equal(led.tier1.id, `fixture:root-${id}`);
    assert.deepEqual(led.tiers[1].map((a) => a.id), [`fixture:root-${id}`]);
  }
  // The duplicate pair is two active bond records but only one projected edge.
  const la = projection.bonds.filter((b) => b.ledWorkspaceId === 'fixture:led-a' && b.status === 'active');
  assert.equal(la.length, 2);
  assert.equal(leader.leads.filter((id) => id === 'fixture:led-a').length, 1);
  assert.deepEqual(projection.diagnostics, []);
});

test('projection is deterministic, sorted, serializable and independent of input order', () => {
  const input = computedTopologyInput();
  const first = projectTopology(input);
  const reversed = {
    workspaces: [...input.workspaces].reverse(),
    agents: [...input.agents].reverse(),
    bonds: [...input.bonds].reverse(),
  };
  const second = projectTopology(reversed);

  assert.deepEqual(first, second);
  assert.deepEqual(projectTopology(input), first);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);

  assert.deepEqual(first.workspaces.map((w) => w.id), [
    'fixture:site-a', 'fixture:site-b', 'fixture:site-c',
  ]);
  assert.deepEqual(byId(first, 'fixture:site-a').tiers[2].map((a) => a.id), ['fixture:worker-a-mid']);
  assert.deepEqual(byId(first, 'fixture:site-a').tiers[3].map((a) => a.id), ['fixture:worker-z-deep']);
  assert.deepEqual(byId(first, 'fixture:site-b').unassigned.map((a) => a.id), ['fixture:worker-b-loose']);
  assert.deepEqual(byId(first, 'fixture:site-c').leads, ['fixture:site-a', 'fixture:site-b']);
  assert.equal(byId(first, 'fixture:site-a').ledBy, 'fixture:site-c');
  assert.equal(byId(first, 'fixture:site-b').ledBy, 'fixture:site-c');
  assert.equal(byId(first, 'fixture:site-c').ledBy, null);
  assert.deepEqual(byId(first, 'fixture:site-a').leads, []);

  assert.deepEqual(first.bonds.map((b) => b.id), [
    'fixture:bond-ab-open',
    'fixture:bond-bb-self',
    'fixture:bond-ca',
    'fixture:bond-cb',
  ]);
  assert.deepEqual(first.bonds.map((b) => b.status), ['pending', 'invalid', 'active', 'active']);
  assert.deepEqual(first.diagnostics.map((d) => d.code), ['bond-invalid']);
  assert.equal(first.diagnostics[0].bondId, 'fixture:bond-bb-self');
  assert.equal(first.diagnostics[0].reason, 'self-bond');
});

test('projection never mutates even a deeply frozen input and returns independent output objects', () => {
  const input = deepFreeze(computedTopologyInput());
  const snapshot = structuredClone(input);

  const projection = projectTopology(input);
  assert.deepEqual(input, snapshot);

  const siteA = projection.workspaces.find((w) => w.id === 'fixture:site-a');
  siteA.name = 'MUTATED OUTPUT';
  siteA.leads.push('fixture:mutated');
  siteA.tiers[2][0].name = 'MUTATED OUTPUT';
  siteA.tiers[2][0].tier = 99;
  siteA.tiers[2].push({ id: 'fixture:injected' });
  siteA.tier1.name = 'MUTATED OUTPUT';

  assert.deepEqual(input, snapshot);
  assert.equal(input.workspaces[0].name, 'SYNTHETIC Site A (not real)');
  assert.equal(input.workspaces[0].leads, undefined);
  assert.equal(input.agents.find((a) => a.id === 'fixture:worker-a-mid').name, 'SYNTHETIC agent fixture:worker-a-mid');
  assert.equal(input.agents.find((a) => a.id === 'fixture:worker-a-mid').tier, 2);
  assert.equal(input.agents.find((a) => a.id === 'fixture:root-a').name, 'SYNTHETIC agent fixture:root-a');

  const fresh = projectTopology(input);
  assert.equal(fresh.workspaces.find((w) => w.id === 'fixture:site-a').tiers[2][0].name, 'SYNTHETIC agent fixture:worker-a-mid');
  assert.deepEqual(fresh.workspaces.find((w) => w.id === 'fixture:site-a').tiers[2].map((a) => a.id), ['fixture:worker-a-mid']);
});

test('malformed workspace and agent rows never throw; bad values are ignored, sanitized and reported', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const input = {
    workspaces: [
      null,
      7,
      'text',
      [],
      { id: '' },
      { id: '   ' },
      { id: 'fixture:good', name: 42, harness: {}, folder: [], tier1: 42 },
      { id: 'fixture:good', name: 'Duplicate synthetic workspace' },
      { get id() { throw new Error('hostile getter'); } },
      revoked.proxy,
    ],
    agents: [
      null,
      5,
      { id: '' },
      {
        id: 'fixture:bad-ws',
        workspaceId: 'fixture:nope',
        tier: 3,
        roleSource: 'recorded',
        name: 'SYNTHETIC Unplaced Worker',
      },
      { id: 'fixture:no-ws', tier: 2, roleSource: 'recorded' },
      {
        id: 'fixture:weird',
        workspaceId: 'fixture:good',
        tier: 999n,
        name: Symbol('ignored'),
        state: 'exploded',
        parentId: {},
        managerId: [],
        roleSource: 42,
      },
      { id: 'fixture:weird', workspaceId: 'fixture:good' },
      { get id() { throw new Error('hostile getter'); } },
      revoked.proxy,
    ],
    bonds: [],
  };

  let projection;
  assert.doesNotThrow(() => { projection = projectTopology(input); });
  assert.equal(projection.workspaces.length, 1);
  const good = projection.workspaces[0];
  assert.equal(good.id, 'fixture:good');
  assert.equal(good.name, null);
  assert.equal(good.harness, null);
  assert.equal(good.folder, null);
  assert.equal(good.tier1, null);

  assert.equal(count(projection, 'invalid-workspace-row'), 4);
  assert.equal(count(projection, 'workspace-missing-id'), 3);
  assert.equal(count(projection, 'invalid-tier1-reference'), 1);
  assert.equal(count(projection, 'duplicate-workspace'), 1);
  assert.equal(count(projection, 'unreadable-workspace-row'), 1);
  assert.equal(count(projection, 'invalid-agent-row'), 2);
  assert.equal(count(projection, 'agent-missing-id'), 2);
  assert.equal(count(projection, 'duplicate-agent'), 1);
  assert.equal(count(projection, 'invalid-agent-tier'), 1);
  assert.equal(count(projection, 'agent-unknown-workspace'), 1);
  assert.equal(count(projection, 'agent-missing-workspace'), 1);
  assert.equal(count(projection, 'unreadable-agent-row'), 1);

  assert.deepEqual(good.tiers, { 1: [], 2: [], 3: [] });
  assert.deepEqual(good.leads, []);
  assert.equal(good.ledBy, null);
  assert.equal(good.unassigned.length, 1);
  const weird = good.unassigned[0];
  assert.equal(weird.id, 'fixture:weird');
  assert.equal(weird.workspaceId, 'fixture:good');
  assert.equal(weird.tier, null);
  assert.equal(weird.name, null);
  assert.equal(weird.state, 'unknown');
  assert.equal(weird.roleSource, null);
  assert.equal(weird.parentId, null);
  assert.equal(weird.managerId, null);

  assert.deepEqual(projection.unplaced.map((a) => a.id), ['fixture:bad-ws', 'fixture:no-ws']);
  const unplacedById = Object.fromEntries(projection.unplaced.map((a) => [a.id, a]));
  assert.equal(unplacedById['fixture:bad-ws'].reason, 'unknown-workspace');
  assert.equal(unplacedById['fixture:bad-ws'].workspaceId, 'fixture:nope');
  assert.equal(unplacedById['fixture:bad-ws'].tier, 3);
  assert.equal(unplacedById['fixture:bad-ws'].name, 'SYNTHETIC Unplaced Worker');
  assert.equal(unplacedById['fixture:no-ws'].reason, 'missing-workspace');
  assert.equal(unplacedById['fixture:no-ws'].workspaceId, null);
  assert.equal(unplacedById['fixture:no-ws'].tier, 2);
  for (const workspace of projection.workspaces) {
    const placedIds = [...workspace.tiers[1], ...workspace.tiers[2], ...workspace.tiers[3], ...workspace.unassigned].map((a) => a.id);
    assert.equal(placedIds.includes('fixture:bad-ws'), false);
    assert.equal(placedIds.includes('fixture:no-ws'), false);
  }
  assert.doesNotThrow(() => JSON.stringify(projection));
});

test('malformed bond rows never throw; non-boolean confirmations never count; invalid rows stay reported', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const input = {
    workspaces: [ws('fixture:good'), ws('fixture:other')],
    agents: [],
    bonds: [
      null,
      3,
      { id: '' },
      { id: '   ' },
      {
        id: 'fixture:b-nonboolean',
        leaderWorkspaceId: 'fixture:good',
        ledWorkspaceId: 'fixture:other',
        leaderConfirms: 'true',
        ledConfirms: 1,
      },
      {
        id: 'fixture:b-big',
        leaderWorkspaceId: {},
        ledWorkspaceId: 'fixture:other',
        leaderConfirms: true,
        ledConfirms: true,
        since: 10n,
      },
      {
        id: 'fixture:b-open',
        leaderWorkspaceId: 'fixture:good',
        ledWorkspaceId: 'fixture:other',
        leaderConfirms: true,
        ledConfirms: false,
        since: {},
      },
      {
        id: 'fixture:b-open',
        leaderWorkspaceId: 'fixture:good',
        ledWorkspaceId: 'fixture:other',
        leaderConfirms: true,
        ledConfirms: true,
      },
      {
        id: 'fixture:b-getter',
        get leaderConfirms() { throw new Error('hostile getter'); },
        leaderWorkspaceId: 'fixture:good',
        ledWorkspaceId: 'fixture:other',
        ledConfirms: false,
      },
      revoked.proxy,
    ],
  };

  let projection;
  assert.doesNotThrow(() => { projection = projectTopology(input); });
  assert.equal(count(projection, 'invalid-bond-row'), 2);
  assert.equal(count(projection, 'bond-missing-id'), 2);
  assert.equal(count(projection, 'unreadable-bond-row'), 1);
  assert.equal(count(projection, 'bond-nonboolean-confirmation'), 2);
  assert.equal(count(projection, 'bond-unconfirmed'), 2);
  assert.equal(count(projection, 'duplicate-bond-id'), 1);
  assert.equal(count(projection, 'bond-invalid'), 1);

  assert.deepEqual(projection.bonds.map((b) => b.id), ['fixture:b-big', 'fixture:b-open']);
  const big = projection.bonds.find((b) => b.id === 'fixture:b-big');
  assert.equal(big.status, 'invalid');
  assert.equal(big.reason, 'malformed-workspace-reference');
  assert.equal(big.leaderWorkspaceId, null);
  assert.equal(big.ledWorkspaceId, 'fixture:other');
  assert.equal(big.leaderConfirms, true);
  assert.equal(big.ledConfirms, true);
  assert.equal(big.since, null);

  const open = projection.bonds.find((b) => b.id === 'fixture:b-open');
  assert.equal(open.status, 'pending');
  assert.deepEqual(open.missing, ['led']);
  assert.equal(open.leaderConfirms, true);
  assert.equal(open.ledConfirms, false);
  assert.equal(open.since, null);
  assert.equal(open.ledWorkspaceId, 'fixture:other');

  for (const world of projection.workspaces) {
    assert.deepEqual(world.leads, []);
    assert.equal(world.ledBy, null);
  }
  assert.doesNotThrow(() => JSON.stringify(projection));
  assert.ok(projection.diagnostics.some((d) => d.code === 'bond-unconfirmed' && d.bondId === 'fixture:b-nonboolean'));
});

test('null, undefined and non-record top-level input gives an empty serializable projection without throwing', () => {
  for (const input of [undefined, null]) {
    let projection;
    assert.doesNotThrow(() => { projection = projectTopology(input); });
    assert.deepEqual(projection, { workspaces: [], bonds: [], unplaced: [], diagnostics: [] });
    assert.doesNotThrow(() => JSON.stringify(projection));
  }
  for (const input of ['not a record', 42, []]) {
    let projection;
    assert.doesNotThrow(() => { projection = projectTopology(input); });
    assert.deepEqual(projection.workspaces, []);
    assert.deepEqual(projection.bonds, []);
    assert.deepEqual(projection.unplaced, []);
    assert.ok(projection.diagnostics.some((d) => d.code === 'invalid-input'));
    assert.doesNotThrow(() => JSON.stringify(projection));
  }
  let badCollections;
  assert.doesNotThrow(() => { badCollections = projectTopology({ workspaces: 'nope', agents: {}, bonds: 42 }); });
  assert.deepEqual(badCollections.workspaces, []);
  assert.deepEqual(badCollections.bonds, []);
  assert.deepEqual(badCollections.unplaced, []);
  assert.equal(badCollections.diagnostics.filter((d) => d.code === 'invalid-collection').length, 3);
  assert.deepEqual(badCollections.diagnostics.map((d) => d.field).sort(), ['agents', 'bonds', 'workspaces']);
});
