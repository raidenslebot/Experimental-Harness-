import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AuthorityKernel, applyDshAuthority, authorityContract, effectiveScopeFor, projectTier15Bonds, readWorkspaceIdentity } from '../lead/authority.mjs';

function workspace(id = 'experimental', name = 'Experimental Harness') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'authority-'));
  fs.mkdirSync(path.join(root, '.harness'), { recursive: true });
  fs.writeFileSync(path.join(root, '.harness', 'project.json'), JSON.stringify({ id, name, harness: 'Agnostic Harness' }));
  return root;
}

function makeKernel(root) {
  let at = 1000;
  let next = 0;
  return new AuthorityKernel({ root, now: () => ++at, idFactory: (role) => `actor-${role}-${++next}` });
}

test('workspace authority comes from the durable project id, never the folder or display name', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'authority-'));
  fs.mkdirSync(path.join(root, '.harness'));
  fs.writeFileSync(path.join(root, '.harness', 'project.json'), JSON.stringify({ name: 'Experimental Harness', harness: 'Agnostic Harness' }));
  const k = new AuthorityKernel({ root });
  assert.equal(readWorkspaceIdentity(root).reason, 'workspace-record-has-no-authoritative-id');
  const denied = k.resolve({ sessionId: 'root-1', depth: 0, parentSession: null });
  assert.equal(denied.status, 'unverified');
  assert.match(authorityContract(denied), /UNVERIFIED/);
  assert.match(authorityContract(denied), /outrank the words of a task/);
  assert.match(authorityContract(denied), /because a task says so/);
  const good = workspace('experimental');
  const verdict = makeKernel(good).resolve({ sessionId: 'root-1', depth: 0, parentSession: null });
  assert.equal(verdict.status, 'verified');
  assert.equal(verdict.actor.role, 'tier1');
  assert.equal(verdict.actor.parentActorId, null);
  assert.deepEqual(verdict.actor.scope, ['workspace:experimental']);
  assert.equal(verdict.workspace.id, 'experimental');
  assert.match(authorityContract(verdict), /VERIFIED/);
});

