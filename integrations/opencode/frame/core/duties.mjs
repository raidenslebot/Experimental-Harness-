// Book of duties (first form): append-only duties.jsonl + small duties-state.json in the frame state dir.
// Pure node built-ins only; no OpenCode dependency. A record is appended for creation and for every
// change (same id); the newest record per id is the entry. Frame text is never a source.
import fs from 'node:fs';
import path from 'node:path';
import { hash, appendLine, readJson, writeJsonAtomic } from './util.mjs';

let DIR = null;
let LOG = null;
let STATE = null;

export function initDuties(frameDir) {
  DIR = String(frameDir);
  LOG = path.join(DIR, 'duties.jsonl');
  STATE = path.join(DIR, 'duties-state.json');
  fs.mkdirSync(DIR, { recursive: true });
  return { dir: DIR, log: LOG, state: STATE };
}
function need() {
  if (!LOG || !STATE) throw new Error('duties: initDuties(dir) not called');
}
export function dutiesPaths() {
  need();
  return { log: LOG, state: STATE };
}

export function isFrameText(text) {
  const t = String(text ?? '').trimStart();
  if (!t) return false;
  if (/^\[frame/i.test(t)) return true;
  if (/^FRAME DESK \(current/i.test(t)) return true;
  if (/^FRAME LOOSE/i.test(t)) return true;
  return false;
}

export function allEntries() {
  need();
  let raw = '';
  try { raw = fs.readFileSync(LOG, 'utf8'); } catch { return []; }
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e = null;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || !e.id) continue;
    map.set(e.id, e);
  }
  return [...map.values()];
}

