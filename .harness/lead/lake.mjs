// The lake: durable human intake, deterministic decomposition and routing,
// zero-token waiting, bounded event-driven drain and cost-aware admission.
// Raw submissions are immutable ledger files; work state is an event fold.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LEDGER, STATE, withLock } from '../core/util.mjs';

const PIPES = [STATE, LEDGER];
const hash = (text, n = 16) => createHash('sha256').update(text).digest('hex').slice(0, n);
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const round = (value) => Math.round(value * 1e6) / 1e6;
const compact = (text, n = 120) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'for', 'in', 'on', 'with', 'please', 'also', 'it', 'this', 'that', 'is', 'be', 'as', 'at', 'by']);

// Generic defaults only. Project/workspace domains, their named owners, and
// their role/workspace lineage are supplied as data in policy.owners.
export const DEFAULT_OWNERS = Object.freeze({
  general: Object.freeze({ name: 'general-owner', role: 'tier2-manager', workspace: 'root' }),
  core: Object.freeze({ name: 'core-owner', role: 'tier2-manager', workspace: 'root' }),
  authority: Object.freeze({ name: 'authority-owner', role: 'tier2-manager', workspace: 'root' }),
  economy: Object.freeze({ name: 'economy-owner', role: 'tier2-manager', workspace: 'root' }),
  verification: Object.freeze({ name: 'proof-owner', role: 'tier2-manager', workspace: 'root' }),
  ui: Object.freeze({ name: 'ui-owner', role: 'tier2-manager', workspace: 'root' }),
  docs: Object.freeze({ name: 'docs-owner', role: 'tier2-manager', workspace: 'root' }),
});

export const DEFAULT_POLICY = Object.freeze({
  maxActive: 3, maxUsd: 10, softRatio: 0.6, highLoadThreshold: 5, maxAttempts: 3,
  minQuality: 0.9, escalationStep: 0.05, leaseMs: 300000,
  rootTier1: 'tier1-root', owners: DEFAULT_OWNERS,
  routes: Object.freeze([
    Object.freeze({ name: 'economy', quality: 0.9, usd: 0.02, tokens: 1000 }),
    Object.freeze({ name: 'standard', quality: 0.92, usd: 0.05, tokens: 1200, preferred: true }),
    Object.freeze({ name: 'strong', quality: 0.99, usd: 0.2, tokens: 2000 }),
  ]),
  ceilingsByWorkspace: Object.freeze({}),
});

function policyOf(base = {}, over = {}) {
  const a = { ...DEFAULT_POLICY, ...base, ...over };
  a.routes = over.routes ?? base.routes ?? DEFAULT_POLICY.routes;
  a.ceilingsByWorkspace = { ...(DEFAULT_POLICY.ceilingsByWorkspace), ...(base.ceilingsByWorkspace ?? {}), ...(over.ceilingsByWorkspace ?? {}) };
  a.owners = { ...DEFAULT_OWNERS, ...(base.owners ?? {}), ...(over.owners ?? {}) };
  return a;
}