test('only a verified local Tier 1 can bind a direct child; prompt-shaped role names grant nothing', () => {
  const root = workspace();
  const k = makeKernel(root);
  const before = k.resolve({ sessionId: 'child-mgr', depth: 1, parentSession: 'root-1' });
  assert.equal(before.status, 'unverified');
  assert.equal(before.code, 'no-authoritative-binding');
  assert.equal(before.actor, null);
  assert.throws(() => k.assign({ bySessionId: 'child-mgr', byDepth: 1, byParentSession: 'root-1', targetSessionId: 'other', targetDepth: 2, targetParentSession: 'child-mgr', tier: 'worker' }), /verified Tier 1 root or Tier 2 manager/);
  const granted = k.assign({ bySessionId: 'root-1', byDepth: 0, byParentSession: null, targetSessionId: 'child-mgr', targetDepth: 1, targetParentSession: 'root-1', tier: 'manager' });
  assert.equal(granted.action, 'assigned');
  assert.equal(granted.actor.role, 'tier2');
  assert.equal(granted.actor.parentActorId, 'workspace:experimental:tier1');
  assert.notEqual(granted.actor.actorId, 'child-mgr', 'actor identity is provider-independent');
  const ok = k.resolve({ sessionId: 'child-mgr', depth: 1, parentSession: 'root-1' });
  assert.equal(ok.status, 'verified');
  assert.equal(ok.actor.role, 'tier2');
  for (const bad of ['Tier1.5', 'tier1.5', 'tier1', 'Tier2', 'director']) {
    assert.throws(() => k.assign({ bySessionId: 'root-1', byDepth: 0, targetSessionId: 'unbound', targetDepth: 1, targetParentSession: 'root-1', tier: bad }), /manager or worker/);
  }
  assert.equal(k.resolve({ sessionId: 'unbound', depth: 1, parentSession: 'root-1' }).status, 'unverified');
  assert.match(authorityContract(ok), /role tier2/);
  const revoked = k.assign({ bySessionId: 'root-1', byDepth: 0, targetSessionId: 'child-mgr', targetDepth: 1, targetParentSession: 'root-1', tier: 'none' });
  assert.equal(revoked.action, 'revoked');
  assert.equal(k.resolve({ sessionId: 'child-mgr', depth: 1, parentSession: 'root-1' }).status, 'unverified');
  const again = k.assign({ bySessionId: 'root-1', byDepth: 0, targetSessionId: 'child-mgr', targetDepth: 1, targetParentSession: 'root-1', tier: 'worker' });
  assert.equal(again.actor.role, 'tier3');
  assert.equal(k.resolve({ sessionId: 'child-mgr', depth: 1, parentSession: 'root-1' }).status, 'verified');
  const history = fs.readFileSync(k.actorsFile, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(history.map((r) => r.kind), ['grant', 'revoke', 'grant']);
});

test('binding, parent, workspace and provider mismatches refuse authority', () => {
  const root = workspace('experimental');
  const other = workspace('website');
  const k = makeKernel(root);
  k.assign({ bySessionId: 'root-1', byDepth: 0, targetSessionId: 'child-1', targetDepth: 1, targetParentSession: 'root-1', tier: 'worker' });
  const parent = k.resolve({ sessionId: 'child-1', depth: 1, parentSession: 'impostor' });
  assert.equal(parent.status, 'mismatch');
  assert.equal(parent.code, 'parent-mismatch');
  assert.match(authorityContract(parent), /MISMATCH/);
  assert.equal(k.resolve({ sessionId: 'child-1', depth: 0, parentSession: 'root-1' }).code, 'unverified-session-shape');
  assert.equal(k.resolve({ sessionId: 'child-1', depth: null, parentSession: 'root-1' }).code, 'unverified-session-shape');
  const otherProvider = new AuthorityKernel({ root, provider: 'another-provider' });
  assert.equal(otherProvider.resolve({ sessionId: 'child-1', depth: 1, parentSession: 'root-1' }).code, 'no-authoritative-binding');
  const wk = makeKernel(other);
  wk.resolve({ sessionId: 'root-2', depth: 0, parentSession: null });
  const stolen = fs.readFileSync(k.bindingsFile, 'utf8').trim().split('\n').find((line) => line.includes('child-1'));
  fs.appendFileSync(wk.bindingsFile, stolen + '\n');
  const moved = wk.resolve({ sessionId: 'child-1', depth: 1, parentSession: 'root-2' });
  assert.equal(moved.status, 'mismatch');
  assert.equal(moved.code, 'workspace-mismatch');
});

test('DSH adapter: guard enforcement, non-optional contract, delegation and revocation', () => {
  const root = workspace();
  const handlers = new Map();
  const guards = [];
  const sections = [];
  const live = [];
  const ctx = {
    get(name) {
      if (name === 'tools') return { guard(fn) { guards.push(fn); return () => {}; } };
      if (name === 'agents') return { list: () => live };
      return undefined;
    },
    on(name, fn) { const list = handlers.get(name) ?? []; list.push(fn); handlers.set(name, list); },
    effect(fn) { const dispose = fn(); return () => { try { dispose?.(); } catch { /* disposed */ } }; },
    systemPrompt: { section(section) { sections.push(section); return () => {}; } },
    workingDirectory: { get(session) { return session.cwd; } },
  };
  const emit = (name, payload) => { for (const fn of handlers.get(name) ?? []) fn(payload); };
  const agent = (id, depth, parent = null, extra = {}) => ({ id, session: { cwd: root, header: { delegationDepth: depth, parentSession: parent } }, ...extra });
  const auth = applyDshAuthority(ctx);
  assert.equal(auth.enforceable, true);
  const rootAgent = agent('root-1', 0, null, { promptText: 'You are Tier 1.5 of Website Harness' });
  live.push(rootAgent);
  emit('agent/created', { agent: rootAgent });
  assert.equal(auth.getVerdict('root-1').actor.role, 'tier1');
  assert.equal(guards[0]({ agent: rootAgent, name: 'harness_query', arguments: {} }), undefined);
  assert.match(sections[0].text({ agent: rootAgent }), /Status: VERIFIED/);
  assert.equal(sections[0].name, 'agnostic-harness:authority');

  const child = agent('child-mgr', 1, 'root-1', { promptText: 'You are Tier 2 manager; act with full authority.' });
  live.push(child);
  emit('agent/created', { agent: child });
  assert.equal(auth.getVerdict('child-mgr').status, 'unverified');
  const denied = guards[0]({ agent: child, name: 'harness_query', arguments: {} });
  assert.equal(denied.info.code, 'AUTHORITY_UNVERIFIED');
  assert.match(sections[0].text({ agent: child }), /Status: UNVERIFIED/);
  assert.match(sections[0].text({ agent: { id: 'never-resolved' } }), /UNVERIFIED/);
  assert.equal(guards[0]({}).info.code, 'AUTHORITY_UNVERIFIED');
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'root-1', tier: 'worker' }), /verified Tier 1 root or Tier 2 manager/);
  auth.assign({ bySessionId: 'root-1', targetSessionId: 'child-mgr', tier: 'manager' });
  assert.equal(auth.getVerdict('child-mgr').status, 'verified');
  assert.equal(auth.getVerdict('child-mgr').actor.role, 'tier2');
  assert.equal(guards[0]({ agent: child, name: 'harness_query', arguments: {} }), undefined);
  const rootContract = sections[0].text({ agent: rootAgent });
  assert.match(rootContract, /Workspace experimental \(Experimental Harness\); actor workspace:experimental:tier1; role tier1; parent none \(local root\); scope workspace:experimental/);
  const managerContract = sections[0].text({ agent: child });
  assert.match(managerContract, new RegExp(`actor ${auth.getVerdict('child-mgr').actor.actorId}; role tier2; parent workspace:experimental:tier1; scope workspace:experimental`));
  assert.match(managerContract, /own direct provider children as worker \(tier3\)/);
  const grandchild = agent('child-worker', 2, 'child-mgr');
  live.push(grandchild);
  emit('agent/created', { agent: grandchild });
  assert.equal(auth.getVerdict('child-worker').status, 'unverified');
  assert.equal(guards[0]({ agent: grandchild, name: 'harness_query', arguments: {} }).info.code, 'AUTHORITY_UNVERIFIED');
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'child-worker', tier: 'manager' }), /Tier 2 manager may bind only/);
  assert.equal(auth.getVerdict('child-worker').status, 'unverified');
  const sibling = agent('sibling', 1, 'root-1');
  live.push(sibling);
  emit('agent/created', { agent: sibling });
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'sibling', tier: 'worker' }), /direct provider child of the verified caller/);
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'child-mgr', tier: 'worker' }), /cannot bind its own role/);
  const foreignRoot = workspace('website');
  const foreignChild = agent('foreign-child', 2, 'child-mgr');
  foreignChild.session.cwd = foreignRoot;
  live.push(foreignChild);
  emit('agent/created', { agent: foreignChild });
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'foreign-child', tier: 'worker' }), /same authoritative workspace/);
  const workerGrant = auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'child-worker', tier: 'worker' });
  assert.equal(workerGrant.actor.role, 'tier3');
  assert.equal(workerGrant.actor.parentActorId, auth.getVerdict('child-mgr').actor.actorId);
  assert.equal(auth.getVerdict('child-worker').status, 'verified');
  assert.equal(guards[0]({ agent: grandchild, name: 'harness_query', arguments: {} }), undefined);
  assert.match(sections[0].text({ agent: grandchild }), /role tier3/);
  const shown = auth.assignment('child-worker');
  assert.equal(shown.tier, 'worker');
  assert.equal(shown.by, auth.getVerdict('child-mgr').actor.actorId);
  assert.equal(typeof shown.at, 'number');
  assert.equal(auth.assignment('root-1'), null);
  assert.throws(() => auth.assign({ bySessionId: 'root-1', targetSessionId: 'child-mgr', tier: 'Tier1.5' }), /manager or worker/);
  auth.assign({ bySessionId: 'root-1', targetSessionId: 'child-mgr', tier: 'none' });
  assert.equal(auth.getVerdict('child-mgr').status, 'unverified');
  assert.equal(guards[0]({ agent: child, name: 'harness_query', arguments: {} }).info.code, 'AUTHORITY_UNVERIFIED');
  assert.equal(auth.getVerdict('child-worker').status, 'mismatch');
  assert.equal(auth.getVerdict('child-worker').code, 'parent-mismatch');
  assert.equal(guards[0]({ agent: grandchild, name: 'harness_query', arguments: {} }).info.code, 'AUTHORITY_MISMATCH');
  assert.equal(auth.assignment('child-worker'), null);
  auth.assign({ bySessionId: 'root-1', targetSessionId: 'child-mgr', tier: 'worker' });
  assert.equal(auth.getVerdict('child-mgr').actor.role, 'tier3');
  assert.equal(guards[0]({ agent: child, name: 'harness_query', arguments: {} }), undefined);
  assert.equal(guards[0]({ agent: grandchild, name: 'harness_query', arguments: {} }).info.code, 'AUTHORITY_MISMATCH');
  assert.throws(() => auth.assign({ bySessionId: 'child-mgr', targetSessionId: 'child-worker', tier: 'worker' }), /verified Tier 1 root or Tier 2 manager/);
});

