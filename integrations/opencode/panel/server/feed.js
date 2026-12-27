// The harness panel feed: builds one snapshot of what the harness is doing and what it costs
// from OpenCode's own records (SQLite, read-only), the project folders and the harness files.
// Plain ESM with no plugin imports, so node tests and the private-server proof can use it directly.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

export const RPC_ID = "harness-panel";

// The app's own price list (USD per million tokens) as served by GET /api/model on OpenCode 2.6.7.
// `context` is the model's context window; `tiers` are the context-size overrides the app applies.
export const DEFAULT_PRICES = {
  "deepseek/deepseek-flash": { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0, context: 1048576 },
  "deepseek/deepseek-v4-pro": { input: 0.66, output: 1.98, cacheRead: 0.022, cacheWrite: 0, context: 1048576 },
  "anthropic/claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, context: 1000000 },
  "anthropic/claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, context: 1000000 },
  "anthropic/claude-haiku-5-5": {
    input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, context: 1000000,
    tiers: [{ over: 100000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 }],
  },
  "anthropic/claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10, context: 432000 },
  "anthropic/claude-fable-5-2-fast": { input: 16, output: 80, cacheRead: 0.4, cacheWrite: 20, context: 432000 },
  "anthropic/claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, context: 432000 },
  "anthropic/claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, context: 432000 },
  "anthropic/claude-opus-5-5-fast": { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10, context: 432000 },
  "anthropic/claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5, context: 432000 },
  "anthropic/claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, context: 432000 },
  "anthropic/claude-opus-5-fast": { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5, context: 432000 },
  "anthropic/claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5, context: 432000 },
  "anthropic/claude-fable-5": { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5, context: 432000 },
  "anthropic/claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, context: 432000 },
  "anthropic/claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, context: 432000 },
  "anthropic/claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75, context: 432000 },
  "anthropic/claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25, context: 432000 },
  "anthropic/claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25, context: 200000 },
  "anthropic/claude-haiku-4-5-20251001": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25, context: 200000 },
};

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const SILENT_AFTER = 5 * MINUTE;
const COURSE_BUCKET = 10 * MINUTE;

export const defaultDbPath = () =>
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "opencode", "opencode.db");
export const defaultConfigDir = () =>
  path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode");