function splitDemandTexts(raw) {
  const out = [];
  for (const rawLine of String(raw).replace(/\r\n?/g, '\n').split('\n')) {
    let line = rawLine.trim();
    if (!line || /^```/.test(line)) continue;
    if (/^#{1,6}\s+/.test(line)) {
      line = line.replace(/^#{1,6}\s+/, '').trim();
      if (/^(?:tasks?|requirements?|goals?|todos?|demands?|work)$/i.test(line)) continue;
    }
    const bullet = line.match(/^(?:[-*+•]\s+|\[[ xX]\]\s*|\d+[.)]\s+)/);
    if (bullet) line = line.slice(bullet[0].length).trim();
    if (!line || /^[A-Za-z][A-Za-z /&-]{0,38}:\s*$/.test(line)) continue;
    let parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9\[(@#])(?!(?:Evidence|Done when|Acceptance|Accept|Proven by|Verified by|Proof|Depends on|Requires)\b)/u).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 1) parts = line.split(/\s+;\s+(?=[A-Za-z])/u).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) if (part) out.push(part);
  }
  return out.length ? out : [String(raw).trim()];
}

export function inferDomain(text) {
  const t = String(text).toLowerCase();
  if (/\b(?:authority|tier ?1\.5|bond|topology|role|identity|workspace record)\b/.test(t)) return 'authority';
  if (/\b(?:cost|budget|economy|token|spend|price|usage|billing)\b/.test(t)) return 'economy';
  if (/\b(?:ui|panel|dock|screen|visual|render|appearance|layout)\b/.test(t)) return 'ui';
  if (/\b(?:test|tests|proof|verify|verification|regression|acceptance)\b/.test(t)) return 'verification';
  if (/\b(?:docs|documentation|readme|notes?|guide)\b/.test(t)) return 'docs';
  return 'core';
}

/** Control/acknowledgement chatter is not a task; every substantive human message is. */
export function isTaskText(text) {
  const t = String(text ?? '').trim();
  if (!t) return false;
  if (/^(?:harness\s+(?:on|off|working)|stop|pause|resume|continue|go on|ok(?:ay)?|yes|no|thanks?|thank you)[.!]*$/i.test(t)) return false;
  if (/^\/(?:fixme|compact|clear)\b/i.test(t)) return false;
  return true;
}

function priorityOf(text) {
  let p = 2;
  const explicit = [...text.matchAll(/\b(?:priority\s*[:=]?\s*)?P([0-3])\b/gi)].map((m) => Number(m[1]));
  const word = text.match(/\bpriority\s*[:=]?\s*(urgent|high|normal|medium|low)\b/i)?.[1]?.toLowerCase();
  if (word === 'urgent') explicit.push(0); else if (word === 'high') explicit.push(1); else if (word === 'low') explicit.push(3);
  const t = text.toLowerCase();
  if (/\b(?:urgent|asap|immediately|critical|blocker|top priority|right now)\b/.test(t)) explicit.push(0);
  else if (/\b(?:high priority|important)\b/.test(t)) explicit.push(1);
  else if (/\b(?:low priority|someday|backlog|when possible)\b/.test(t)) explicit.push(3);
  if (explicit.length) p = Math.min(...explicit);
  return p;
}

function canonicalOf(work) {
  return work.toLowerCase().normalize('NFKC').replace(/[`*_>#]/g, ' ').replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:please|kindly|can you|could you|would you|i need you to|i want you to|we need to|we should)\s+/u, '')
    .replace(/\b(?:please|thanks|thank you)\b/gu, '').replace(/\s+/g, ' ').trim();
}

export function decompose({ text, context = {}, seq = 0, owners = DEFAULT_OWNERS, rootTier1 = DEFAULT_POLICY.rootTier1 } = {}) {
  const parts = splitDemandTexts(text);
  const result = [];
  for (const [index, part] of parts.entries()) {
    const lower = part.toLowerCase();
    let work = part;
    const wsMatch = part.match(/\[(?:workspace|ws)\s*:\s*([a-z0-9][a-z0-9._-]*)\]/i) ?? part.match(/@(?:workspace|ws)\s*:\s*([a-z0-9][a-z0-9._-]*)/i);
    const domainMatch = part.match(/\[domain\s*:\s*([a-z0-9][a-z0-9._-]*)\]/i) ?? part.match(/@domain\s*:\s*([a-z0-9][a-z0-9._-]*)/i);
    const acceptanceMatch = part.match(/\b(?:acceptance|accept|evidence|done when|proven by|verified by|proof)\s*:\s*(.+?)(?=(?:\s+\[(?:workspace|ws|domain|priority|depends on|after|then)\s*:)|(?:\s+@(?:workspace|ws|domain)\s*:)|$)/i);
    const dependencyRefs = [];
    const depMatch = part.match(/\b(?:depends on|after|requires)\s+((?:#\d+\s*(?:,|and)?\s*)+)/i);
    if (depMatch) for (const m of depMatch[1].matchAll(/#(\d+)/g)) dependencyRefs.push(Number(m[1]) - 1);
    if (/^(?:then|next)\b/i.test(part) && index > 0) dependencyRefs.push(index - 1);
    work = work.replace(/\[(?:workspace|ws|domain|priority|depends on|after|then|decision)\s*:[^\]]*\]/gi, ' ')
      .replace(/@(?:workspace|ws|domain)\s*:\s*[a-z0-9._-]+/gi, ' ')
      .replace(/\b(?:depends on|after|requires)\s+(?:#\d+\s*(?:,|and)?\s*)+/gi, ' ')
      .replace(/\b(?:acceptance|accept|evidence|done when|proven by|verified by|proof)\s*:\s*[^\[\]]+$/i, ' ')
      .replace(/\bpriority\s*[:=]?\s*(?:urgent|high|normal|medium|low)\b/gi, ' ')
      .replace(/\b(?:urgent|high|normal|medium|low)\s+priority\s*:?\s*/gi, ' ')
      .replace(/\bP[0-3]\b/gi, ' ').replace(/^(?:then|next)\s+/i, '').replace(/\[\s*(?:decision|objective)\s*\]/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s.,;:!-]+|[\s.,;:!-]+$/g, '').trim();
    if (!work) work = part.trim();
    const domain = domainMatch?.[1] ?? context.domain ?? inferDomain(part);
    const configured = owners?.[domain] ?? { name: `${domain}-owner`, role: 'owner', workspace: null };
    const ownerRecord = typeof configured === 'string' ? { name: configured, role: 'owner', workspace: null } : configured;
    const owner = ownerRecord.name ?? `${domain}-owner`;
    const workspace = wsMatch?.[1] ?? context.workspace ?? ownerRecord.workspace ?? 'root';
    const priority = priorityOf(part);
    const kind = /\b(?:eventually|long[- ]term|long[- ]running|ongoing|continuously|over the next|roadmap|milestone|programme|program)\b|\bkeep [^.]{1,60}\b(?:going|until|updated|synced)\b/i.test(part) ? 'objective' : 'task';
    const needsAuthority = /\b(?:decide whether|choose between|needs? (?:human|root|authority) (?:decision|approval)|requires? (?:human|root|authority) (?:decision|approval)|which .{1,60} should (?:we|i|you) (?:choose|pick|use))\b/i.test(part) || /\[\s*decision\s*\]/i.test(part) || /^\s*decide\s*:/i.test(part);
    const explicitAcceptance = acceptanceMatch ? acceptanceMatch[1].trim().replace(/\s+/g, ' ') : '';
    const acceptance = explicitAcceptance || `Owner records executable proof that the delivered result satisfies: ${compact(work, 120)}`;
    const canonical = canonicalOf(work) || `raw ${hash(part)}`;
    const tokens = [...new Set(canonical.split(' ').filter((w) => w && !STOP.has(w)))];
    result.push({ index, text: part, work, canonical, tokens, priority, kind, workspace, domain, owner, ownerRole: ownerRecord.role ?? 'owner', lineageActor: rootTier1, needsAuthority, acceptance, dependencyRefs: [...new Set(dependencyRefs.filter((n) => Number.isInteger(n) && n >= 0 && n < index))] });
  }
  return result;
}

export class Lake {
  constructor({ stateDir = path.join(STATE, 'lake'), ledgerDir = path.join(LEDGER, 'lake'), now = () => Date.now(), policy = {} } = {}) {
    this.stateDir = path.resolve(stateDir);
    this.ledgerDir = path.resolve(ledgerDir);
    this.inboxDir = path.join(this.ledgerDir, 'inbox');
    this.eventsFile = path.join(this.stateDir, 'events.jsonl');
    this.nowFn = now;
    this.policyFile = path.join(this.ledgerDir, 'policy.json');
    let installed = {};
    try {
      const raw = fs.readFileSync(this.policyFile, 'utf8');
      installed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (!installed || typeof installed !== 'object' || Array.isArray(installed)) throw new Error('policy must be a JSON object');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Lake policy ${this.policyFile} is invalid: ${error.message}`);
      installed = {};
    }
    this.basePolicy = { ...installed, ...policy };
  }
  /** Re-read installed runtime policy data (owners/workers/budget); code defaults stay generic. */
  reloadPolicy() {
    let installed = {};
    try {
      const raw = fs.readFileSync(this.policyFile, 'utf8');
      installed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (!installed || typeof installed !== 'object' || Array.isArray(installed)) throw new Error('policy must be a JSON object');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Lake policy ${this.policyFile} is invalid: ${error.message}`);
    }
    this.basePolicy = installed;
    return this.basePolicy;
  }
  nowMs() { const v = this.nowFn(); return typeof v === 'number' ? v : Date.parse(v); }
  iso(value) { if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return new Date(Date.parse(value)).toISOString(); const n = finite(value) ?? this.nowMs(); return new Date(n).toISOString(); }

  _inbox() {
    let names = [];
    try { names = fs.readdirSync(this.inboxDir).filter((n) => n.endsWith('.json')); } catch { return []; }
    const rows = names.sort().map((name) => {
      const raw = fs.readFileSync(path.join(this.inboxDir, name), 'utf8');
      const row = JSON.parse(raw);
      if (!row || row.v !== 1 || typeof row.id !== 'string' || typeof row.text !== 'string') throw new Error(`lake inbox record is damaged: ${name}`);
      return row;
    });
    return rows.sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : 1));
  }
  _writeRaw(record) {
    fs.mkdirSync(this.inboxDir, { recursive: true });
    const final = path.join(this.inboxDir, `${record.id.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
    if (fs.existsSync(final)) return { file: final, existing: JSON.parse(fs.readFileSync(final, 'utf8')) };
    const tmp = `${final}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    const fd = fs.openSync(tmp, 'wx');
    try { fs.writeFileSync(fd, JSON.stringify(record, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, final);
    return { file: final, existing: null };
  }
  _events() { try { return fs.readFileSync(this.eventsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } }
  _appendEvent(event) {
    fs.mkdirSync(this.stateDir, { recursive: true });
    const fd = fs.openSync(this.eventsFile, 'a');
    try { fs.writeSync(fd, JSON.stringify(event) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  _lock(fn) { fs.mkdirSync(this.stateDir, { recursive: true }); return withLock('lake-events', fn, { dir: this.stateDir }); }

  /** Atomic durable raw intake. A stable dedupeKey is idempotent across retries/restarts. */
  submit({ text, source = 'human', at, dedupeKey, context = {}, id } = {}) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('submit needs the raw task words.');
    return this._lock(() => {
      const rows = this._inbox();
      const key = dedupeKey === undefined || dedupeKey === null ? null : String(dedupeKey);
      if (key) { const known = rows.find((r) => r.dedupeKey === key); if (known) return { submission: known, duplicate: true }; }
      if (id) { const known = rows.find((r) => r.id === id); if (known) { if (known.text !== text) throw new Error(`submission id ${id} already holds different words`); return { submission: known, duplicate: true }; } }
      const seq = rows.reduce((n, r) => Math.max(n, r.seq || 0), 0) + 1;
      const record = {
        v: 1, id: id || (key ? `S-${hash(key, 12)}` : `S-${String(seq).padStart(6, '0')}`), seq,
        at: this.iso(at), source: String(source || 'human'), text, raw: true, status: 'recorded',
        dedupeKey: key, context: context && typeof context === 'object' ? context : {},
      };
      const written = this._writeRaw(record);
      if (written.existing && written.existing.text !== record.text) throw new Error(`submission id ${record.id} already holds different words`);
      return { submission: written.existing ?? record, duplicate: !!written.existing };
    });
  }

  _build(policy) {
    const submissions = this._inbox();
    const items = new Map(), byCanonical = new Map(), demands = [], local = new Map();
    let merged = 0, expanded = 0;
    for (const sub of submissions) {
      const parts = decompose({ text: sub.text, context: sub.context || {}, seq: sub.seq, owners: policy.owners, rootTier1: policy.rootTier1 });
      const ids = [];
      for (const part of parts) {
        const demandId = `D-${String(sub.seq).padStart(6, '0')}-${String(part.index + 1).padStart(2, '0')}`;
        const exact = byCanonical.get(part.canonical);
        if (exact) {
          const item = items.get(exact);
          item.demands.push(demandId); item.mergeCount += 1; item.priority = Math.min(item.priority, part.priority);
          item.sources = [...new Set([...item.sources, sub.id])]; item.needsAuthority = item.needsAuthority || part.needsAuthority;
          if (!item.acceptanceExplicit && part.acceptance && !part.acceptance.startsWith('Owner records executable proof')) { item.acceptance = part.acceptance; item.acceptanceExplicit = true; }
          const deps = part.dependencyRefs.map((n) => ids[n]).filter(Boolean);
          for (const dep of deps) if (!item.dependencies.includes(dep)) item.dependencies.push(dep);
          demands.push({ id: demandId, submissionId: sub.id, index: part.index, text: part.text, canonical: part.canonical, itemId: exact, merged: true });
          ids.push(exact); merged += 1; continue;
        }
        let parent = null;
        for (const candidate of items.values()) {
          if (candidate.tokens.length < 2 || candidate.tokens.length >= part.tokens.length) continue;
          if (candidate.tokens.every((t) => part.tokens.includes(t)) && (!parent || candidate.tokens.length > parent.tokens.length)) parent = candidate;
        }
        const itemId = `W-${String(sub.seq).padStart(6, '0')}-${String(part.index + 1).padStart(2, '0')}`;
        const deps = part.dependencyRefs.map((n) => ids[n]).filter(Boolean);
        if (parent) expanded += 1;
        const item = {
          id: itemId, submissionId: sub.id, demandId, text: part.work, rawDemand: part.text, source: sub.source, createdAt: sub.at, seq: sub.seq, order: items.size,
          priority: part.priority, kind: part.kind, workspace: part.workspace, domain: part.domain, owner: part.owner, ownerRole: part.ownerRole, lineageActor: part.lineageActor, rootTier1: policy.rootTier1,
          dependencies: [...new Set(deps)], needsAuthority: part.needsAuthority, acceptance: part.acceptance, acceptanceExplicit: !!part.acceptance && !part.acceptance.startsWith('Owner records executable proof'),
          canonical: part.canonical, rootKey: parent ? parent.rootKey : part.canonical, tokens: part.tokens,
          expansionOf: parent ? parent.id : null, rootOriginId: parent ? (parent.rootOriginId ?? parent.id) : itemId,
          demands: [demandId], mergeCount: 0, sources: [sub.id],
          status: part.needsAuthority ? 'needs-authority' : 'queued', attempts: 0, failures: 0, estimateUsd: 0, estimateTokens: 0,
          actualUsd: 0, actualTokens: 0, usdKnown: 0, tokensKnown: 0, usdUnknown: 0, tokensUnknown: 0,
          chargedUsd: 0, chargedTokens: 0, history: [], evidence: [], lastError: null, activeLease: null, decision: null,
        };
        items.set(itemId, item); byCanonical.set(part.canonical, itemId); ids.push(itemId);
        demands.push({ id: demandId, submissionId: sub.id, index: part.index, text: part.text, canonical: part.canonical, itemId, merged: false });
      }
      local.set(sub.id, ids);
    }
    const state = { submissions, demands, items, active: new Map(), merged, expanded, events: this._events() };
    for (const event of state.events) {
      const item = items.get(event.itemId);
      if (!item) continue;
      if (event.type === 'lease') {
        if (state.active.has(event.leaseId)) continue;
        item.attempts = event.attempt; item.status = 'running'; item.activeLease = event.leaseId; item.worker = event.worker; item.route = event.route;
        item.estimateUsd += event.estimate.usd; item.estimateTokens += event.estimate.tokens;
        item.chargedUsd += event.estimate.usd; item.chargedTokens += event.estimate.tokens;
        state.active.set(event.leaseId, { ...event });
      } else if (event.type === 'result') {
        const lease = state.active.get(event.leaseId);
        if (!lease) continue;
        state.active.delete(event.leaseId); item.activeLease = null;
        const actualUsd = finite(event.actualUsd), actualTokens = finite(event.actualTokens);
        item.chargedUsd = Math.max(0, item.chargedUsd - lease.estimate.usd); item.chargedTokens = Math.max(0, item.chargedTokens - lease.estimate.tokens);
        if (actualUsd !== null) { item.actualUsd += actualUsd; item.chargedUsd += actualUsd; item.usdKnown += 1; } else { item.chargedUsd += lease.estimate.usd; item.usdUnknown += 1; }
        if (actualTokens !== null) { item.actualTokens += actualTokens; item.chargedTokens += actualTokens; item.tokensKnown += 1; } else { item.chargedTokens += lease.estimate.tokens; item.tokensUnknown += 1; }
        const record = { attempt: lease.attempt, route: lease.route, worker: lease.worker, estimate: lease.estimate, actualUsd, actualTokens, outcome: event.outcome, at: event.at, evidence: event.evidence || '', error: event.error || null };
        item.history.push(record);
        if (event.outcome === 'accepted') { item.status = 'completed'; item.completedAt = event.at; item.evidence.push({ at: event.at, text: event.evidence, by: lease.worker, route: lease.route, quality: finite(event.quality) }); }
        else { item.failures += 1; item.lastError = event.error || 'worker failed'; item.status = event.canRetry ? 'queued' : 'failed'; }
      } else if (event.type === 'lease-expired') {
        const lease = state.active.get(event.leaseId);
        if (!lease) continue;
        state.active.delete(event.leaseId); item.activeLease = null;
        item.failures += 1; item.lastError = 'lease expired'; item.usdUnknown += 1; item.tokensUnknown += 1;
        item.history.push({ attempt: lease.attempt, route: lease.route, worker: lease.worker, estimate: lease.estimate, actualUsd: null, actualTokens: null, outcome: 'expired', at: event.at });
        item.status = event.canRetry ? 'queued' : 'failed';
      } else if (event.type === 'decision') { item.decision = { at: event.at, by: event.by || 'human', text: event.decision || '' }; if (item.status === 'needs-authority') item.status = 'queued'; }
      else if (event.type === 'cancel') {
        const lease = event.leaseId ? state.active.get(event.leaseId) : null;
        if (lease) {
          state.active.delete(event.leaseId); item.activeLease = null; item.usdUnknown += 1; item.tokensUnknown += 1;
          item.history.push({ attempt: lease.attempt, route: lease.route, worker: lease.worker, estimate: lease.estimate, actualUsd: null, actualTokens: null, outcome: 'cancelled', at: event.at });
        }
        if (!['completed', 'failed', 'cancelled'].includes(item.status)) { item.status = 'cancelled'; item.cancel = { at: event.at, by: event.by || 'human', reason: event.reason || '' }; }
      }
    }
    return state;
  }

  snapshot({ policy } = {}) { return this._build(policyOf(this.basePolicy, policy)); }

  _depState(item, items) {
    return item.dependencies.map((id) => ({ id, status: items.get(id)?.status ?? 'missing' }));
  }
  _readyCandidates(state) {
    return [...state.items.values()].filter((i) => i.status === 'queued' && i.dependencies.every((d) => state.items.get(d)?.status === 'completed'))
      .sort((a, b) => a.priority - b.priority || a.seq - b.seq || a.order - b.order);
  }
  _charged(state) {
    let usd = 0, tokens = 0; const byWorkspace = {};
    for (const item of state.items.values()) {
      usd += item.chargedUsd; tokens += item.chargedTokens;
      const w = byWorkspace[item.workspace] ??= { usd: 0, tokens: 0 }; w.usd += item.chargedUsd; w.tokens += item.chargedTokens;
    }
    return { usd, tokens, byWorkspace };
  }

  /** Event-driven scheduler step: leases at most one ready item, or reports why nothing starts. */
  tick({ worker = 'owner-runner', policy: over = {} } = {}) {
    return this._lock(() => {
      const policy = policyOf(this.basePolicy, over), at = this.nowMs();
      let state = this._build(policy);
      let expired = 0;
      for (const lease of state.active.values()) if (finite(lease.leaseUntil) !== null && lease.leaseUntil <= at) {
        this._appendEvent({ v: 1, type: 'lease-expired', at: new Date(at).toISOString(), leaseId: lease.leaseId, itemId: lease.itemId, canRetry: lease.attempt < policy.maxAttempts });
        expired += 1;
      }
      if (expired) state = this._build(policy);
      if (state.active.size >= policy.maxActive) return { started: false, waiting: 'capacity', active: state.active.size, expired };
      const ready = this._readyCandidates(state);
      if (!ready.length) {
        const pendingDeps = [...state.items.values()].filter((i) => i.status === 'queued' && !ready.includes(i)).length;
        const authority = [...state.items.values()].filter((i) => i.status === 'needs-authority').length;
        return { started: false, waiting: pendingDeps ? 'dependencies' : authority ? 'authority' : 'idle', ready: 0, authority, pendingDeps, expired };
      }
      const item = ready[0];
      const requiredQuality = Math.min(Math.max(...policy.routes.map((r) => r.quality)), policy.minQuality + policy.escalationStep * item.attempts);
      const eligible = policy.routes.filter((r) => r.quality + 1e-9 >= requiredQuality).sort((a, b) => a.usd - b.usd || a.tokens - b.tokens);
      if (!eligible.length) return { started: false, waiting: 'no-qualified-route', itemId: item.id, requiredQuality, expired };
      const charged = this._charged(state);
      const highLoad = ready.length + state.active.size >= policy.highLoadThreshold || (Number.isFinite(policy.maxUsd) && policy.maxUsd > 0 && charged.usd / policy.maxUsd >= policy.softRatio);
      const preferred = eligible.find((r) => r.preferred);
      const route = highLoad || !preferred ? eligible[0] : preferred;
      const ceiling = finite(policy.ceilingsByWorkspace[item.workspace]);
      const workspaceCharged = charged.byWorkspace[item.workspace]?.usd ?? 0;
      if ((Number.isFinite(policy.maxUsd) && charged.usd + route.usd > policy.maxUsd + 1e-12) || (ceiling !== null && workspaceCharged + route.usd > ceiling + 1e-12)) {
        const which = ceiling !== null && workspaceCharged + route.usd > ceiling + 1e-12 ? 'workspace-budget' : 'budget';
        return { started: false, waiting: which, itemId: item.id, route: route.name, estimateUsd: route.usd, chargedUsd: round(charged.usd), expired };
      }
      const attempt = item.attempts + 1, leaseId = `L-${item.id}-${attempt}`;
      const event = { v: 1, type: 'lease', at: new Date(at).toISOString(), nowMs: at, leaseId, itemId: item.id, worker, attempt, route: route.name, quality: route.quality, estimate: { usd: route.usd, tokens: route.tokens }, leaseUntil: at + policy.leaseMs, highLoad };
      this._appendEvent(event);
      const lease = { leaseId, itemId: item.id, worker, attempt, route: route.name, quality: route.quality, estimate: event.estimate, at: event.at, leaseUntil: event.leaseUntil, highLoad, owner: item.owner, ownerRole: item.ownerRole, lineageActor: item.lineageActor, rootTier1: item.rootTier1, workspace: item.workspace, domain: item.domain, priority: item.priority, acceptance: item.acceptance, text: item.text, rawDemand: item.rawDemand, dependencies: item.dependencies, expansionOf: item.expansionOf };
      return { started: true, lease, item, ready: ready.length, chargedUsd: round(charged.usd), expired };
    });
  }

  /** Record a worker result/failure against its lease. Accepted work requires evidence. */
  recordResult({ leaseId, outcome = 'accepted', evidence = '', error = null, actualUsd, actualTokens, quality, at, retryable = true, policy: over = {} } = {}) {
    return this._lock(() => {
      const policy = policyOf(this.basePolicy, over), state = this._build(policy), lease = state.active.get(leaseId);
      if (!lease) throw new Error(`No active lease "${leaseId}".`);
      if (outcome !== 'accepted' && outcome !== 'failed') throw new Error('result outcome must be accepted or failed.');
      if (outcome === 'accepted' && !String(evidence || '').trim()) throw new Error('An accepted result needs acceptance evidence.');
      const attempt = lease.attempt, canRetry = outcome === 'failed' && retryable !== false && attempt < policy.maxAttempts;
      const event = { v: 1, type: 'result', at: this.iso(at), leaseId, itemId: lease.itemId, outcome, evidence: outcome === 'accepted' ? String(evidence) : '', error: outcome === 'failed' ? String(error || 'worker failed') : null, actualUsd: finite(actualUsd), actualTokens: finite(actualTokens), quality: finite(quality), canRetry };
      this._appendEvent(event);
      return { ok: true, itemId: lease.itemId, outcome, status: outcome === 'accepted' ? 'completed' : canRetry ? 'queued' : 'failed', attempt, canRetry };
    });
  }
  fail(leaseId, error, extra = {}) { return this.recordResult({ ...extra, leaseId, outcome: 'failed', error }); }

  /** Human/root resolves an item that was held for authority; it returns to the owner queue. */
  decide(itemId, decision, { by = 'human', at, policy: over = {} } = {}) {
    return this._lock(() => {
      const policy = policyOf(this.basePolicy, over), state = this._build(policy), item = state.items.get(itemId);
      if (!item) throw new Error(`No work item "${itemId}".`);
      if (!String(decision || '').trim()) throw new Error('decide needs the authority decision.');
      this._appendEvent({ v: 1, type: 'decision', at: this.iso(at), itemId, by, decision: String(decision) });
      return { ok: true, itemId, status: item.status === 'needs-authority' ? 'queued' : item.status };
    });
  }

  /** Cancel queued work or a running lease. A resident runner kills the child on this durable event. */
  cancel(target, { by = 'human', reason = '', at, policy: over = {} } = {}) {
    return this._lock(() => {
      const policy = policyOf(this.basePolicy, over), state = this._build(policy);
      let item = state.items.get(target), lease = null;
      if (!item) { const active = state.active.get(target); if (active) { item = state.items.get(active.itemId); lease = active; } }
      if (!item) throw new Error(`No work item or active lease "${target}".`);
      if (['completed', 'failed', 'cancelled'].includes(item.status)) return { ok: true, itemId: item.id, status: item.status, already: true };
      const leaseId = lease?.leaseId ?? item.activeLease ?? null;
      this._appendEvent({ v: 1, type: 'cancel', at: this.iso(at), itemId: item.id, leaseId, by, reason: String(reason || '') });
      return { ok: true, itemId: item.id, leaseId, status: 'cancelled' };
    });
  }

  /** Async bounded drain used by real dispatchers/tests. executor(lease, item) is the only token spender. */
  async drain({ executor, worker = 'owner-runner', policy: over = {}, budgetMs = 120000 } = {}) {
    if (typeof executor !== 'function') throw new TypeError('drain needs an executor(lease, item) function.');
    const startedAt = Date.now(), running = new Map(), handled = [];
    let waiting = 'idle';
    const launch = () => {
      for (;;) {
        const step = this.tick({ worker, policy: over });
        if (!step.started) { waiting = step.waiting; break; }
        const { lease, item } = step;
        const promise = Promise.resolve().then(() => executor(lease, item))
          .then((result) => ({ leaseId: lease.leaseId, itemId: item.id, result }))
          .catch((error) => ({ leaseId: lease.leaseId, itemId: item.id, thrown: error }));
        running.set(lease.leaseId, promise);
      }
    };
    for (;;) {
      launch();
      if (!running.size) break;
      if (Date.now() - startedAt > budgetMs) { waiting = 'drain-time-limit'; break; }
      const done = await Promise.race(running.values());
      running.delete(done.leaseId);
      if (!done.thrown && done.result?.cancelled) { handled.push({ leaseId: done.leaseId, itemId: done.itemId, status: 'cancelled' }); continue; }
      if (done.thrown) {
        const res = this.recordResult({ leaseId: done.leaseId, outcome: 'failed', error: String(done.thrown.message || done.thrown), policy: over });
        handled.push({ leaseId: done.leaseId, itemId: res.itemId, status: res.status });
      } else {
        const result = done.result || {};
        const failed = result.ok === false || result.outcome === 'failed' || result.success === false;
        const actualUsd = result.actualUsd ?? result.usage?.usd, actualTokens = result.actualTokens ?? result.usage?.tokens;
        const evidence = result.evidence ?? result.result ?? result.summary ?? '';
        const res = this.recordResult({ leaseId: done.leaseId, outcome: failed ? 'failed' : 'accepted', evidence, error: result.error || null, actualUsd, actualTokens, quality: result.quality, retryable: result.retryable, policy: over });
        handled.push({ leaseId: done.leaseId, itemId: res.itemId, status: res.status });
      }
    }
    return { handled, waiting, report: this.report({ policy: over }) };
  }

  report({ policy: over = {} } = {}) {
    const state = this._build(policyOf(this.basePolicy, over));
    const workspaces = {}, routes = {};
    const counts = { total: state.items.size, queued: 0, running: state.active.size, completed: 0, failed: 0, cancelled: 0, needsAuthority: 0 };
    let estimateUsd = 0, estimateTokens = 0, actualUsd = 0, actualTokens = 0, usdKnown = 0, tokensKnown = 0, usdUnknown = 0, tokensUnknown = 0, chargedUsd = 0, chargedTokens = 0, retries = 0;
    for (const item of state.items.values()) {
      if (item.status === 'queued') counts.queued += 1; else if (item.status === 'completed') counts.completed += 1; else if (item.status === 'failed') counts.failed += 1; else if (item.status === 'cancelled') counts.cancelled += 1; else if (item.status === 'needs-authority') counts.needsAuthority += 1;
      estimateUsd += item.estimateUsd; estimateTokens += item.estimateTokens; actualUsd += item.actualUsd; actualTokens += item.actualTokens;
      usdKnown += item.usdKnown; tokensKnown += item.tokensKnown; usdUnknown += item.usdUnknown; tokensUnknown += item.tokensUnknown; chargedUsd += item.chargedUsd; chargedTokens += item.chargedTokens; retries += item.failures;
      const w = workspaces[item.workspace] ??= { items: 0, queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0, estimateUsd: 0, actualUsd: 0, usdUnknown: 0 };
      w.items += 1; if (item.status === 'queued') w.queued += 1; if (item.status === 'running') w.running += 1; if (item.status === 'completed') w.completed += 1; if (item.status === 'failed') w.failed += 1; if (item.status === 'cancelled') w.cancelled += 1;
      w.estimateUsd += item.estimateUsd; w.actualUsd += item.actualUsd; w.usdUnknown += item.usdUnknown;
      for (const h of item.history) {
        const r = routes[h.route] ??= { attempts: 0, completed: 0, failed: 0, expired: 0, estimateUsd: 0, actualUsd: 0 };
        r.attempts += 1; r.estimateUsd += h.estimate.usd; if (h.actualUsd !== null && h.actualUsd !== undefined) r.actualUsd += h.actualUsd;
        if (h.outcome === 'accepted') r.completed += 1; else if (h.outcome === 'expired') r.expired += 1; else r.failed += 1;
      }
    }
    for (const w of Object.values(workspaces)) { w.estimateUsd = round(w.estimateUsd); w.actualUsd = round(w.actualUsd); }
    for (const r of Object.values(routes)) { r.estimateUsd = round(r.estimateUsd); r.actualUsd = round(r.actualUsd); }
    return {
      version: 1, generatedAt: new Date(this.nowMs()).toISOString(), submissions: state.submissions.length, demands: state.demands.length,
      mergedDuplicates: state.merged, expansions: state.expanded, items: counts, retries,
      spend: { estimatedUsd: round(estimateUsd), actualUsdKnown: round(actualUsd), usdKnownResults: usdKnown, usdUnknownResults: usdUnknown, chargedUsd: round(chargedUsd), estimatedTokens: estimateTokens, actualTokensKnown: actualTokens, tokensKnownResults: tokensKnown, tokensUnknownResults: tokensUnknown, chargedTokens },
      workspaces, routes, events: state.events.length,
      conservation: { rawSubmissions: state.submissions.length, demands: state.demands.length, demandLinks: state.demands.filter((d) => d.itemId).length, mergedDuplicates: state.merged, workItems: state.items.size, expansions: state.expanded },
    };
  }

  /** Compact root-facing brief: new authority decisions, accepted results, trends only. */
  brief({ limit = 8, policy: over = {} } = {}) {
    const state = this._build(policyOf(this.basePolicy, over)), r = this.report({ policy: over });
    const lines = [`LAKE · queued ${r.items.queued} · running ${r.items.running} · accepted ${r.items.completed} · failed ${r.items.failed} · decisions ${r.items.needsAuthority} · cancelled ${r.items.cancelled} · spend est $${r.spend.estimatedUsd} / actual known $${r.spend.actualUsdKnown} (${r.spend.usdUnknownResults} unknown)`];
    const decisions = [...state.items.values()].filter((i) => i.status === 'needs-authority').sort((a, b) => a.priority - b.priority || a.seq - b.seq).slice(0, limit);
    if (decisions.length) lines.push('Needs authority:', ...decisions.map((i) => `- ${i.id} ${i.owner}: ${compact(i.text, 110)}`));
    const accepted = [...state.items.values()].filter((i) => i.status === 'completed').sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt))).slice(0, limit);
    if (accepted.length) lines.push('Accepted:', ...accepted.map((i) => `- ${i.id} ${i.owner}: ${compact(i.evidence.at(-1)?.text, 120)}`));
    const waitingBy = {}; for (const i of state.items.values()) if (i.status === 'queued' || i.status === 'failed') waitingBy[i.workspace] = (waitingBy[i.workspace] ?? 0) + 1;
    const trends = [`merged ${r.mergedDuplicates}, expansions ${r.expansions}, retries ${r.retries}, charged $${r.spend.chargedUsd}, exits ${r.items.completed}/${r.items.total}`];
    const wait = Object.entries(waitingBy).sort().map(([w, n]) => `${w} ${n}`).join(', ');
    if (wait) trends.push(`open by workspace: ${wait}`);
    lines.push('Trends: ' + trends.join(' · '));
    return lines.join('\n');
  }
}

let shared = null;
export const lake = () => (shared ??= new Lake());
export const submit = (input) => lake().submit(input);
export const tick = (input) => lake().tick(input);
export const recordResult = (input) => lake().recordResult(input);
export const decide = (itemId, decision, options) => lake().decide(itemId, decision, options);
export const report = (input) => lake().report(input);
export const brief = (input) => lake().brief(input);
export const drain = (input) => lake().drain(input);