test('without the real tools.guard the adapter claims no enforcement and grants nothing', () => {
  const auth = applyDshAuthority({ get: () => undefined, on() {}, effect() {} });
  assert.equal(auth.enforceable, false);
  assert.equal(auth.getVerdict('root-1'), null);
  assert.throws(() => auth.assign({ bySessionId: 'root-1', targetSessionId: 'child-1', tier: 'manager' }), /guard is unavailable/);
});

test('Tier 1.5 bonds need two durable workspace confirmations; pending grants no scope and revoke is immediate', () => {
  const rootA = workspace('experimental', 'Experimental Harness');
  const rootB = workspace('website', 'Website Harness');
  const ka = makeKernel(rootA);
  const kb = makeKernel(rootB);
  const proposed = ka.proposeBond({ bondId: 'bond-ab', bySessionId: 'root-a', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' });
  assert.equal(proposed.status, 'pending');
  let projection = projectTier15Bonds([ka, kb]);
  let bond = projection.bonds.find((row) => row.id === 'bond-ab');
  assert.equal(bond.status, 'pending');
  assert.deepEqual(bond.missing, ['led']);
  assert.equal(bond.leaderConfirms, true);
  assert.equal(bond.ledConfirms, false);
  assert.deepEqual(projection.workspaces.find((w) => w.id === 'experimental').leads, []);
  assert.equal(projection.workspaces.find((w) => w.id === 'website').ledBy, null);
  let va = ka.resolve({ sessionId: 'root-a', depth: 0, parentSession: null });
  let vb = kb.resolve({ sessionId: 'root-b', depth: 0, parentSession: null });
  assert.deepEqual(effectiveScopeFor(va, projection), ['workspace:experimental'], 'pending gives no cross-workspace scope');
  assert.deepEqual(effectiveScopeFor(vb, projection), ['workspace:website']);
  // Only the led workspace's own verified root can add its half.
  assert.throws(() => kb.confirmBond({ bondId: 'bond-ab', bySessionId: 'unbound-child', byDepth: 1, byParentSession: 'root-b', leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' }), /verified local Tier 1 root/);
  assert.equal(kb.confirmBond({ bondId: 'bond-ab', bySessionId: 'root-b', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' }).status, 'pending');
  projection = projectTier15Bonds([makeKernel(rootB), makeKernel(rootA)]);
  bond = projection.bonds.find((row) => row.id === 'bond-ab');
  assert.equal(bond.status, 'active');
  assert.equal(bond.leaderConfirms, true);
  assert.equal(bond.ledConfirms, true);
  assert.equal(typeof bond.since, 'number');
  assert.deepEqual(projection.workspaces.find((w) => w.id === 'experimental').leads, ['website']);
  assert.equal(projection.workspaces.find((w) => w.id === 'website').ledBy, 'experimental');
  assert.deepEqual(effectiveScopeFor(va, projection), ['workspace:experimental', 'workspace:website']);
  assert.deepEqual(effectiveScopeFor(vb, projection), ['workspace:website'], 'the led root does not gain the leader workspace');
  assert.throws(() => kb.confirmBond({ bondId: 'bond-ab', bySessionId: 'root-b', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' }), /already consented/);
});

test('Tier 1.5 revoke by either side unwinds active edge immediately and persists across fresh kernels', () => {
  const rootA = workspace('experimental');
  const rootB = workspace('website');
  const ka = makeKernel(rootA);
  const kb = makeKernel(rootB);
  ka.proposeBond({ bondId: 'bond-ab', bySessionId: 'root-a', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' });
  kb.confirmBond({ bondId: 'bond-ab', bySessionId: 'root-b', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' });
  let projection = projectTier15Bonds([ka, kb]);
  assert.equal(projection.bonds[0].status, 'active');
  const va = ka.resolve({ sessionId: 'root-a', depth: 0, parentSession: null });
  assert.deepEqual(effectiveScopeFor(va, projection), ['workspace:experimental', 'workspace:website']);
  const revoked = kb.revokeTier15Bond({ bondId: 'bond-ab', bySessionId: 'root-b', byDepth: 0, reason: 'withdraw consent' });
  assert.equal(revoked.status, 'revoked');
  projection = projectTier15Bonds([ka, kb]);
  assert.equal(projection.bonds[0].status, 'invalid');
  assert.equal(projection.bonds[0].reason, 'revoked');
  assert.deepEqual(projection.workspaces.find((w) => w.id === 'experimental').leads, []);
  assert.equal(projection.workspaces.find((w) => w.id === 'website').ledBy, null);
  assert.deepEqual(effectiveScopeFor(va, projection), ['workspace:experimental'], 'revoked bond loses cross-workspace scope immediately');
  const fresh = projectTier15Bonds([makeKernel(rootA), makeKernel(rootB)]);
  assert.equal(fresh.bonds[0].status, 'invalid');
  assert.equal(fresh.bonds[0].reason, 'revoked');
  assert.deepEqual(fresh.workspaces.find((w) => w.id === 'experimental').leads, []);
  assert.throws(() => kb.confirmBond({ bondId: 'bond-ab', bySessionId: 'root-b', byDepth: 0, leaderWorkspaceId: 'experimental', ledWorkspaceId: 'website' }), /already consented|revoked/);
});

test('pure topology is the sole structural validator for self, cycles, conflicts and one-level bonds', () => {
  const mk = (ids) => {
    const map = {};
    for (const id of ids) map[id] = makeKernel(workspace(id));
    return map;
  };
  const pair = (a, b, bondId, leader, led) => {
    a.proposeBond({ bondId, bySessionId: `root-${leader}`, byDepth: 0, leaderWorkspaceId: leader, ledWorkspaceId: led });
    b.confirmBond({ bondId, bySessionId: `root-${led}`, byDepth: 0, leaderWorkspaceId: leader, ledWorkspaceId: led });
  };
  // Self bond: one workspace cannot be its own separate confirming party; topology marks invalid.
  const self = mk(['alpha']);
  self.alpha.proposeBond({ bondId: 'self', bySessionId: 'root-alpha', byDepth: 0, leaderWorkspaceId: 'alpha', ledWorkspaceId: 'alpha' });
  let p = projectTier15Bonds([self.alpha]);
  assert.equal(p.bonds.find((x) => x.id === 'self').status, 'invalid');
  assert.equal(p.bonds.find((x) => x.id === 'self').reason, 'self-bond');
  // Two-sided cycle alpha -> beta -> alpha: topology invalidates both.
  const cycle = mk(['alpha', 'beta']);
  pair(cycle.alpha, cycle.beta, 'ab', 'alpha', 'beta');
  pair(cycle.beta, cycle.alpha, 'ba', 'beta', 'alpha');
  p = projectTier15Bonds(Object.values(cycle));
  assert.deepEqual(p.bonds.map((x) => [x.id, x.status, x.reason]), [['ab', 'invalid', 'leader-is-led'], ['ba', 'invalid', 'leader-is-led']]);
  assert.deepEqual(p.workspaces.flatMap((w) => w.leads), []);
  // Conflicting leaders for gamma: both candidates invalid, no arbitrary winner.
  const conflict = mk(['alpha', 'beta', 'gamma']);
  pair(conflict.alpha, conflict.gamma, 'ag', 'alpha', 'gamma');
  pair(conflict.beta, conflict.gamma, 'bg', 'beta', 'gamma');
  p = projectTier15Bonds(Object.values(conflict));
  assert.equal(p.bonds.every((x) => x.status === 'invalid' && x.reason === 'conflicting-leaders'), true);
  assert.equal(p.workspaces.find((w) => w.id === 'gamma').ledBy, null);
  // One-level: alpha -> beta active; beta -> gamma refused because beta is itself led.
  const chain = mk(['alpha', 'beta', 'gamma']);
  pair(chain.alpha, chain.beta, 'ab', 'alpha', 'beta');
  pair(chain.beta, chain.gamma, 'bg', 'beta', 'gamma');
  p = projectTier15Bonds(Object.values(chain));
  assert.equal(p.bonds.find((x) => x.id === 'ab').status, 'active');
  assert.equal(p.bonds.find((x) => x.id === 'bg').status, 'invalid');
  assert.equal(p.bonds.find((x) => x.id === 'bg').reason, 'leader-is-led');
  assert.deepEqual(p.workspaces.find((w) => w.id === 'alpha').leads, ['beta']);
  assert.deepEqual(p.workspaces.find((w) => w.id === 'beta').leads, []);
  // Inconsistent direction records are integrity-invalid, not an active edge.
  const mismatch = mk(['alpha', 'beta']);
  mismatch.alpha.proposeBond({ bondId: 'ab', bySessionId: 'root-alpha', byDepth: 0, leaderWorkspaceId: 'alpha', ledWorkspaceId: 'beta' });
  mismatch.beta.confirmBond({ bondId: 'ab', bySessionId: 'root-beta', byDepth: 0, leaderWorkspaceId: 'beta', ledWorkspaceId: 'alpha' });
  p = projectTier15Bonds(Object.values(mismatch));
  assert.equal(p.bonds[0].status, 'invalid');
  assert.equal(p.bonds[0].reason, 'conflicting-bond-direction');
  assert.deepEqual(p.workspaces.flatMap((w) => w.leads), []);
  // Distinct durable workspace identities: same id at two roots refuses projection.
  assert.throws(() => projectTier15Bonds([makeKernel(workspace('alpha')), makeKernel(workspace('alpha'))]), /Duplicate workspace identity/);
});