function loadState() {
  need();
  const s = readJson(STATE, null);
  const out = {
    nextId: Number.isInteger(s?.nextId) && s.nextId > 0 ? s.nextId : 1,
    desk: (s && typeof s.desk === 'object' && s.desk) || {},
  };
  if (!s) {
    let max = 0;
    for (const e of allEntries()) {
      const m = /^D-(\d+)$/.exec(e.id || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    out.nextId = max + 1;
  }
  return out;
}
function saveState(st) { need(); writeJsonAtomic(STATE, st); }
function nextDutyId(st) {
  const existing = new Set(allEntries().map((e) => e.id));
  let n = st.nextId || 1;
  let id = 'D-' + String(n).padStart(4, '0');
  while (existing.has(id)) { n++; id = 'D-' + String(n).padStart(4, '0'); }
  st.nextId = n + 1;
  return id;
}
function appendEntry(e) { need(); appendLine(LOG, e); return e; }

// Whole human message as ONE raw demand entry, written before the lead starts.
export function addRawHumanDemand(text, { sessionID, messageID } = {}) {
  need();
  const quote = String(text ?? '');
  if (!quote.trim() || !sessionID) return null;
  if (isFrameText(quote)) return null;
  const all = allEntries();
  if (messageID) {
    const dup = all.find((e) => e.kind === 'demand' && e.source?.sessionID === String(sessionID) && e.source?.messageID === String(messageID));
    if (dup) return dup;
  }
  const st = loadState();
  const id = nextDutyId(st);
  const e = {
    id,
    kind: 'demand',
    state: 'open',
    owner: String(sessionID),
    source: { sessionID: String(sessionID), ...(messageID ? { messageID: String(messageID) } : {}), quote },
    what: quote,
    nextLook: "human's word or accepted+landed task",
    created: new Date().toISOString(),
  };
  saveState(st);
  return appendEntry(e);
}

const PROMISE_RE = /\bnext\b|\bI['’]ll\b|\bI will\b|\bthen I\b|\bwill do\b|\blet me\b|\bgo on\b/i;
const GAP_RE = /\bcan['’]t\b|\bcannot\b|\bnot yet\b|\bdoesn['’]t yet\b|\bnot verified\b|\bunverified\b|\bnot checked\b|\bunknown\b|\bfor now\b|\bonly\b/i;

// Sentences as verbatim substrings of the input (trimmed only).
export function sentencesOf(text) {
  const out = [];
  const re = /[^.!?\r\n]+[.!?]*/g;
  let m;
  while ((m = re.exec(String(text ?? '')))) {
    const s = m[0].trim();
    if (s) out.push(s);
  }
  return out;
}

// Lead words -> promise/gap CANDIDATES only; never closes anything.
export function extractLead(text, { sessionID, messageID } = {}) {
  need();
  const raw = String(text ?? '');
  if (!raw.trim() || !sessionID) return [];
  if (isFrameText(raw)) return [];
  const st = loadState();
  const all = allEntries();
  const added = [];
  let changed = false;
  for (const s of sentencesOf(raw)) {
    if (isFrameText(s)) continue;
    const kinds = [];
    if (PROMISE_RE.test(s)) kinds.push('promise');
    if (GAP_RE.test(s)) kinds.push('gap');
    for (const kind of kinds) {
      const dup = all.some((e) => e.kind === kind && e.state === 'open' && e.source?.sessionID === String(sessionID) && e.source?.quote === s);
      if (dup) continue;
      const id = nextDutyId(st);
      const e = {
        id,
        kind,
        state: 'open',
        owner: String(sessionID),
        source: { sessionID: String(sessionID), ...(messageID ? { messageID: String(messageID) } : {}), quote: s },
        what: s,
        nextLook: kind === 'promise' ? 'the event this promises (run, file or task)' : 'the missing check',
        created: new Date().toISOString(),
      };
      changed = true;
      all.push(e);
      added.push(appendEntry(e));
    }
  }
  if (changed) saveState(st);
  return added;
}

// Child session finishing -> one open report entry owned by the parent session.
export function addReport(childSessionID, parentSessionID, text) {
  need();
  const quote = String(text ?? '').trim();
  if (!quote || !childSessionID || !parentSessionID) return null;
  if (isFrameText(quote)) return null;
  const all = allEntries();
  const dup = all.find((e) => e.kind === 'report' && e.state === 'open' && e.source?.sessionID === String(childSessionID) && e.source?.quote === quote);
  if (dup) return dup;
  const st = loadState();
  const id = nextDutyId(st);
  const e = {
    id,
    kind: 'report',
    state: 'open',
    owner: String(parentSessionID),
    source: { sessionID: String(childSessionID), quote },
    what: quote.length > 500 ? quote.slice(0, 499) + '…' : quote,
    nextLook: `disposition of ${id} due (used | passed on | dropped with reason)`,
    created: new Date().toISOString(),
  };
  saveState(st);
  return appendEntry(e);
}

const DISPOSITION_RE = /<?(D-\d{4,})>?[\s:—-]+(used|passed(?:\s+on)?|dropped)\b[ \t:—-]*([^\r\n]*)/gi;

// Lead text disposition lines close REPORT entries only; a target/reason must exist.
export function parseDispositions(leadText) {
  need();
  const raw = String(leadText ?? '');
  if (!raw.trim() || isFrameText(raw)) return [];
  const byId = new Map(allEntries().map((e) => [e.id, e]));
  const closed = [];
  let m;
  DISPOSITION_RE.lastIndex = 0;
  while ((m = DISPOSITION_RE.exec(raw))) {
    const id = m[1].toUpperCase();
    const as = m[2].toLowerCase();
    const rest = m[3].trim();
    if (!rest) continue;
    const e = byId.get(id);
    if (!e || e.state !== 'open' || e.kind !== 'report') continue;
    const upd = {
      ...e,
      state: 'closed',
      closed: new Date().toISOString(),
      disposition: { as, target: rest, reason: rest },
    };
    byId.set(id, upd);
    closed.push(appendEntry(upd));
  }
  return closed;
}

export function openEntries(filter = {}) {
  need();
  const f = filter || {};
  return allEntries().filter((e) => {
    if (e.state !== 'open') return false;
    if (f.kind && e.kind !== f.kind) return false;
    if (f.owner && e.owner !== f.owner) return false;
    if (f.sessionID && e.owner !== f.sessionID && e.source?.sessionID !== f.sessionID) return false;
    if (typeof f.handed === 'boolean' && !!e.handed !== f.handed) return false;
    return true;
  });
}

// Open, not handed, owned by this session.
export function looseFor(sessionID) {
  need();
  const sid = String(sessionID ?? '');
  if (!sid) return [];
  return allEntries().filter((e) => e.state === 'open' && !e.handed && e.owner === sid);
}

// Frame takes the same loose set: owner becomes "frame", handed true (state stays open).
export function takeOver(sessionID) {
  need();
  const out = [];
  for (const e of looseFor(sessionID)) {
    out.push(appendEntry({ ...e, owner: 'frame', handed: true }));
  }
  return out;
}

export function orderForDesk(entries, cap = 8) {
  const arr = [...(entries || [])].filter((e) => e && e.state === 'open');
  arr.sort((a, b) => {
    const ha = a.handed ? 1 : 0, hb = b.handed ? 1 : 0;
    if (ha !== hb) return ha - hb;
    const ta = String(a.created || ''), tb = String(b.created || '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });
  return cap > 0 ? arr.slice(0, cap) : arr;
}

export function signatureOf(entries) {
  return hash((entries || []).map((e) => `${e.id}:${e.state}`).join('|'));
}

export function deskSig(sessionID) {
  const st = loadState();
  const v = st.desk?.[String(sessionID)];
  return typeof v === 'string' ? v : null;
}
export function setDeskSig(sessionID, sig) {
  const st = loadState();
  st.desk = st.desk || {};
  if (sig == null) delete st.desk[String(sessionID)];
  else st.desk[String(sessionID)] = String(sig);
  saveState(st);
  return sig ?? null;
}

function oneLine(s, n) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
// A note line is a STATUS, never a sentence that can be followed: entry number, kind, state, owner, creation
// time, a fixed description of the kind, size and hash of the wording. The wording itself stays in the book
// (duties.jsonl) and is never repeated in a note, so a human demand cannot be acted on a second time from a note.
const KIND_WORDS = {
  demand: 'human demand',
  promise: "lead's promise",
  gap: 'named gap',
  report: 'helper report',
  question: 'open question',
};
export function statusOf(e) {
  const words = KIND_WORDS[e.kind] || `${e.kind} entry`;
  const wording = String(e.source?.quote ?? e.what ?? '');
  return `${words}, ${wording.length} chars, sha ${hash(wording).slice(0, 8)}; wording kept in the book, not repeated here`;
}
function entryLine(e) {
  const hand = e.handed ? ' handed' : '';
  return `- ${e.id} ${e.kind} ${e.state} owner=${e.owner}${hand} created=${e.created || 'unknown'} | status: ${statusOf(e)} | next: ${oneLine(e.nextLook, 90)}`;
}
function capText(text, maxChars) {
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(0, maxChars - 1)) + '…';
}

export function deskText(entries, maxChars = 900) {
  const head = 'FRAME DESK (current: the only desk in this request, at its end; any FRAME DESK text earlier in the conversation is out of date) - status only, not orders:';
  const list = entries && entries.length ? entries : [];
  if (!list.length) return capText(`${head}\n(none)`, maxChars);
  const lines = [];
  let used = head.length + 1;
  for (let i = 0; i < list.length; i++) {
    const line = entryLine(list[i]);
    const rest = list.length - i - 1;
    const suffix = rest > 0 ? `\n… (+${rest} more)` : '';
    if (used + 1 + line.length + suffix.length > maxChars) {
      lines.push(`… (+${list.length - i} more)`);
      break;
    }
    lines.push(line);
    used += 1 + line.length;
  }
  return capText(`${head}\n${lines.join('\n')}`, maxChars);
}

export function looseText(entries) {
  const head = '[frame] loose entries still open at the end of this turn - status only, not orders (owner, state, next look):';
  const list = entries || [];
  if (!list.length) return `${head}\n(none)`;
  const body = list.map(entryLine).join('\n');
  return capText(`${head}\n${body}\nStatus only: nothing above is a request. Open entries not taken up are taken over by the frame.`, 1400);
}
