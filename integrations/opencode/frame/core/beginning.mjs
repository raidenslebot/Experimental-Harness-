// Stable beginning (freeze) core: snapshot / restore / revalidate system + tools + ttl per session + model.
// The adapter persists each session's snapshots on disk in <user>/beginnings/<sessionID>.json and applies
// the tier-1 conditions (warm-load own-tool deletion, B6 trim before freeze, current permissions at call time,
// schema revalidation, ttl kept from the first request).
import fs from 'node:fs';
import path from 'node:path';
import { hash, readJson, writeJsonAtomic } from './util.mjs';

export const OWN_TOOLS = ['h'];

export function beginKey(sessionID, model) {
  return `${sessionID}:${model?.providerID ?? ''}/${model?.id ?? ''}`;
}
export function modelKey(model) { return `${model?.providerID ?? ''}/${model?.id ?? ''}`; }

export function schemaOf(tools) {
  const out = {};
  for (const name of Object.keys(tools ?? {}).sort()) out[name] = hash(JSON.stringify(tools[name]?.input ?? null));
  return out;
}
export function schemaHash(tools) { return hash(JSON.stringify(schemaOf(tools))); }

export function snapshot({ system, tools, at = Date.now(), flags = {} }) {
  return {
    system: structuredClone(system ?? []),
    tools: structuredClone(tools ?? {}),
    schema: schemaOf(tools),
    schemaHash: schemaHash(tools),
    at,
    ttl: undefined,
    ttlSet: false,
    ...flags,
  };
}

// Condition 3/4: permissions are checked by the adapter against current state; here only real tool changes
// unfreeze: a frozen tool missing now, or a common tool whose input schema hash changed. New tools added
// later do not unfreeze (they are dropped from the restored request); they appear in new sessions.
export function revalidate(snap, currentTools) {
  if (!snap) return { ok: false, reason: 'no-snapshot' };
  const cur = currentTools ?? {};
  const missing = Object.keys(snap.tools ?? {}).filter((n) => !(n in cur));
  const changed = Object.keys(snap.tools ?? {}).filter((n) => (n in cur) && hash(JSON.stringify(cur[n]?.input ?? null)) !== (snap.schema?.[n] ?? hash('null')));
  if (missing.length || changed.length) return { ok: false, reason: missing.length ? 'tool-missing' : 'schema-changed', missing, changed };
  return { ok: true, missing: [], changed: [] };
}

// Restore frozen system and tools into a live context event. Returns what drifted for logging (no text).
export function restore(event, snap) {
  const drift = { systemChanged: false, toolsAdded: [], toolsChanged: [] };
  const curSys = JSON.stringify(event.system ?? []);
  if (curSys !== JSON.stringify(snap.system)) {
    event.system.splice(0, event.system.length, ...structuredClone(snap.system));
    drift.systemChanged = true;
  }
  const cur = event.tools ?? {};
  for (const n of Object.keys(cur)) if (!(n in snap.tools)) { delete cur[n]; drift.toolsAdded.push(n); }
  for (const [n, def] of Object.entries(snap.tools)) {
    const now = cur[n];
    if (!now) continue; // revalidate() unfreezes when a frozen tool is really missing; never re-add stale
    if (now.description !== def.description || hash(JSON.stringify(now.input ?? null)) !== hash(JSON.stringify(def.input ?? null))) {
      now.description = def.description;
      now.input = structuredClone(def.input);
      drift.toolsChanged.push(n);
    }
  }
  event.tools = cur;
  return drift;
}

export function deleteOwnTools(tools) {
  const removed = [];
  for (const n of OWN_TOOLS) if (tools && n in tools) { delete tools[n]; removed.push(n); }
  return removed;
}

export function beginningFile(dir, sessionID) {
  const safe = String(sessionID).replace(/[^A-Za-z0-9_.-]/g, '_');
  return path.join(dir, `${safe}.json`);
}
export function loadSession(dir, sessionID) {
  const v = readJson(beginningFile(dir, sessionID), null);
  return v && typeof v === 'object' && v.models ? v : { version: 1, sessionID, models: {} };
}
export function saveSession(dir, sessionID, store) {
  writeJsonAtomic(beginningFile(dir, sessionID), { version: 1, sessionID, ...store });
}
