// Research orchestration for the lake economy: deterministic triage, tiered
// bounded collection/verification waves, gap-driven iteration, evidence cache,
// explicit coverage criteria and complete per-call accounting. Core is generic.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { STATE } from '../core/util.mjs';
import { resolveWorkerUsage } from './lake-runner.mjs';

const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round6 = (v) => Math.round(v * 1e6) / 1e6;
const norm = (v) => String(v ?? '').toLowerCase().normalize('NFKC').replace(/[`*_>#"'“”‘’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
const hash = (v, n = 12) => createHash('sha256').update(v).digest('hex').slice(0, n);
export const AUTHORITY_RANK = Object.freeze({ low: 0, unknown: 0, reputable: 1, authoritative: 2, primary: 3 });

export const RESEARCH_DEFAULTS = Object.freeze({
  maxRounds: 4, maxBudgetUsd: 2, maxWallMs: 120000, minEvidencePerUsd: 0,
  tiers: Object.freeze({
    tier3: Object.freeze({ role: 'tier3', work: 'cheap bounded collection/extraction', routes: Object.freeze([
      Object.freeze({ id: 'cheap-collector', role: 'tier3', usd: 0.02, tokens: 1000, capabilities: Object.freeze(['collect', 'extract']) }),
    ]) }),
    tier2: Object.freeze({ role: 'tier2', work: 'independent verification and gap-targeted search', routes: Object.freeze([
      Object.freeze({ id: 'verifier-standard', role: 'tier2', usd: 0.08, tokens: 1500, capabilities: Object.freeze(['verify', 'targeted-search']) }),
    ]) }),
  }),
  criteria: Object.freeze({ minEvidence: 1, minIndependentSources: 1, minAuthority: 'authoritative', minPrimarySources: 0, maxAgeDays: 365 }),
});

export const EVIDENCE_SCHEMA = Object.freeze({
  type: 'object', required: ['claimIds', 'claim', 'value', 'quote', 'url', 'locator', 'publisher', 'publishedAt', 'primary'],
  fields: { claimIds: 'material claim ids this evidence addresses', claim: 'atomic factual claim', value: 'extracted value', quote: 'verbatim supporting excerpt', url: 'source URL', locator: 'section/paragraph/line/anchor', publisher: 'publisher or author', publishedAt: 'ISO publication date', primary: 'boolean: primary source' },
});

/**
 * Bridge to the official in-process Host web service contract (`ctx.web`).
 * This only exposes search/fetch; it never reads credentials, selects or
 * registers providers, or changes any profile state. The returned transport
 * is a retrieval primitive for a real reasoning adapter, not a collector.
 */
export function createHostWebTransport(web, { llmProvider = undefined, maxResults = 5 } = {}) {
  if (!web || typeof web.search !== 'function' || typeof web.fetch !== 'function') throw new TypeError('createHostWebTransport needs the official in-process Host web service with search and fetch methods.');
  const limit = Number.isInteger(maxResults) && maxResults > 0 ? maxResults : 5;
  const text = (value) => (typeof value === 'string' ? value : null);
  return Object.freeze({
    service: 'dsh.host.web',
    async search(query, { maxResults: override } = {}) {
      if (typeof query !== 'string' || !query.trim()) throw new TypeError('Host web search needs a non-empty query.');
      const request = { query, maxResults: Number.isInteger(override) && override > 0 ? override : limit };
      if (llmProvider) request.llmProvider = llmProvider;
      const result = await web.search(request);
      if (!result || !Array.isArray(result.sources)) throw new TypeError('Host web search returned no sources array.');
      return { content: text(result.content), truncated: result.truncated === true, sources: result.sources.map((source) => ({ url: String(source.url), title: text(source.title), snippet: text(source.snippet), summary: text(source.summary), publishedAt: text(source.publishedAt) })) };
    },
    async fetch(url) {
      if (typeof url !== 'string' || !url.trim()) throw new TypeError('Host web fetch needs a URL.');
      const result = await web.fetch({ url });
      if (!result || typeof result.url !== 'string' || typeof result.statusCode !== 'number' || !result.body || typeof result.body.content !== 'string') throw new TypeError('Host web fetch returned an unexpected result shape.');
      return { url: result.url, statusCode: result.statusCode, bodyKind: result.body.kind, content: result.body.content, truncated: result.truncated === true };
    },
  });
}

function researchPolicy(over = {}) {
  const tiers = { tier3: { ...RESEARCH_DEFAULTS.tiers.tier3, routes: [...RESEARCH_DEFAULTS.tiers.tier3.routes] }, tier2: { ...RESEARCH_DEFAULTS.tiers.tier2, routes: [...RESEARCH_DEFAULTS.tiers.tier2.routes] } };
  for (const tier of ['tier3', 'tier2']) {
    const incoming = over.tiers?.[tier];
    if (incoming) tiers[tier] = { ...tiers[tier], ...incoming, routes: incoming.routes ? incoming.routes.map((r) => ({ ...r })) : tiers[tier].routes };
    for (const route of tiers[tier].routes) {
      if (route.role !== tier) throw new Error(`Research route role violation: ${route.id} has role ${route.role} under ${tier}.`);
    }
  }
  return { ...RESEARCH_DEFAULTS, ...over, tiers, criteria: { ...RESEARCH_DEFAULTS.criteria, ...(over.criteria || {}) } };
}

export class EvidenceCache {
  constructor({ file = null } = {}) {
    this.file = file;
    this.urls = new Map();
    this.queries = new Map();
    if (file) {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        for (const [key, value] of Object.entries(data.urls || {})) this.urls.set(key, value);
        for (const [key, value] of Object.entries(data.queries || {})) this.queries.set(key, value);
      } catch (error) { if (error.code !== 'ENOENT') throw new Error(`Research cache ${file} is invalid: ${error.message}`); }
    }
  }
  _refresh() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, ''));
      for (const [key, value] of Object.entries(data.urls || {})) if (!this.urls.has(key)) this.urls.set(key, value);
      for (const [key, value] of Object.entries(data.queries || {})) if (!this.queries.has(key)) this.queries.set(key, value);
    } catch { /* another writer is renaming atomically; keep our in-memory view */ }
  }
  _save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ urls: Object.fromEntries(this.urls), queries: Object.fromEntries(this.queries) }, null, 2) + '\n');
    fs.renameSync(tmp, this.file);
  }
  static urlKey(url) { return String(url || '').trim().replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase(); }
  getUrl(url) { return this.urls.get(EvidenceCache.urlKey(url)) ?? null; }
  setUrl(url, evidence) { this._refresh(); this.urls.set(EvidenceCache.urlKey(url), evidence); this._save(); }
  getQuery(query) { const q = norm(query); if (!q) return null; const ids = this.queries.get(q); return Array.isArray(ids) ? ids : null; }
  setQuery(query, ids) { const q = norm(query); if (!q) return; this._refresh(); this.queries.set(q, [...new Set(ids)]); this._save(); }
  seenQueries() { return [...this.queries.keys()]; }
  verifiedEvidence() { return [...this.urls.values()].filter((e) => e && e.verified === true && e.verification && typeof e === 'object'); }
}

export function deriveClaims(task = {}) {
  const input = task.materialClaims ?? task.claims;
  if (Array.isArray(input) && input.length) {
    return input.map((item, index) => {
      const c = typeof item === 'string' ? { id: `C${index + 1}`, text: item } : item;
      return { id: String(c.id ?? `C${index + 1}`), text: String(c.text ?? c.question ?? c.claim ?? '').trim(), materiality: c.materiality ?? 'material', criteria: { ...(c.criteria || {}) } };
    }).filter((c) => c.text);
  }
  const text = String(task.text ?? task.question ?? task.task ?? '').trim();
  if (!text) throw new Error('Research task needs text or materialClaims.');
  const pieces = text.split(/(?<=[?])\s+|\n+|;\s+/).map((s) => s.trim()).filter(Boolean);
  return (pieces.length ? pieces : [text]).map((piece, index) => ({ id: `C${index + 1}`, text: piece, materiality: 'material', criteria: {} }));
}

export function validateEvidence(evidence) {
  const missing = [];
  if (!evidence || typeof evidence !== 'object') return { valid: false, missing: ['object'] };
  if (!Array.isArray(evidence.claimIds) || !evidence.claimIds.length) missing.push('claimIds');
  for (const key of ['claim', 'quote', 'locator']) if (typeof evidence[key] !== 'string' || !evidence[key].trim()) missing.push(key);
  if (typeof evidence.url !== 'string' || !evidence.url.trim()) missing.push('url');
  return { valid: missing.length === 0, missing };
}

function criterionFor(claim, policy) { return { ...policy.criteria, ...claim.criteria }; }
function effectiveVerdict(evidence, verdicts) {
  if (verdicts instanceof Map) return verdicts.get(evidence.id) ?? null;
  return (verdicts || {})[evidence.id] ?? (evidence && evidence.verification) ?? null;
}

/** Evaluate one evidence item independently against explicit authority/freshness/relevance/support criteria. */
export function verifyEvidence(evidence, verdict, criteria, asOfMs) {
  const schema = validateEvidence(evidence);
  if (!schema.valid) return { accepted: false, reasons: ['schema:' + schema.missing.join(',')] };
  if (!verdict || typeof verdict !== 'object') return { accepted: false, reasons: ['unverified'] };
  const reasons = [];
  const support = String(verdict.support || '').toLowerCase();
  if (support === 'contradicts') reasons.push('contradicted');
  else if (support !== 'supports') reasons.push('support-insufficient');
  const relevance = String(verdict.relevance || '').toLowerCase();
  if (relevance !== 'relevant') reasons.push('relevance-' + (relevance || 'unknown'));
  let authority = String(verdict.authority || '').toLowerCase();
  if (authority === 'primary' && evidence.primary !== true) authority = 'authoritative'; // never upgrade a non-primary record by assertion
  if (evidence.primary === true && (authority === 'unknown' || authority === 'reputable' || !authority)) authority = 'primary';
  const requiredAuthority = String(criteria.minAuthority || 'authoritative').toLowerCase();
  if ((AUTHORITY_RANK[authority] ?? -1) < (AUTHORITY_RANK[requiredAuthority] ?? AUTHORITY_RANK.authoritative)) reasons.push('authority:' + (authority || 'unknown'));
  const primaryCount = criteria.minPrimarySources > 0 || requiredAuthority === 'primary';
  if (primaryCount && !(authority === 'primary' || evidence.primary === true)) reasons.push('primary-source-missing');
  let freshness = String(verdict.freshness || '').toLowerCase();
  const localStable = evidence.sourceType === 'local' && evidence.verified === true;
  const dateText = evidence.publishedAt || evidence.retrievedAt;
  const dateMs = dateText ? Date.parse(dateText) : NaN;
  if (!localStable && !Number.isFinite(dateMs)) { if (criteria.maxAgeDays !== null && criteria.maxAgeDays !== undefined) reasons.push('freshness-undated'); }
  else if (!localStable && Number.isFinite(criteria.maxAgeDays) && asOfMs - dateMs > criteria.maxAgeDays * 864e5) reasons.push('stale:' + Math.floor((asOfMs - dateMs) / 864e5) + 'd');
  if (!localStable && (freshness === 'stale' || freshness === 'outdated')) reasons.push('verifier-stale');
  if (verdict.conflict === true) reasons.push('conflict');
  if (Array.isArray(verdict.missingCounterevidence) && verdict.missingCounterevidence.length) reasons.push('missing-counterevidence');
  return { accepted: reasons.length === 0, reasons, authority, support, freshness, relevance };
}

function claimEvidenceEligible(evidence, claim, verdict) {
  if (Array.isArray(evidence.claimIds) && evidence.claimIds.includes(claim.id)) return true;
  if (verdict && Array.isArray(verdict.claimIds) && verdict.claimIds.includes(claim.id)) return true;
  const c = norm(evidence.claim); return Boolean(c && (c.includes(norm(claim.text)) || norm(claim.text).includes(c)));
}

const MATCH_STOP = new Set(['what', 'which', 'who', 'when', 'where', 'why', 'how', 'is', 'are', 'was', 'were', 'the', 'this', 'that', 'these', 'those', 'for', 'from', 'with', 'about', 'does', 'did', 'has', 'have', 'into', 'and', 'or', 'of', 'in', 'on', 'to', 'a', 'an', 'give', 'find', 'official', 'currently', 'current', 'latest']);
function matchTokens(text) {
  return new Set(norm(text).split(' ').filter((w) => w.length > 2 && !MATCH_STOP.has(w)).map((w) => w.replace(/(?:ing|edly|ed|ly|es|s)$/u, '')).filter((w) => w.length > 2));
}
/** Cached evidence can be reused across tasks only when its claim actually overlaps the new material claim (generic C1 ids collide). */
export function cachedClaimIds(evidence, claims) {
  const e = matchTokens(evidence?.claim || '');
  if (!e.size) return [];
  return claims.filter((claim) => {
    const c = matchTokens(claim.text); if (!c.size) return false;
    let shared = 0; for (const token of c) if (e.has(token)) shared += 1;
    return shared >= 2 && (2 * shared) / (c.size + e.size) >= 0.6;
  }).map((claim) => claim.id);
}

/** Coverage/gap ledger for material claims under explicit per-claim criteria. */
export function coverageFor(claims, evidenceList, verdicts, policy, asOfMs) {
  const acceptedIds = new Set();
  const coverage = claims.map((claim) => {
    const criteria = criterionFor(claim, policy);
    const own = evidenceList.filter((e) => claimEvidenceEligible(e, claim, effectiveVerdict(e, verdicts)));
    const accepted = [], rejected = [], contradictions = [];
    for (const evidence of own) {
      const verdict = effectiveVerdict(evidence, verdicts);
      const result = verifyEvidence(evidence, verdict, criteria, asOfMs);
      if (result.accepted) {
        accepted.push(evidence); acceptedIds.add(evidence.id);
        if (verdict.claim && evidence.value !== undefined && verdict.claimValue !== undefined && norm(verdict.claimValue) !== norm(evidence.value) && verdict.conflict !== true) rejected.push({ id: evidence.id, reasons: ['claim-value-mismatch'] });
      } else {
        const entry = { id: evidence.id, reasons: result.reasons };
        rejected.push(entry);
        const authoritativeOrRelevant = !result.reasons.some((r) => r.startsWith('authority:') || r.startsWith('relevance-') || r === 'unverified');
        if (authoritativeOrRelevant && (result.reasons.includes('contradicted') || result.reasons.includes('conflict'))) contradictions.push(entry);
      }
    }
    const sources = new Set(accepted.map((e) => EvidenceCache.urlKey(e.url) || norm(e.locator)));
    const primaryCount = accepted.filter((e) => e.primary === true || effectiveVerdict(e, verdicts)?.authority === 'primary').length;
    const reasons = [];
    if (accepted.length < (criteria.minEvidence ?? 1)) reasons.push(`evidence:${accepted.length}/${criteria.minEvidence ?? 1}`);
    if (sources.size < (criteria.minIndependentSources ?? 1)) reasons.push(`sources:${sources.size}/${criteria.minIndependentSources ?? 1}`);
    if (primaryCount < (criteria.minPrimarySources ?? 0)) reasons.push(`primary:${primaryCount}/${criteria.minPrimarySources ?? 0}`);
    const covered = reasons.length === 0 && contradictions.length === 0;
    if (!covered && contradictions.length) reasons.push('conflict:' + contradictions.map((c) => c.id).join(','));
    return {
      claimId: claim.id, claim: claim.text, materiality: claim.materiality, criteria,
      status: covered ? 'covered' : contradictions.length ? 'conflicting' : 'gap',
      evidenceIds: accepted.map((e) => e.id), sourceCount: sources.size, primaryCount, rejected, reasons,
    };
  });
  return { coverage, acceptedIds: [...acceptedIds] };
}

/** Deterministic pre-dispatch triage: local/cache reuse first; record explicit reasons. */
export function triageResearch({ task, localEvidence = [], cache = null, policy = {}, now = Date.now() } = {}) {
  const p = researchPolicy(policy), claims = deriveClaims(task);
  const local = [...localEvidence, ...(Array.isArray(task.localEvidence) ? task.localEvidence : [])].map((e, i) => ({ id: e.id || `L${i + 1}`, sourceType: 'local', ...e }));
  const cached = cache?.verifiedEvidence?.() ?? [];
  const evidence = new Map(), verdicts = new Map();
  // Unverified local notes are leads, not accepted evidence.
  for (const e of [...local.filter((item) => item.verified === true), ...cached]) {
    if (!e || !e.id) continue;
    const ids = cached.includes(e) ? cachedClaimIds(e, claims) : (e.claimIds || []);
    if (!ids.length) continue;
    evidence.set(e.id, cached.includes(e) ? { ...e, claimIds: ids } : e);
    verdicts.set(e.id, e.verification ?? { support: 'supports', relevance: 'relevant', authority: e.primary === true ? 'primary' : (e.authority || 'authoritative'), freshness: 'current', conflict: false });
  }
  const cov = coverageFor(claims, [...evidence.values()], verdicts, p, now);
  const material = cov.coverage.filter((c) => c.materiality === 'material');
  const localSufficient = material.length > 0 && material.every((c) => c.status === 'covered');
  const text = String(task.text ?? task.question ?? task.task ?? '').trim();
  const signals = {
    currency: /\b(?:latest|current(?:ly)?|today|now|recent(?:ly)?|newest|this (?:week|month|year)|as of|upcoming|live|release date|retire(?:ment|d)?|end[- ]of[- ](?:life|support)|eol|deadline|price|pricing|status|version|changelog|deprecated|supported until|still supported)\b/i.test(text),
    external: /\b(?:external|standard|specification|rfc|iso|law|legal|regulation|api|sdk|product|vendor|library|framework|software|version|release(?: notes?| date)?|retire(?:ment|d)?|deprecat\w*|changelog|official docs?|official site|public(?:ly)? available|market|pricing|competitor|patent|study|paper)\b/i.test(text),
    primary: /\b(?:primary sources?|official (?:docs?|documentation|site|source|announcement|statement|page|specification)|from the official|original (?:paper|source|study)|citations?|quotes?|verbatim|legal text|authoritative)\b/i.test(text),
    conflict: /\b(?:conflict(?:ing)?|contradict(?:s|ion|ory)?|disputed|uncertain(?:ty)?|verify|fact[- ]check|which is correct|double[- ]check|skeptic|whether .+ or .+)\b/i.test(text),
    explicitResearch: /\b(?:research|look up|search (?:the )?(?:web|internet|online)|find (?:out|sources?|evidence)|investigate|compare (?:current|latest))\b/i.test(text),
    stableInternal: /\b(?:our|local|internal|repository|repo|codebase|this (?:repo|project|file|module)|stable|definition|syntax|mathematics?|theorem|boils down)\b/i.test(text),
  };
  const reasons = [];
  if (localSufficient) {
    reasons.push({ code: 'local-or-cache-evidence-sufficient', detail: `${cov.coverage.length} material claim(s) already covered by fresh verified local/cached evidence` });
    return { needInternet: false, reasons, signals, claims, localEvidenceUsed: [...evidence.values()], coverage: cov.coverage, acceptedIds: cov.acceptedIds, policy: p };
  }
  if (signals.currency) reasons.push({ code: 'currency-sensitive', detail: 'fact may change over time; require dated current source' });
  if (signals.external) reasons.push({ code: 'external-standard-api-product-or-law', detail: 'answer depends on external primary evidence' });
  if (signals.primary) reasons.push({ code: 'primary-source-required', detail: 'task asks for authoritative/primary citation or quote' });
  if (signals.conflict) reasons.push({ code: 'conflict-or-uncertainty', detail: 'claims conflict or need independent checking' });
  if (signals.explicitResearch) reasons.push({ code: 'explicit-research-request', detail: 'task asks to search or investigate' });
  if (reasons.length === 0 && local.every((e) => e.verified === true) && cov.coverage.some((c) => c.status !== 'covered')) reasons.push({ code: 'local-evidence-insufficient', detail: 'no external signal; local evidence does not meet criteria' });
  const needInternet = signals.currency || signals.external || signals.primary || signals.conflict || signals.explicitResearch;
  if (!needInternet) {
    if (reasons.length === 0) reasons.push({ code: signals.stableInternal ? 'stable-internal-fact' : 'stable-or-known-fact', detail: 'no currency/external/primary/conflict research signal' });
    reasons.push({ code: 'internet-not-needed', detail: 'answer should come from local/internal evidence or remain explicitly unresolved' });
  } else if (signals.stableInternal && !signals.currency && !signals.conflict && !signals.primary) {
    reasons.push({ code: 'internal-context-noted', detail: 'external sources still required by other signals' });
  }
  return { needInternet, reasons, signals, claims, localEvidenceUsed: [...evidence.values()], coverage: cov.coverage, acceptedIds: cov.acceptedIds, policy: p };
}

/** Iterative gather -> independent verify -> coverage/gap -> targeted next wave controller. */
export class ResearchController {
  constructor({ task, collector = null, verifier = null, policy = {}, cache = null, localEvidence = [], now = () => Date.now(), stateDir = STATE, priceList = null } = {}) {
    if (!task || typeof task !== 'object') throw new Error('ResearchController needs a task object.');
    this.task = task;
    this.collector = collector;
    this.verifier = verifier;
    this.policy = researchPolicy(policy);
    this.cache = cache ?? new EvidenceCache();
    this.localEvidence = localEvidence;
    this.now = now;
    this.asOfMs = Date.parse(task.asOf ?? '') || this.now();
    this.stateDir = stateDir;
    this.priceList = Array.isArray(priceList) ? priceList : [];
    this.claims = deriveClaims(task);
    this.evidence = new Map();
    this.verdicts = new Map();
    this.pending = new Set();
    this.askedQueries = new Set();
    this.ledger = [];
    this.estimateUsd = 0; this.estimateTokens = 0; this.actualUsd = 0; this.actualTokens = 0; this.chargedUsd = 0; this.chargedTokens = 0;
    this.usdKnown = 0; this.usdUnknown = 0; this.tokensKnown = 0; this.tokensUnknown = 0;
    this.evidenceSeq = 0; this.cacheHits = 0; this.duplicateEvidence = 0; this.invalidEvidence = [];
    this.startedAt = this.now();
  }
  routeFor(tier, capability) {
    const routes = this.policy.tiers[tier].routes.filter((r) => r.role === tier && (!Array.isArray(r.capabilities) || r.capabilities.includes(capability)));
    if (!routes.length) throw new Error(`No configured ${tier} route capable of ${capability}.`);
    return [...routes].sort((a, b) => (finite(a.usd) ?? Infinity) - (finite(b.usd) ?? Infinity) || (finite(a.tokens) ?? Infinity) - (finite(b.tokens) ?? Infinity) || String(a.id).localeCompare(String(b.id)))[0];
  }
  _affordable(route) {
    const estimate = finite(route.usd) ?? 0;
    return !Number.isFinite(this.policy.maxBudgetUsd) || this.chargedUsd + estimate <= this.policy.maxBudgetUsd + 1e-12;
  }
  _timeOk() { return !Number.isFinite(this.policy.maxWallMs) || this.now() - this.startedAt < this.policy.maxWallMs; }
  _book(round, tier, action, route, conversation, result) {
    const estimateUsd = finite(route.usd) ?? 0, estimateTokens = finite(route.tokens) ?? 0;
    const usage = result && typeof result === 'object' ? resolveWorkerUsage(result, { stateDir: this.stateDir, priceList: this.priceList }) : { actualUsd: null, actualTokens: null, usdSource: null, tokensSource: null };
    const entry = { round, tier, role: route.role, action, route: route.id, routeCapabilities: route.capabilities || [], estimateUsd, estimateTokens, actualUsd: usage.actualUsd, actualTokens: usage.actualTokens, usdSource: usage.usdSource, tokensSource: usage.tokensSource, chargedUsd: usage.actualUsd ?? estimateUsd, chargedTokens: usage.actualTokens ?? estimateTokens, queries: conversation.queries || [], unavailable: Boolean(result?.unavailable) };
    this.estimateUsd += estimateUsd; this.estimateTokens += estimateTokens; this.chargedUsd += entry.chargedUsd; this.chargedTokens += entry.chargedTokens;
    if (usage.actualUsd === null) this.usdUnknown += 1; else { this.actualUsd += usage.actualUsd; this.usdKnown += 1; }
    if (usage.actualTokens === null) this.tokensUnknown += 1; else { this.actualTokens += usage.actualTokens; this.tokensKnown += 1; }
    this.ledger.push(entry);
    return entry;
  }
  _seedVerified() {
    for (const e of this.localEvidence) {
      if (!e || !e.id || e.verified !== true) continue;
      this.evidence.set(e.id, e);
      this.verdicts.set(e.id, e.verification ?? { support: 'supports', relevance: 'relevant', authority: e.primary === true ? 'primary' : (e.authority || 'authoritative'), freshness: 'current', conflict: false });
    }
    for (const e of this.cache.verifiedEvidence()) {
      if (this.evidence.has(e.id)) continue;
      // Re-check freshness/authority now; stale cache is not silently reused as fact.
      const ids = cachedClaimIds(e, this.claims); if (!ids.length) continue;
      const mapped = { ...e, claimIds: ids };
      this.evidence.set(e.id, mapped); this.verdicts.set(e.id, e.verification);
    }
  }
  _ingest(rawList, round, sourceRole, allowedGapIds = null) {
    const added = [], reused = [], rejected = [];
    for (const raw of Array.isArray(rawList) ? rawList : []) {
      if (!raw || typeof raw !== 'object') { rejected.push({ reason: 'not-object' }); continue; }
      if (allowedGapIds && !allowedGapIds.has(raw.forGapId) && !raw.forGapId) { rejected.push({ id: raw.id || raw.url || null, reason: 'tier2-untargeted-evidence' }); continue; }
      if (allowedGapIds && raw.forGapId && !allowedGapIds.has(raw.forGapId)) { rejected.push({ id: raw.id || raw.url || null, reason: 'tier2-wrong-gap' }); continue; }
      const copy = { ...raw };
      if (!copy.retrievedAt) copy.retrievedAt = new Date(this.now()).toISOString();
      const schema = validateEvidence(copy);
      if (!schema.valid) { rejected.push({ id: copy.id || copy.url || null, reason: 'schema:' + schema.missing.join(',') }); this.invalidEvidence.push(...schema.missing); continue; }
      const cached = this.cache.getUrl(copy.url);
      if (cached) {
        this.cacheHits += 1; reused.push(cached.id);
        if (cached.verified === true && cached.verification && !this.evidence.has(cached.id)) {
          const ids = cachedClaimIds(cached, this.claims);
          if (ids.length) { const mapped = { ...cached, claimIds: ids }; this.evidence.set(cached.id, mapped); this.verdicts.set(cached.id, cached.verification); added.push(cached.id); }
        }
        else this.duplicateEvidence += 1;
        continue;
      }
      const id = copy.id && !this.evidence.has(copy.id) ? copy.id : `R${String(++this.evidenceSeq).padStart(4, '0')}`;
      copy.id = id; copy.roundFound = round; copy.foundBy = sourceRole; copy.verified = false;
      this.evidence.set(id, copy); this.pending.add(id); this.cache.setUrl(copy.url, copy); added.push(id);
    }
    return { added, reused, rejected };
  }
  _tier3Brief(gaps, round) {
    const questions = [], priorQueries = new Set([...this.askedQueries, ...this.cache.seenQueries()]);
    for (const gap of gaps) {
      const candidates = Array.isArray(gap.queries) && gap.queries.length ? gap.queries : [gap.question || gap.claim];
      for (const rawQuery of candidates) {
        const q = String(rawQuery || '').trim(); const n = norm(q);
        if (!n || priorQueries.has(n)) continue;
        questions.push({ id: `Q${round}-${questions.length + 1}`, claimIds: gap.claimId ? [gap.claimId] : [], query: q, gapId: gap.id || null, reason: gap.reason || gap.reasons?.join(';') || 'material gap' });
        break;
      }
    }
    if (!questions.length) return null;
    for (const question of questions) this.askedQueries.add(norm(question.query));
    return {
      id: `research-round-${round}`, round, role: 'tier3', action: 'collect', task: String(this.task.text ?? this.task.question ?? this.task.task ?? ''),
      explicitQuestions: questions.map((q) => ({ questionId: q.id, claimIds: q.claimIds, question: q.query, why: q.reason })),
      schema: EVIDENCE_SCHEMA, preferPrimary: true, requireLocator: true, requireVerbatimQuote: true,
      asOf: new Date(this.asOfMs).toISOString(), publishedAfter: new Date(this.asOfMs - (this.policy.criteria.maxAgeDays ?? 365) * 864e5).toISOString(),
      excludeUrls: [...this.cache.urls.keys()], excludeQueries: [...priorQueries], excludeClaimKeys: [...new Set([...this.evidence.values()].map((e) => norm(e.claim) + '|' + norm(e.value)))],
      questions, maxNewEvidence: this.policy.maxRoundEvidence ?? 12,
    };
  }
  _materialGaps(evaluation, verifierGaps = []) {
    const gaps = new Map();
    for (const c of evaluation.coverage) {
      if (c.materiality !== 'material') continue;
      const note = verifierGaps.find((g) => g && (g.claimId === c.claimId || g.claimIds?.includes(c.claimId)));
      if (c.status === 'covered' && !note) continue;
      gaps.set(c.claimId, { id: note?.id || `G-${c.claimId}`, claimId: c.claimId, claim: c.claim, question: note?.question || c.claim, reason: note?.reason || c.reasons.join('; ') || 'unresolved', materiality: c.materiality, suggestedRole: note?.suggestedRole || 'tier3', queries: note?.queries || note?.targetedQueries || null, missingCounterevidence: note?.missingCounterevidence || [] });
    }
    for (const note of verifierGaps) if (note && note.claimId && !gaps.has(note.claimId) && note.materiality !== 'minor') gaps.set(note.claimId, { id: note.id || `G-${note.claimId}`, claimId: note.claimId, claim: this.claims.find((c) => c.id === note.claimId)?.text || note.claimId, question: note.question || note.claimId, reason: note.reason || 'verifier gap', materiality: note.materiality || 'material', suggestedRole: note.suggestedRole || 'tier3', queries: note.queries || note.targetedQueries || null, missingCounterevidence: note.missingCounterevidence || [] });
    return [...gaps.values()].filter((g) => g.materiality !== 'minor');
  }
  _pack(triage, stopReason, stopDetail, evaluation, extraGaps = [], rounds = 0) {
    const gaps = this._materialGaps(evaluation, extraGaps);
    const acceptedIds = new Set(evaluation.acceptedIds);
    const evidence = [...this.evidence.values()].filter((e) => acceptedIds.has(e.id)).map((e) => ({ ...e, verification: this.verdicts.get(e.id) || e.verification || null }));
    const sufficient = stopReason === 'sufficient' || stopReason === 'no-research-needed';
    const material = evaluation.coverage.filter((c) => c.materiality === 'material');
    const covered = material.filter((c) => c.status === 'covered').length;
    const status = sufficient ? 'verified' : material.length && covered > 0 ? 'partial' : 'unresolved';
    return {
      version: 1, task: String(this.task.id ?? this.task.text ?? this.task.question ?? ''), taskText: String(this.task.text ?? this.task.question ?? ''), asOf: new Date(this.asOfMs).toISOString(),
      needInternet: triage.needInternet, triage: { reasons: triage.reasons, signals: triage.signals, localEvidenceUsed: triage.localEvidenceUsed?.map((e) => e.id) ?? [] },
      status, sufficient, stopReason, stopDetail: stopDetail || null,
      coverage: evaluation.coverage, materialCoverage: { covered, total: material.length, percent: material.length ? Math.round((covered / material.length) * 1000) / 10 : 100 },
      evidence, gaps, residualUncertainty: sufficient ? (gaps.length ? gaps.map((g) => ({ claimId: g.claimId, reason: g.reason })) : []) : gaps.map((g) => ({ claimId: g.claimId, question: g.question, reason: g.reason, missingCounterevidence: g.missingCounterevidence })),
      rounds, ledger: this.ledger, cache: { hits: this.cacheHits, duplicateEvidence: this.duplicateEvidence, invalidEvidence: this.invalidEvidence },
      spend: { estimatedUsd: round6(this.estimateUsd), actualUsdKnown: round6(this.actualUsd), usdKnownCalls: this.usdKnown, usdUnknownCalls: this.usdUnknown, chargedUsd: round6(this.chargedUsd), estimatedTokens: this.estimateTokens, actualTokensKnown: this.actualTokens, tokensKnownCalls: this.tokensKnown, tokensUnknownCalls: this.tokensUnknown, chargedTokens: this.chargedTokens },
    };
  }
  async run() {
    for (const c of this.claims) { const keys = Object.keys(c.criteria); if (keys.some((k) => !['minEvidence', 'minIndependentSources', 'minAuthority', 'minPrimarySources', 'maxAgeDays'].includes(k))) throw new Error(`Unknown research criterion on ${c.id}: ${keys.join(',')}`); }
    const triage = triageResearch({ task: this.task, localEvidence: this.localEvidence, cache: this.cache, policy: this.policy, now: this.asOfMs });
    const seedVerdicts = new Map(); const seedEvidence = [...new Map(triage.localEvidenceUsed.map((e) => [e.id, e])).values()];
    for (const e of seedEvidence) seedVerdicts.set(e.id, e.verification ?? { support: 'supports', relevance: 'relevant', authority: e.primary === true ? 'primary' : (e.authority || 'authoritative'), freshness: 'current', conflict: false });
    let evaluation = coverageFor(this.claims, seedEvidence, seedVerdicts, this.policy, this.asOfMs);
    if (!triage.needInternet) {
      this.evidence = new Map(seedEvidence.map((e) => [e.id, e])); this.verdicts = seedVerdicts;
      return this._pack(triage, triage.signals && evaluation.coverage.some((c) => c.status !== 'covered') ? 'local-evidence-insufficient' : 'no-research-needed', null, evaluation, [], 0);
    }
    this._seedVerified();
    let gaps = [];
    let targetedTier2 = [], verifierGaps = [], round = 0, stopReason = null, stopDetail = null;
    let acceptedBefore = new Set(evaluation.acceptedIds);
    evaluation = coverageFor(this.claims, [...this.evidence.values()], this.verdicts, this.policy, this.asOfMs);
    gaps = this._materialGaps(evaluation);
    acceptedBefore = new Set(evaluation.acceptedIds);
    while (!stopReason) {
      if (round >= this.policy.maxRounds) { stopReason = 'round-ceiling'; stopDetail = `maxRounds ${this.policy.maxRounds}`; break; }
      if (!this._timeOk()) { stopReason = 'time-ceiling'; stopDetail = `maxWallMs ${this.policy.maxWallMs}`; break; }
      round += 1;
      let roundRaw = 0, collectorAvailable = true, verifierAvailable = true;
      const tier3Gaps = gaps.filter((g) => g.suggestedRole !== 'tier2');
      const brief = tier3Gaps.length ? this._tier3Brief(tier3Gaps, round) : null;
      if (brief) {
        const route = this.routeFor('tier3', 'extract');
        if (!this._affordable(route)) { stopReason = 'budget-ceiling'; stopDetail = `next ${route.id} estimate $${route.usd} exceeds ceiling $${this.policy.maxBudgetUsd}`; break; }
        if (typeof this.collector !== 'function') { collectorAvailable = false; }
        else {
          let result; try { result = await this.collector(brief, { round, cache: this.cache }); } catch (error) { result = { unavailable: true, error: String(error?.message || error) }; }
          this._book(round, 'tier3', 'collect', route, { queries: brief.questions.map((q) => q.query) }, result);
          if (!result || result.unavailable || result.error || !Array.isArray(result.evidence)) collectorAvailable = false;
          else {
            const ingested = this._ingest(result.evidence, round, 'tier3');
            roundRaw += ingested.added.length;
            for (const q of brief.questions) { const ids = ingested.added.length ? ingested.added : [...this.evidence.keys()]; this.cache.setQuery(q.query, ids); }
            if (ingested.rejected.length) this.invalidEvidence.push(...ingested.rejected.map((r) => r.reason || 'rejected'));
          }
        }
      }
      if (!collectorAvailable && this.pending.size === 0 && targetedTier2.length === 0) { stopReason = 'unavailable'; stopDetail = 'collector unavailable or returned no usable evidence list'; break; }
      const pendingIds = [...this.pending];
      if (pendingIds.length || targetedTier2.length || round === 1) {
        if (!this._timeOk()) { stopReason = 'time-ceiling'; stopDetail = `maxWallMs ${this.policy.maxWallMs}`; break; }
        const route = this.routeFor('tier2', 'verify');
        if (!this._affordable(route)) { stopReason = 'budget-ceiling'; stopDetail = `next ${route.id} estimate $${route.usd} exceeds ceiling $${this.policy.maxBudgetUsd}`; break; }
        if (typeof this.verifier !== 'function') verifierAvailable = false;
        else {
          const request = {
            round, role: 'tier2', action: pendingIds.length ? 'verify' : 'targeted-search', task: String(this.task.text ?? this.task.question ?? this.task.text ?? ''),
            asOf: new Date(this.asOfMs).toISOString(), evidence: pendingIds.map((id) => ({ ...this.evidence.get(id) })),
            verifiedSoFar: [...this.verdicts.entries()].map(([evidenceId, verdict]) => ({ evidenceId, ...verdict })),
            gaps: targetedTier2, targetedGaps: targetedTier2, excludeUrls: [...this.cache.urls.keys()], maxTargetedSearches: targetedTier2.length,
            verificationCriteria: ['authority', 'freshness', 'relevance', 'support', 'conflict', 'missingCounterevidence'],
            responseSchema: { verifications: [{ evidenceId: 'string', support: 'supports|contradicts|insufficient', authority: 'primary|authoritative|reputable|unknown|low', freshness: 'current|stale|unknown', relevance: 'relevant|partial|irrelevant', conflict: 'boolean', missingCounterevidence: ['string'] }], gaps: [{ claimId: 'string', reason: 'string', question: 'string', suggestedRole: 'tier3|tier2', queries: ['string'], missingCounterevidence: ['string'] }], newEvidence: 'only gap-targeted tier2 deeper search findings', usage: 'direct or ledger reference' },
          };
          let result; try { result = await this.verifier(request, { round, policy: this.policy }); } catch (error) { result = { unavailable: true, error: String(error?.message || error) }; }
          this._book(round, 'tier2', pendingIds.length ? 'verify' : 'targeted-search', route, { queries: [] }, result);
          if (!result || result.unavailable || result.error) verifierAvailable = false;
          else {
            const verdictMap = new Map((Array.isArray(result.verifications) ? result.verifications : []).map((v) => [v.evidenceId, v]));
            for (const id of pendingIds) {
              const verdict = verdictMap.get(id);
              if (verdict) this.verdicts.set(id, verdict);
              else this.verdicts.set(id, { support: 'insufficient', relevance: 'unknown', authority: 'unknown', freshness: 'unknown', conflict: false });
              this.pending.delete(id);
            }
            verifierGaps = Array.isArray(result.gaps) ? result.gaps : [];
            targetedTier2 = [];
            if (Array.isArray(result.newEvidence) && result.newEvidence.length) {
              const allowed = new Set(verifierGaps.filter((g) => g && g.suggestedRole === 'tier2').map((g) => g.id || `G-${g.claimId}`));
              const targets = verifierGaps.filter((g) => g && g.suggestedRole === 'tier2');
              for (const e of result.newEvidence) {
                const match = targets.find((g) => e.forGapId && (e.forGapId === g.id || e.forGapId === `G-${g.claimId}`));
                if (match && e.forGapId !== match.id) e.forGapId = match.id || `G-${match.claimId}`;
                if (match) allowed.add(match.id || `G-${match.claimId}`);
              }
              const ingested = this._ingest(result.newEvidence, round, 'tier2', allowed);
              roundRaw += ingested.added.length;
              if (ingested.rejected.length) this.invalidEvidence.push(...ingested.rejected.map((r) => r.reason || 'rejected'));
            }
          }
        }
        if (!verifierAvailable) { stopReason = 'unavailable'; stopDetail = 'verifier unavailable'; break; }
      }
      evaluation = coverageFor(this.claims, [...this.evidence.values()], this.verdicts, this.policy, this.asOfMs);
      const acceptedNow = evaluation.acceptedIds;
      const newlyAccepted = acceptedNow.filter((id) => !acceptedBefore.has(id));
      // Persist verification outcome with cached evidence: only accepted evidence is reusable as verified.
      for (const id of acceptedNow) { const e = this.evidence.get(id); if (e && e.url && this.cache.getUrl(e.url)) { const updated = { ...e, verified: true, verification: this.verdicts.get(id) }; this.evidence.set(id, updated); this.cache.setUrl(e.url, updated); } }
      acceptedBefore = new Set(acceptedNow);
      const gapsNow = this._materialGaps(evaluation, verifierGaps);
      if (gapsNow.length === 0) { stopReason = 'sufficient'; break; }
      const roundSpent = this.ledger.filter((l) => l.round === round).reduce((sum, l) => sum + l.chargedUsd, 0);
      if (newlyAccepted.length === 0 && roundRaw === 0) { stopReason = 'saturated'; stopDetail = 'round produced no new accepted or gathered evidence'; break; }
      if (roundSpent > 0 && finite(this.policy.minEvidencePerUsd) !== null && this.policy.minEvidencePerUsd > 0 && newlyAccepted.length / roundSpent < this.policy.minEvidencePerUsd && this.pending.size === 0) { stopReason = 'saturated'; stopDetail = `marginal accepted evidence per USD ${roundValues(newlyAccepted.length, roundSpent)} below ${this.policy.minEvidencePerUsd}`; break; }
      targetedTier2 = gapsNow.filter((g) => g.suggestedRole === 'tier2' && (!Array.isArray(g.queries) || g.queries.some((q) => !this.askedQueries.has(norm(q)) && !this.cache.getQuery(q))));
      const nextTier3 = gapsNow.filter((g) => g.suggestedRole !== 'tier2');
      const anyFreshTier3 = nextTier3.some((g) => (Array.isArray(g.queries) && g.queries.length ? g.queries : [g.question]).some((q) => !this.askedQueries.has(norm(q)) && !this.cache.getQuery(q)));
      if (!anyFreshTier3 && this.pending.size === 0 && targetedTier2.length === 0) { stopReason = 'saturated'; stopDetail = 'no unseen targeted query or pending evidence remains for material gaps'; break; }
      gaps = nextTier3;
      verifierGaps = [];
    }
    evaluation = coverageFor(this.claims, [...this.evidence.values()], this.verdicts, this.policy, this.asOfMs);
    const completedRounds = this.ledger.length ? Math.max(...this.ledger.map((entry) => entry.round)) : 0;
    return this._pack(triage, stopReason, stopDetail, evaluation, verifierGaps, completedRounds);
  }
}

function roundValues(count, usd) { return usd > 0 ? round6(count / usd) : (count > 0 ? 'unbounded' : '0'); }

export async function runResearch(options) { return new ResearchController(options).run(); }