const iso = (ms) => (ms == null || !Number.isFinite(Number(ms)) ? null : new Date(Number(ms)).toISOString());
const r6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;
const clampText = (s, max) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
};
const baseName = (p) => String(p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(p || "");

function parseJson(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

function modelKey(d) {
  const m = d?.model;
  if (!m || typeof m !== "object") return null;
  const id = m.id || m.modelID;
  if (!id) return null;
  return m.providerID ? `${m.providerID}/${id}` : String(id);
}

function familyOf(key, d) {
  const provider = d?.model?.providerID || "";
  const id = d?.model?.id || d?.model?.modelID || "";
  if (provider === "anthropic" || /claude/i.test(id) || /claude/i.test(key || "")) return "claude";
  if (provider === "deepseek" || /deepseek/i.test(id) || /deepseek/i.test(key || "")) return "deepseek";
  return null;
}

// USD of one completed assistant step, from its token counts and the price list; null when the model is unknown.
export function stepCost(d, prices = DEFAULT_PRICES) {
  const key = modelKey(d);
  const tokens = d?.tokens;
  if (!tokens) return null;
  let p = key ? prices[key] : null;
  if (!p && d?.model?.providerID === "opencode") p = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  if (!p) return null;
  const input = Number(tokens.input) || 0;
  const output = Number(tokens.output) || 0;
  const reasoning = Number(tokens.reasoning) || 0;
  const read = Number(tokens.cache?.read) || 0;
  const write = Number(tokens.cache?.write) || 0;
  const context = input + read + write;
  let tier = null;
  for (const t of p.tiers || []) if (context > t.over && (!tier || t.over > tier.over)) tier = t;
  const rate = (name) => (tier && typeof tier[name] === "number" ? tier[name] : p[name]);
  return (
    (input * rate("input") + (output + reasoning) * rate("output") + read * rate("cacheRead") + write * rate("cacheWrite")) /
    1e6
  );
}

function toolWords(d) {
  const name = String(d?.name || "tool");
  const input = d?.state?.input && typeof d.state.input === "object" ? d.state.input : {};
  let text;
  switch (name) {
    case "shell":
      text = `runs a command: ${clampText(input.command ?? "", 70)}`;
      break;
    case "execute":
      text = input.code ? `runs code: ${clampText(input.code, 70)}` : "runs code";
      break;
    case "read":
      text = `reads ${clampText(input.path || input.filePath || "a file", 78)}`;
      break;
    case "edit":
    case "write":
    case "patch":
      text = `changes ${clampText(input.path || input.filePath || "a file", 78)}`;
      break;
    case "glob":
      text = `searches files: ${clampText(input.pattern ?? "", 70)}`;
      break;
    case "grep":
      text = `searches: ${clampText(input.pattern ?? "", 70)}`;
      break;
    case "webfetch":
      text = `opens ${clampText(input.url ?? "", 78)}`;
      break;
    case "websearch":
      text = `searches the web: ${clampText(input.query ?? "", 68)}`;
      break;
    case "skill":
      text = `loads skill ${clampText(input.skill || input.name || "", 70)}`;
      break;
    case "subagent":
      text = `starts helper ${clampText(input.agent ?? "", 24)}: ${clampText(input.description ?? "", 50)}`;
      break;
    case "question":
      text = "asks the human";
      break;
    case "generate_image":
      text = input.path ? `draws ${baseName(input.path)}` : "draws a picture";
      break;
    case "generate_video":
      text = input.path ? `makes a video ${baseName(input.path)}` : "makes a video";
      break;
    default:
      text = `uses ${name}`;
  }
  return clampText(text, 90);
}

function partOutput(state) {
  const c = state?.content;
  if (!c) return "";
  if (typeof c === "string") return c;
  if (Array.isArray(c))
    return c
      .map((x) => (typeof x === "string" ? x : x && x.type === "text" ? String(x.text ?? "") : ""))
      .filter(Boolean)
      .join("\n");
  if (typeof c === "object" && typeof c.text === "string") return c.text;
  return "";
}

const TEST_CMD =
  /(?:^|(?:&&|\|\||;|\n)\s*)(?:cd\s+[^;&|\n]+\s*(?:&&|;)\s*)?(?:node\s+--test(?:\b|=)|node\s+[^\n;&|]*\.test\.(?:mjs|cjs|js|ts)\b|npm\s+(?:run\s+)?test\b|pnpm\s+(?:run\s+)?test\b|yarn\s+test\b|bun\s+test\b|deno\s+test\b|pytest\b|python(?:\d+)?\s+-m\s+pytest\b|cargo\s+test\b|go\s+test\b|dotnet\s+test\b|h(?:\.mjs)?\s+test\b)/i;

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|svg|tga|psd|dds)$/i;
const REPORT_EXT = /\.(md|txt|pdf)$/i;

// ok and the proof line of a test command's output; ok null when the output does not say.
export function testVerdict(output) {
  const lines = String(output ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let pass = null;
  let fail = null;
  let passLine = null;
  let failLine = null;
  let explicitFail = null;
  let explicitPass = null;
  for (const line of lines) {
    let m;
    if ((m = /(?:^|[\s#ℹ✔])pass\s+(\d+)\b/i.exec(line)) || (m = /\b(\d+)\s+pass(?:ed|ing)?\b/i.exec(line))) {
      pass = (pass ?? 0) + Number(m[1]);
      if (!passLine) passLine = line;
    }
    if (
      (m = /(?:^|[\s#ℹ✖×])fails?\s+(\d+)\b/i.exec(line)) ||
      (m = /\bfail(?:ed|ing)?\s*[:=]?\s+(\d+)\b/i.exec(line)) ||
      (m = /\b(\d+)\s+(?:failed|failing)\b/i.exec(line))
    ) {
      fail = (fail ?? 0) + Number(m[1]);
      if (!failLine) failLine = line;
    }
    if (/^(?:FAIL|FAILED|not ok)\b/.test(line) && !explicitFail) explicitFail = line;
    if (/\b(?:all\s+tests?\s+passed|tests?\s+passed|PASS)\b/i.test(line) && !/\bfail/i.test(line) && !explicitPass)
      explicitPass = line;
  }
  if (fail != null && fail > 0) return { ok: false, proof: clampText(failLine || explicitFail || `${fail} failed`, 200) };
  if (pass != null && pass > 0) return { ok: true, proof: clampText(passLine || `${pass} passed`, 200) };
  if (fail === 0 && pass != null && pass > 0) return { ok: true, proof: clampText(passLine, 200) };
  if (explicitFail) return { ok: false, proof: clampText(explicitFail, 200) };
  if (explicitPass) return { ok: true, proof: clampText(explicitPass, 200) };
  if (fail === 0) return { ok: null, proof: clampText(failLine, 200) };
  return { ok: null, proof: null };
}

function projectMeta(dir, cache) {
  if (cache.has(dir)) return cache.get(dir);
  let meta = { name: baseName(dir), harness: baseName(dir), hasHarness: false };
  try {
    const file = path.join(dir, ".harness", "project.json");
    if (fs.existsSync(file)) {
      const p = parseJson(fs.readFileSync(file, "utf8"));
      if (p) {
        meta = {
          name: String(p.name || p.harness || baseName(dir)),
          harness: String(p.harness || p.name || baseName(dir)),
          hasHarness: true,
        };
      }
    }
  } catch {
    /* folder unreadable: keep the folder name */
  }
  cache.set(dir, meta);
  return meta;
}

function gitOut(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

export function projectInfo(folder, opts = {}, now = Date.now()) {
  const cache = new Map();
  const meta = projectMeta(folder, cache);
  let version = null;
  let behind = null;
  try {
    const liveFile = path.join(folder, ".harness", "state", "live", "current");
    const versionFile = path.join(folder, ".harness", "VERSION");
    const live = fs.existsSync(liveFile) ? fs.readFileSync(liveFile, "utf8").trim() : "";
    const ver = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, "utf8").trim() : "";
    version = live || ver || null;
    if (live && opts.git !== false) {
      const count = gitOut(["rev-list", "--count", `${live}..HEAD`, "--", ".harness"], folder);
      if (count != null && /^\d+$/.test(count)) behind = Number(count);
    }
  } catch {
    /* unknown stays null */
  }
  return { name: meta.name, harness: meta.harness, folder, live: { version, behind }, hasHarness: meta.hasHarness };
}

function gitCommits(folders, now) {
  const cutoff = now - DAY;
  const out = [];
  for (const folder of folders) {
    try {
      if (!fs.existsSync(folder)) continue;
      const text = gitOut(
        ["log", `--since=${new Date(cutoff).toISOString()}`, "--format=%H%x1f%aI%x1f%an%x1f%s"],
        folder,
      );
      if (!text) continue;
      for (const line of text.split(/\r?\n/)) {
        const [sha, at, author, subject] = line.split("\x1f");
        if (!sha || !at) continue;
        const t = Date.parse(at);
        if (!Number.isFinite(t) || t < cutoff) continue;
        out.push({ sha, at: iso(t), author: author || "", subject: subject || "", folder });
      }
    } catch {
      /* not a repository or git missing: no commits from here */
    }
  }
  return out;
}

function toolResultsOf(rows, sessionId, broken) {
  const out = [];
  for (const row of rows) {
    const d = parseJson(row.data);
    if (!d) {
      broken.count += 1;
      continue;
    }
    const name = String(d.name || "");
    const status = d.state?.status || "";
    const input = d.state?.input && typeof d.state.input === "object" ? d.state.input : {};
    const at = iso(row.time_created);
    const key = `${sessionId}|${row.message_id}|${row.ordinal}`;
    if (name === "generate_image" || name === "generate_video") {
      if (status === "completed" || status === "error") {
        const file = input.path || null;
        out.push({
          key,
          at,
          kind: "picture",
          title: file ? baseName(file) : clampText(input.prompt || `made by ${name}`, 80),
          ok: status === "completed",
          proof: status === "completed" ? `${name} completed` : `${name} error`,
          path: file,
          sessionId,
        });
      }
      continue;
    }
    if (name === "write" || name === "edit" || name === "patch") {
      if (status !== "completed") continue;
      const file = input.path || input.filePath || input.file || null;
      if (!file) continue;
      if (IMAGE_EXT.test(file)) {
        out.push({ key, at, kind: "picture", title: baseName(file), ok: true, proof: null, path: file, sessionId });
      } else if (REPORT_EXT.test(file)) {
        out.push({ key, at, kind: "report", title: baseName(file), ok: true, proof: null, path: file, sessionId });
      }
      continue;
    }
    if (name === "shell" || name === "execute") {
      const command = String(name === "shell" ? input.command ?? "" : input.code ?? "");
      if (!TEST_CMD.test(command)) continue;
      if (status !== "completed" && status !== "error") continue;
      const output = partOutput(d.state) || (typeof d.state?.error === "string" ? d.state.error : "");
      const verdict = testVerdict(output);
      out.push({
        key,
        at,
        kind: "test",
        title: clampText(command, 120),
        ok: verdict.ok,
        proof: verdict.proof,
        path: null,
        sessionId,
      });
    }
  }
  return out;
}

function rootOf(id, parentMap) {
  let current = id;
  for (let i = 0; i < 64; i++) {
    const p = parentMap.get(current);
    if (p == null) return current;
    current = p;
  }
  return current;
}

function tierOf(s, leads) {
  if (s.agent === "fixme") return 0.5;
  if (Object.hasOwn(leads, s.id)) return 1.5;
  if (s.agent === "judge") return "teacher";
  if (s.agent === "artist") return "artist";
  if (s.agent === "manager") return 2;
  if (!s.parent_id) return 1;
  return 3;
}

// Reads everything for one session; cached by signature so only changed conversations are read again.
function detailSession(db, s, cutoff24, broken) {
  const detail = {
    steps: 0,
    lastTokens: null,
    lastModel: null,
    lastError: false,
    idleOutcome: null,
    lastMsgAt: 0,
    lastStep: "",
    said: "",
    toolResults: [],
  };
  let messages = [];
  try {
    messages = db
      .prepare("select id, type, time_created, data from session_message where session_id = ? order by seq")
      .all(s.id);
  } catch {
    messages = [];
  }
  let lastAssistant = null;
  let lastIdle = null;
  for (const m of messages) {
    const d = parseJson(m.data);
    if (!d) {
      broken.count += 1;
      continue;
    }
    if ((m.time_created || 0) > detail.lastMsgAt) detail.lastMsgAt = m.time_created || 0;
    if (m.type === "assistant") {
      lastAssistant = d;
      if (d.tokens) {
        detail.steps += 1;
        detail.lastTokens = d.tokens;
        detail.lastModel = d.model || detail.lastModel;
      }
    } else if (m.type === "idle") {
      lastIdle = d;
    }
  }
  if (lastAssistant) {
    detail.lastError = Boolean(lastAssistant.error) || lastAssistant.finish === "error" || lastAssistant.rawFinish === "error";
  }
  detail.idleOutcome = s.idle_outcome || (lastIdle ? lastIdle.outcome || null : null);
  try {
    const row = db
      .prepare(
        "select data from session_part where session_id = ? and type = 'tool' order by time_created desc, ordinal desc limit 1",
      )
      .get(s.id);
    if (row) {
      const d = parseJson(row.data);
      if (d) detail.lastStep = toolWords(d);
      else broken.count += 1;
    }
  } catch {
    /* no tool part readable */
  }
  try {
    const row = db
      .prepare(
        "select data from session_part where session_id = ? and type = 'text' order by time_created desc, ordinal desc limit 1",
      )
      .get(s.id);
    if (row) {
      const d = parseJson(row.data);
      if (d) detail.said = clampText(d.text, 280);
      else broken.count += 1;
    }
  } catch {
    /* no text part readable */
  }
  try {
    const rows = db
      .prepare(
        "select message_id, ordinal, time_created, data from session_part where session_id = ? and type = 'tool' and time_created >= ? order by time_created",
      )
      .all(s.id, cutoff24);
    detail.toolResults = toolResultsOf(rows, s.id, broken);
  } catch {
    detail.toolResults = [];
  }
  return detail;
}

function sessionSignature(s) {
  return [s.time_updated, s.time_busy, s.time_idle, s.idle_outcome, s.cost, s.title, s.agent, s.model].join("\u0001");
}

function contextWindow(key, prices) {
  if (key && prices[key] && prices[key].context) return prices[key].context;
  if (key && /deepseek/.test(key)) return 1048576;
  if (key && /claude/.test(key)) return 1000000;
  return null;
}

// Builds the snapshot from an open read-only database.
// engine = { now, cache: Map, gitRun: bool, gitCached: [] } ; returns { snapshot, gitRan, gitCommits, foldersKey }
function buildSnapshot(db, opts, engine) {
  const now = engine.now;
  const prices = opts.prices || DEFAULT_PRICES;
  const broken = { count: 0 };
  const metaCache = new Map();
  const cutoff24 = now - DAY;
  const unknown = [];

  let leads = {};
  try {
    const p = opts.leadsPath || (opts.configDir ? path.join(opts.configDir, "harness-leads.json") : null);
    if (p && fs.existsSync(p)) {
      const v = parseJson(fs.readFileSync(p, "utf8"));
      if (v) leads = v;
    }
  } catch {
    /* missing or unreadable lead file means none */
  }

  let moneyEntry = null;
  let moneyEntryTime = null;
  try {
    const p = path.join(opts.configDir || defaultConfigDir(), "harness-money.json");
    if (fs.existsSync(p)) {
      const v = parseJson(fs.readFileSync(p, "utf8"));
      const c = v?.claude;
      if (c && typeof c.left === "number" && Number.isFinite(c.left)) {
        moneyEntry = c.left;
        moneyEntryTime = Date.parse(c.at);
        if (!Number.isFinite(moneyEntryTime)) moneyEntryTime = null;
      }
    }
  } catch {
    /* a broken money entry counts as none */
  }

  // --- sessions in the last 24 hours ---
  let sessions = [];
  try {
    sessions = db
      .prepare(
        `select id, parent_id, project_id, directory, title, agent, model, cost,
                time_created, time_updated, time_busy, time_idle, idle_outcome
           from session_v2
          where time_updated >= ? and time_archived is null
          order by time_created, id`,
      )
      .all(cutoff24);
  } catch (e) {
    unknown.push({ what: "minds", why: `the session table could not be read: ${e?.message || e}` });
  }

  // parent links and busy children over the whole table (small) for lead and waiting facts
  const parentMap = new Map();
  const busyChildren = new Map();
  try {
    const rows = db.prepare("select id, parent_id, time_busy, time_idle from session_v2").all();
    for (const r of rows) {
      parentMap.set(r.id, r.parent_id ?? null);
      const busy = r.time_busy != null && Number(r.time_busy) > Number(r.time_idle ?? 0);
      if (busy && r.parent_id) {
        if (!busyChildren.has(r.parent_id)) busyChildren.set(r.parent_id, []);
        busyChildren.get(r.parent_id).push(r.id);
      }
    }
  } catch {
    for (const s of sessions) parentMap.set(s.id, s.parent_id ?? null);
  }

  const cache = engine.cache;
  const minds = [];
  const mindIndex = new Map();
  const allToolResults = [];
  const folders = new Set();
  const foldersMeta = new Map();

  for (const s of sessions) {
    const sig = sessionSignature(s);
    let cached = cache.get(s.id);
    if (!cached || cached.sig !== sig || cached.cutoff !== cutoff24) {
      let detail;
      try {
        detail = detailSession(db, s, cutoff24, broken);
      } catch {
        detail = { steps: 0, lastTokens: null, lastModel: null, lastError: false, idleOutcome: null, lastMsgAt: 0, lastStep: "", said: "", toolResults: [] };
      }
      cached = { sig, cutoff: cutoff24, detail };
      cache.set(s.id, cached);
    }
    const detail = cached.detail;
    allToolResults.push(...detail.toolResults);
    if (s.directory) folders.add(s.directory);
    const meta = projectMeta(s.directory || "", metaCache);
    foldersMeta.set(s.directory, meta);

    const model = parseJson(s.model) || detail.lastModel || null;
    const modelName = model && model.id ? (model.providerID ? `${model.providerID}/${model.id}` : model.id) : null;
    const effort = model && model.variant ? String(model.variant) : null;

    const title = s.title ? String(s.title) : null;
    let name = null;
    let task = title;
    if (title) {
      const m = /^([^:\n]{1,60}):\s*([\s\S]+)$/.exec(title);
      if (m) {
        name = m[1].trim();
        task = m[2].trim();
      }
    }

    const lastAt = Math.max(Number(s.time_updated) || 0, detail.lastMsgAt || 0);
    const busy = s.time_busy != null && Number(s.time_busy) > Number(s.time_idle ?? 0);
    const kids = busyChildren.get(s.id) || [];
    let state;
    let waitingFor = [];
    if (busy) {
      state = now - lastAt > SILENT_AFTER ? "silent" : "working";
    } else if (kids.length > 0) {
      state = "waiting";
      waitingFor = kids.slice().sort();
    } else if (detail.idleOutcome === "failed" || (detail.idleOutcome == null && detail.lastError)) {
      state = "failed";
    } else {
      state = "done";
    }

    const tier = tierOf(s, leads);
    let lead = null;
    if (tier === 1.5) lead = typeof leads[s.id] === "string" ? leads[s.id] : String(leads[s.id] ?? "");
    else if (s.parent_id) lead = rootOf(s.id, parentMap);

    const tokens = detail.lastTokens;
    const used = tokens
      ? (Number(tokens.input) || 0) + (Number(tokens.cache?.read) || 0) + (Number(tokens.cache?.write) || 0)
      : null;

    const mind = {
      id: s.id,
      name,
      task,
      tier,
      agent: s.agent ?? null,
      parent: s.parent_id ?? null,
      lead,
      project: meta.name,
      model: modelName,
      effort,
      state,
      waitingFor,
      startedAt: iso(s.time_created),
      lastAt: iso(lastAt),
      lastStep: detail.lastStep || "",
      steps: detail.steps,
      cost: r6(s.cost),
      context: { used, window: contextWindow(modelName, prices) },
      said: detail.said || "",
    };
    minds.push(mind);
    mindIndex.set(s.id, mind);
  }

  // --- results: tool-derived, then commits ---
  const results = [];
  const seenKeys = new Set();
  const seenFiles = new Set();
  // a picture or report written (or edited) more than once is one result: the newest write wins
  const fileResults = allToolResults
    .filter((r) => r.kind === "picture" || r.kind === "report")
    .sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  for (const r of fileResults) {
    const fileKey = `${r.kind}|${r.path || r.title}`;
    if (seenKeys.has(r.key) || seenFiles.has(fileKey)) continue;
    seenKeys.add(r.key);
    seenFiles.add(fileKey);
    const mind = mindIndex.get(r.sessionId);
    results.push({
      at: r.at,
      kind: r.kind,
      title: r.title,
      by: mind ? mind.name || mind.task || mind.id : r.sessionId,
      project: mind ? mind.project : null,
      ok: r.ok,
      proof: r.proof,
      path: r.path,
    });
  }
  for (const r of allToolResults) {
    if (r.kind === "picture" || r.kind === "report") continue;
    if (seenKeys.has(r.key)) continue;
    seenKeys.add(r.key);
    const mind = mindIndex.get(r.sessionId);
    results.push({
      at: r.at,
      kind: r.kind,
      title: r.title,
      by: mind ? mind.name || mind.task || mind.id : r.sessionId,
      project: mind ? mind.project : null,
      ok: r.ok,
      proof: r.proof,
      path: r.path,
    });
  }

  const folderList = [...folders].filter(Boolean).sort();
  const foldersKey = folderList.join("\u0001");
  let gitRan = false;
  let gitList = engine.gitCached || [];
  if (engine.gitRun && opts.git !== false) {
    gitList = gitCommits(folderList, now);
    gitRan = true;
  }
  for (const c of gitList) {
    if (!folders.has(c.folder)) continue;
    results.push({
      at: c.at,
      kind: "commit",
      title: clampText(c.subject, 200),
      by: c.author,
      project: foldersMeta.get(c.folder)?.name || baseName(c.folder),
      ok: true,
      proof: String(c.sha).slice(0, 7),
      path: c.folder,
    });
  }
  results.sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  if (results.length > 300) results.length = 300;

  // --- money from the token counts of every completed step ---
  const localMidnight = new Date(now);
  localMidnight.setHours(0, 0, 0, 0);
  const todayStart = localMidnight.getTime();
  const hourStart = now - HOUR;
  const moneyCutoff = moneyEntryTime != null ? Math.min(cutoff24, moneyEntryTime - MINUTE) : cutoff24;
  const courseStart = Math.floor((now - DAY) / COURSE_BUCKET) * COURSE_BUCKET;
  const courseEnd = Math.floor(now / COURSE_BUCKET) * COURSE_BUCKET;

  const agg = {
    claude: { today: 0, hour: 0 },
    deepseek: { today: 0, hour: 0 },
    claudeSinceEntry: 0,
    course: new Map(),
    byModel: new Map(),
  };
  for (let t = courseStart; t <= courseEnd; t += COURSE_BUCKET) agg.course.set(t, { claude: 0, deepseek: 0 });

  let assistantRows = [];
  try {
    assistantRows = db
      .prepare("select session_id, time_created, data from session_message where type = 'assistant' and time_created >= ?")
      .all(moneyCutoff);
  } catch {
    assistantRows = [];
  }
  for (const row of assistantRows) {
    const d = parseJson(row.data);
    if (!d) {
      broken.count += 1;
      continue;
    }
    if (!d.tokens) continue;
    const t = Number(row.time_created) || 0;
    const key = modelKey(d) || "unknown/unknown";
    const computed = stepCost(d, prices);
    const cost = computed == null ? Number(d.cost) || 0 : computed;
    const fam = familyOf(key, d);
    if (fam && t >= todayStart) agg[fam].today += cost;
    if (fam && t >= hourStart) agg[fam].hour += cost;
    if (fam === "claude" && moneyEntryTime != null && t >= moneyEntryTime) agg.claudeSinceEntry += cost;
    const bucket = Math.floor(t / COURSE_BUCKET) * COURSE_BUCKET;
    const b = agg.course.get(bucket);
    if (b && fam) b[fam] += cost;
    if (t >= todayStart) {
      const bm = agg.byModel.get(key) || { model: key, today: 0, steps: 0 };
      bm.today += cost;
      bm.steps += 1;
      agg.byModel.set(key, bm);
    }
  }

  let claudeLeft = null;
  let claudeNote;
  if (moneyEntry != null && moneyEntryTime != null) {
    claudeLeft = r6(moneyEntry - agg.claudeSinceEntry);
    claudeNote = "counted from your entry";
  } else {
    claudeNote =
      "Anthropic gives no balance for an ordinary key; enter it in ~/.config/opencode/harness-money.json";
  }

  const balance = engine.balance || { left: null, at: 0, reason: null };
  const deepseekLeft = typeof balance.left === "number" && Number.isFinite(balance.left) ? balance.left : null;
  const deepseekHour = r6(agg.deepseek.hour);
  const hoursLeft = deepseekLeft != null && deepseekHour > 0 ? Math.round((deepseekLeft / deepseekHour) * 100) / 100 : null;

  const course = [...agg.course.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t: iso(t), claude: r6(v.claude), deepseek: r6(v.deepseek) }));
  const byModel = [...agg.byModel.values()]
    .map((m) => ({ model: m.model, today: r6(m.today), steps: m.steps }))
    .sort((a, b) => b.today - a.today);

  const money = {
    claude: { today: r6(agg.claude.today), hour: r6(agg.claude.hour), left: claudeLeft, note: claudeNote },
    deepseek: { today: r6(agg.deepseek.today), hour: deepseekHour, left: deepseekLeft, hoursLeft },
    course,
    byModel,
  };

  // --- attention ---
  const attention = [];
  for (const m of minds) {
    const who = m.name || m.task || m.id;
    if (m.state === "failed") {
      attention.push({ level: "high", text: `${who} ended in an error`, mind: m.id, at: m.lastAt });
    } else if (m.state === "silent") {
      const mins = Math.round((now - Date.parse(m.lastAt || now)) / MINUTE);
      attention.push({
        level: "high",
        text: `${who} is marked busy but silent for ${mins} minutes`,
        mind: m.id,
        at: m.lastAt,
      });
    }
  }
  if (hoursLeft != null && hoursLeft < 2) {
    attention.push({
      level: "high",
      text: `DeepSeek balance lasts about ${hoursLeft} ${hoursLeft === 1 ? "hour" : "hours"} at the present rate`,
      mind: null,
      at: iso(now),
    });
  }

  const project = projectInfo(opts.projectDir || process.cwd(), opts, now);
  if (project.live.behind != null && project.live.behind > 0) {
    attention.push({
      level: "medium",
      text: `the live harness version (${project.live.version}) is ${project.live.behind} commits behind`,
      mind: null,
      at: iso(now),
    });
  }

  // --- unknown ---
  unknown.push({
    what: "the state of each request of the human",
    why: "requests are not recorded in OpenCode's database; the harness's request record is not read by this feed yet",
  });
  if (claudeLeft == null) {
    unknown.push({
      what: "Claude balance left",
      why: "Anthropic gives no balance for an ordinary key; enter it once in ~/.config/opencode/harness-money.json",
    });
  }
  if (deepseekLeft == null) {
    unknown.push({
      what: "DeepSeek balance left",
      why: balance.reason || "not asked yet (no panel listening or first request still in flight)",
    });
  }
  unknown.push({
    what: "spend that is not a step (titles, compaction, /generate)",
    why: "OpenCode records those only in the session totals, without per-step token counts, so money counts steps only",
  });
  if (!project.hasHarness) {
    unknown.push({
      what: "the project's harness name and version",
      why: `no .harness/project.json in ${project.folder}`,
    });
  }
  if (broken.count > 0) {
    unknown.push({
      what: "some recorded rows",
      why: `${broken.count} row(s) in the database were malformed and were skipped`,
    });
  }

  const snapshot = {
    at: iso(now),
    project: { name: project.name, harness: project.harness, folder: project.folder, live: project.live },
    minds,
    money,
    results,
    attention,
    unknown,
  };
  return { snapshot, gitRan, gitCommits: gitList, foldersKey };
}

// One-shot snapshot from a database path (for tests, tools and the private-server proof).
export function snapshotOnce(opts = {}) {
  const now = opts.now ?? Date.now();
  const dbPath = opts.dbPath || defaultDbPath();
  let db = null;
  let snapshot;
  if (!fs.existsSync(dbPath)) {
    snapshot = {
      at: iso(now),
      project: (() => {
        const p = projectInfo(opts.projectDir || process.cwd(), opts, now);
        return { name: p.name, harness: p.harness, folder: p.folder, live: p.live };
      })(),
      minds: [],
      money: {
        claude: { today: 0, hour: 0, left: null, note: "no database" },
        deepseek: { today: 0, hour: 0, left: opts.balance?.left ?? null, hoursLeft: null },
        course: [],
        byModel: [],
      },
      results: [],
      attention: [],
      unknown: [{ what: "the harness's records", why: `database not found at ${dbPath}` }],
    };
    return snapshot;
  }
  db = openDb(dbPath);
  try {
    const res = buildSnapshot(
      db,
      opts,
      { now, cache: new Map(), gitRun: opts.git !== false, gitCached: [], balance: opts.balance || null },
    );
    snapshot = res.snapshot;
  } finally {
    try {
      db.close();
    } catch {
      /* already closed */
    }
  }
  return snapshot;
}

export function openDb(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
  } catch {
    /* best effort; reads still work */
  }
  return db;
}

const BALANCE_EVERY = 2 * MINUTE;

// DeepSeek's remaining USD balance with the key opencode.jsonc refers to. Never exposes the key.
export async function fetchDeepseekBalance(configDir = defaultConfigDir()) {
  let key = "";
  try {
    const file = path.join(configDir, "opencode.jsonc");
    if (fs.existsSync(file)) {
      const text = fs.readFileSync(file, "utf8");
      const m = /"apiKey"\s*:\s*"\{file:([^}]+)\}"/.exec(text);
      if (m) {
        let p = m[1].trim();
        if (p.startsWith("~")) p = path.join(os.homedir(), p.slice(1));
        if (fs.existsSync(p)) key = fs.readFileSync(p, "utf8").trim();
      }
    }
    if (!key) key = String(process.env.DEEPSEEK_API_KEY || "").trim();
    if (!key) return { left: null, reason: "no DeepSeek key found for opencode.jsonc" };
    const r = await fetch("https://api.deepseek.com/user/balance", {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { left: null, reason: `the DeepSeek balance request answered HTTP ${r.status}` };
    const j = await r.json();
    const infos = Array.isArray(j?.balance_infos) ? j.balance_infos : [];
    const usd = infos.find((b) => String(b.currency || "").toUpperCase() === "USD") || infos[0];
    const left = usd ? Number(usd.total_balance) : NaN;
    if (!Number.isFinite(left)) return { left: null, reason: "the DeepSeek balance answer carried no amount" };
    return { left, reason: null };
  } catch {
    return { left: null, reason: "the DeepSeek balance request failed" };
  }
}

// The incremental feed: does nothing until snapshot() is called, computes only when the database
// version or a minute boundary changed, emits `changed` at most once a second and only on real change.
export class Feed {
  constructor(opts = {}) {
    this.opts = {
      dbPath: defaultDbPath(),
      configDir: defaultConfigDir(),
      projectDir: process.cwd(),
      prices: DEFAULT_PRICES,
      now: () => Date.now(),
      fetchBalance: fetchDeepseekBalance,
      listenGraceMs: 15 * MINUTE,
      tickMs: 1000,
      gitEveryMs: 30000,
      ...opts,
    };
    this.db = null;
    this.dbError = null;
    this.timer = null;
    this.lastAsk = 0;
    this.lastVersion = null;
    this.lastMinute = -1;
    this.lastSnapshot = null;
    this.lastKey = "";
    this.lastEmit = 0;
    this.cache = new Map();
    this.git = { at: 0, version: null, foldersKey: "", commits: [] };
    this.balance = { left: null, at: 0, reason: null, inflight: null };
    this.emitFn = null;
  }

  setEmit(fn) {
    this.emitFn = fn;
  }

  openDb() {
    if (this.db) return this.db;
    this.db = openDb(this.opts.dbPath);
    this.dbError = null;
    return this.db;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch(() => {});
    }, this.opts.tickMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.db) {
      try {
        this.db.close();
      } catch {
        /* already closed */
      }
      this.db = null;
    }
    this.lastVersion = null;
    this.lastMinute = -1;
  }

  listening(now) {
    return this.lastAsk > 0 && now - this.lastAsk <= this.opts.listenGraceMs;
  }

  async refreshBalance() {
    if (this.balance.inflight) return this.balance.inflight;
    const p = (async () => {
      let result;
      try {
        result = await this.opts.fetchBalance(this.opts.configDir);
      } catch {
        result = { left: null, reason: "the DeepSeek balance request failed" };
      }
      this.balance = {
        left: typeof result?.left === "number" && Number.isFinite(result.left) ? result.left : null,
        at: this.opts.now(),
        reason: result?.reason || null,
        inflight: null,
      };
      this.lastMinute = -1;
      return this.balance;
    })();
    this.balance.inflight = p;
    try {
      return await p;
    } finally {
      if (this.balance.inflight === p) this.balance.inflight = null;
    }
  }

  async snapshot() {
    const now = this.opts.now();
    this.lastAsk = now;
    this.start();
    if (!this.balance.inflight && now - this.balance.at >= BALANCE_EVERY) {
      // never block a panel's first look on the network: the balance fills in a changed event shortly after
      this.refreshBalance()
        .then(() => this.tick())
        .catch(() => {});
    }
    await this.refresh(!this.lastSnapshot);
    return this.lastSnapshot;
  }

  async tick() {
    const now = this.opts.now();
    if (!this.listening(now)) {
      this.stop();
      return;
    }
    if (!this.balance.inflight && now - this.balance.at >= BALANCE_EVERY) {
      this.refreshBalance()
        .then(() => this.tick())
        .catch(() => {});
    }
    const changed = await this.refresh(false);
    if (changed) await this.emit(now);
  }

  async emit(now) {
    if (!this.lastSnapshot || !this.emitFn) return;
    if (now - this.lastEmit < 1000) return;
    this.lastEmit = now;
    try {
      await this.emitFn(JSON.parse(JSON.stringify(this.lastSnapshot)));
    } catch {
      /* a listener that went away never breaks the feed */
    }
  }

  async refresh(force) {
    const now = this.opts.now();
    const minute = Math.floor(now / MINUTE);
    let version = null;
    try {
      if (!this.db) this.openDb();
      const row = this.db.prepare("PRAGMA data_version").get();
      version = row ? JSON.stringify(row) : null;
    } catch (e) {
      this.dbError = String(e?.message || e);
      version = `error:${this.dbError}`;
    }
    const due = force || version !== this.lastVersion || minute !== this.lastMinute;
    if (!due && this.lastSnapshot) return false;

    let snapshot;
    let gitRan = false;
    let gitCommits = this.git.commits;
    let foldersKey = this.git.foldersKey;
    if (this.db) {
      const activity = version !== this.git.version;
      const foldersKnown = this.foldersKeyOf(this.db);
      const gitWanted =
        this.opts.git !== false &&
        (!this.lastSnapshot ||
          (now - this.git.at >= this.opts.gitEveryMs &&
            (activity || foldersKnown !== this.git.foldersKey || this.git.version === null)));
      const res = buildSnapshot(this.db, this.opts, {
        now,
        cache: this.cache,
        gitRun: gitWanted,
        gitCached: this.git.commits,
        balance: this.balance,
      });
      snapshot = res.snapshot;
      gitRan = res.gitRan;
      gitCommits = res.gitCommits;
      foldersKey = res.foldersKey;
      if (gitRan) this.git = { at: now, version, foldersKey: res.foldersKey, commits: res.gitCommits };
    } else {
      snapshot = snapshotOnce({
        dbPath: this.opts.dbPath,
        configDir: this.opts.configDir,
        projectDir: this.opts.projectDir,
        prices: this.opts.prices,
        now,
        git: false,
        balance: this.balance,
        leadsPath: this.opts.leadsPath,
      });
    }
    this.lastVersion = version;
    this.lastMinute = minute;
    const key = JSON.stringify({ ...snapshot, at: null });
    if (!this.lastSnapshot) {
      this.lastSnapshot = snapshot;
      this.lastKey = key;
      return true;
    }
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.lastSnapshot = snapshot;
      return true;
    }
    // nothing real changed; keep the fresh `at` for callers, no event
    this.lastSnapshot = snapshot;
    return false;
  }

  foldersKeyOf(db) {
    try {
      const rows = db
        .prepare(
          "select distinct directory from session_v2 where time_updated >= ? and time_archived is null and directory is not null",
        )
        .all(this.opts.now() - DAY);
      return rows
        .map((r) => r.directory)
        .sort()
        .join("\u0001");
    } catch {
      return "";
    }
  }
}
