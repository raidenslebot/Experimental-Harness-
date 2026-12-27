// The harness panel feed: builds one snapshot of what the harness is doing and what it costs
// from OpenCode's own records (SQLite, read-only), the project folders and the harness files.
// Plain ESM with no plugin imports, so node tests and the private-server proof can use it directly.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_PRICES, stepCost } from "../../cost.mjs";
import { credits as chatgptStepCredits } from "../../plan.mjs";
export { chatgptStepCredits };
export { DEFAULT_PRICES, stepCost };

export const RPC_ID = "harness-panel";

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const SILENT_AFTER = 5 * MINUTE;
const COURSE_BUCKET = 10 * MINUTE;
// The hourly rate comes from the last 5 minutes so that a stop is seen at once.
export const RATE_WINDOW = 5 * MINUTE;
// DeepSeek's balance answer arrives about 3 minutes late: spending recorded after that is not in it yet.
export const BALANCE_LAG = 3 * MINUTE;
// Claude's console reading lags about 2.5 minutes: a reading is booked against what had ended before that.
export const CLAUDE_LAG = 150000;
// Characters of streamed text per output token, by model family (measured on this harness's own records).
const CHARS_PER_TOKEN = { deepseek: 3.27, claude: 2.42 };
const charsPerToken = (family) => CHARS_PER_TOKEN[family] || 3.5;

export const defaultDbPath = () =>
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "opencode", "opencode.db");
export const defaultConfigDir = () =>
  path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode");

const iso = (ms) => (ms == null || !Number.isFinite(Number(ms)) ? null : new Date(Number(ms)).toISOString());
const r6 = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;
const clampText = (s, max) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}\u2026`;
};
const baseName = (p) => String(p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(p || "");

let quotaCache = { at: 0, value: null };
export function chatgptPlan(opts = {}, now = Date.now()) {
  const key = opts.planPath || opts.runPlan || "default";
  if (quotaCache.key === key && now - quotaCache.at < MINUTE && quotaCache.value) return quotaCache.value;
  const empty = (note) => ({ plan: null, fiveHour: null, week: null, readAt: null, note });
  try {
    const file = opts.planPath || path.join(opts.projectDir || process.cwd(), "integrations", "opencode", "plan.mjs");
    if (!opts.runPlan && !fs.existsSync(file)) return empty(`plan.mjs not found: ${file}`);
    const raw = (opts.runPlan || ((script) => execFileSync(process.execPath, [script, "--json"], {
      encoding: "utf8", timeout: 15000, windowsHide: true,
    })))(file);
    const plan = JSON.parse(raw);
    const short = plan.limits?.short, week = plan.limits?.weekly;
    if (!short || !week || !Number.isFinite(short.usedPercent) || !Number.isFinite(short.resetsAt) ||
        !Number.isFinite(week.usedPercent) || !Number.isFinite(week.resetsAt)) {
      const value = { ...empty(plan.reason || plan.error || "plan.mjs returned no valid quota windows"), plan };
      quotaCache = { at: now, key, value };
      return value;
    }
    const shortRate = Number(plan.observedCreditsPerHour) / Number(short.estimate?.creditsPerPercent);
    const value = {
      plan,
      fiveHour: { usedPercent: short.usedPercent, resetsAt: short.resetsAt, perHour: Number.isFinite(shortRate) ? shortRate : null },
      week: { usedPercent: week.usedPercent, resetsAt: week.resetsAt, perHour: Number.isFinite(shortRate) ?
        shortRate * Number(short.estimate?.creditsPerPercent) / Number(week.estimate?.creditsPerPercent) : null },
      readAt: iso(now),
      note: plan.status || "read",
    };
    quotaCache = { at: now, key, value };
    return value;
  } catch (error) {
    const value = empty(`plan.mjs unavailable: ${String(error?.message || error).slice(0, 180)}`);
    quotaCache = { at: now, key, value };
    return value;
  }
}

let grokCache = { at: 0, value: null };
export function grokPlan(opts = {}, now = Date.now()) {
  const key = opts.grokPath || opts.runGrok || "grok";
  if (grokCache.key === key && now - grokCache.at < MINUTE && grokCache.value) return grokCache.value;
  let value;
  try {
    const text = opts.runGrok ? opts.runGrok() :
      execFileSync(opts.grokPath || "grok", ["usage"], { encoding: "utf8", timeout: 10000, windowsHide: true });
    const percent = /Weekly limit:\s*(\d+(?:\.\d+)?)%/i.exec(text);
    const reset = /Next reset:\s*([^\r\n]+)/i.exec(text);
    if (!percent || !reset) throw new Error("grok usage did not return weekly percent and next reset");
    const stamp = /^([A-Z][a-z]+ \d{1,2}),\s*(\d{1,2}:\d{2})$/.exec(reset[1].trim());
    let parsed = stamp ? new Date(`${stamp[1]}, ${new Date(now).getFullYear()} ${stamp[2]}`) : new Date(NaN);
    if (Number.isFinite(parsed.getTime()) && parsed.getTime() <= now) {
      parsed = new Date(`${stamp[1]}, ${new Date(now).getFullYear() + 1} ${stamp[2]}`);
    }
    value = {
      week: { usedPercent: Number(percent[1]), resetsAt: Number.isFinite(parsed.getTime()) ? parsed.getTime() : null, perHour: null },
      readAt: iso(now),
      note: "Grok CLI Premium weekly usage; not OpenCode xai/grok-4.7 usage",
    };
  } catch (error) {
    value = { week: null, readAt: null, note: `grok usage unavailable: ${String(error?.message || error).slice(0, 160)} (CLI plan; not OpenCode xai/grok-4.7)` };
  }
  grokCache = { at: now, key, value };
  return value;
}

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
  if (provider === "openai") return "chatgpt";
  if (provider === "xai" || /grok/i.test(id) || /grok/i.test(key || "")) return "grok";
  return null;
}

function errorWords(e) {
  if (!e) return "";
  if (typeof e === "string") return clampText(e, 280);
  if (typeof e === "object") {
    const text = e.message || e.error || e.code || e.name;
    if (text) return clampText(text, 280);
    try {
      return clampText(JSON.stringify(e), 280);
    } catch {
      return "";
    }
  }
  return clampText(String(e), 280);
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
  const add = (which, n, line) => {
    if (which === "pass") {
      pass = (pass ?? 0) + n;
      if (!passLine) passLine = line;
    } else {
      fail = (fail ?? 0) + n;
      if (!failLine) failLine = line;
    }
  };
  for (const line of lines) {
    let m;
    const p1 = /(?:^|[\s#â„¹âœ”])pass\s+(\d+)\b/i.exec(line);
    const p2 = p1 ? null : /\b(\d+)\s+pass(?:ed|ing)\b/i.exec(line);
    if (p1) add("pass", Number(p1[1]), line);
    else if (p2) add("pass", Number(p2[1]), line);
    const f1 = /(?:^|[\s#â„¹âœ–Ã—])fails?\s+(\d+)\b/i.exec(line);
    const f2 = f1 ? null : /\b(\d+)\s+(?:failed|failing)\b/i.exec(line);
    const f3 = f1 || f2 ? null : /\bfail(?:ed|ing)?\s*[:=]\s*(\d+)\b/i.exec(line);
    if (f1) add("fail", Number(f1[1]), line);
    else if (f2) add("fail", Number(f2[1]), line);
    else if (f3) add("fail", Number(f3[1]), line);
    if (/^(?:FAIL|FAILED|not ok)\b/.test(line) && !explicitFail) explicitFail = line;
    if (/\b(?:all\s+tests?\s+passed|tests?\s+passed|PASS)\b/i.test(line) && !/\bfail/i.test(line) && !explicitPass)
      explicitPass = line;
  }
  if (fail != null && fail > 0)
    return { ok: false, proof: clampText(failLine || explicitFail || `${fail} failed`, 200), pass, fail };
  if (pass != null && pass > 0) return { ok: true, proof: clampText(passLine || `${pass} passed`, 200), pass, fail };
  if (explicitFail) return { ok: false, proof: clampText(explicitFail, 200), pass, fail };
  if (explicitPass) return { ok: true, proof: clampText(explicitPass, 200), pass, fail };
  if (fail === 0) return { ok: null, proof: clampText(failLine, 200), pass, fail };
  return { ok: null, proof: null, pass, fail };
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
        ["log", `--since=${new Date(cutoff).toISOString()}`, "--numstat", "--format=@@%H%x1f%aI%x1f%an%x1f%s"],
        folder,
      );
      if (!text) continue;
      let current = null;
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith("@@")) {
          const [sha, at, author, subject] = line.slice(2).split("\x1f");
          current = null;
          if (!sha || !at) continue;
          const t = Date.parse(at);
          if (!Number.isFinite(t) || t < cutoff) continue;
          current = { sha, at: iso(t), author: author || "", subject: subject || "", folder, files: [] };
          out.push(current);
        } else if (current && line.includes("\t")) {
          const [a, d, ...rest] = line.split("\t");
          const path = rest.join("\t");
          const added = /^\d+$/.test(a) ? Number(a) : 0;
          const deleted = /^\d+$/.test(d) ? Number(d) : 0;
          if (path) current.files.push({ added, deleted, path });
        }
      }
    } catch {
      /* not a repository or git missing: no commits from here */
    }
  }
  return out;
}

function toolResultsOf(rows, sessionId, broken, collector) {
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
        const made = file ? baseName(file) : clampText(input.prompt || "a picture", 80);
        out.push({
          key,
          at,
          kind: "picture",
          title: name === "generate_image" ? `Drew ${made}` : `Made video ${made}`,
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
      if (collector) {
        let added = 0;
        let removed = 0;
        if (name === "write") added = countLines(input.content);
        else if (name === "edit") {
          added = countLines(input.newString);
          removed = countLines(input.oldString);
        } else if (typeof input.patch === "string") {
          for (const line of input.patch.split(/\r?\n/)) {
            if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
            else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
          }
        }
        collector.writes.push({ path: file, added, removed, at: row.time_created, cls: fileClass(file) });
      }
      if (IMAGE_EXT.test(file)) {
        out.push({ key, at, kind: "picture", title: `Drew ${baseName(file)}`, ok: true, proof: null, path: file, sessionId });
      } else if (REPORT_EXT.test(file)) {
        out.push({ key, at, kind: "report", title: `Wrote ${baseName(file)}`, ok: true, proof: null, path: file, sessionId });
      }
      continue;
    }
    if (name === "shell" || name === "execute") {
      const command = String(name === "shell" ? input.command ?? "" : input.code ?? "");
      if (!TEST_CMD.test(command)) continue;
      if (status !== "completed" && status !== "error") continue;
      const output = partOutput(d.state) || (typeof d.state?.error === "string" ? d.state.error : "");
      const verdict = testVerdict(output);
      // Never a raw command in the title: plain words of what came out, or "Tests ran" when it can't be told.
      const title =
        verdict.ok === true
          ? verdict.pass != null && verdict.pass > 0
            ? `Tests passed: ${verdict.pass}`
            : "Tests passed"
          : verdict.ok === false
            ? verdict.fail != null && verdict.fail > 0
              ? `Tests failed: ${verdict.fail}`
              : "Tests failed"
            : "Tests ran";
      if (collector) {
        if (verdict.pass != null) collector.tests.passed += verdict.pass;
        if (verdict.fail != null) collector.tests.failed += verdict.fail;
      }
      out.push({
        key,
        at,
        kind: "test",
        title,
        ok: verdict.ok,
        proof: verdict.proof,
        path: null,
        pass: verdict.pass,
        fail: verdict.fail,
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

function tierRole(s, leads) {
  if (s.agent === "fixme") return { tier: 0.5, role: "caterer" };
  if (Object.hasOwn(leads, s.id)) return { tier: 1.5, role: "tier15" };
  if (s.agent === "judge") return { tier: 3, role: "teacher" };
  if (s.agent === "artist") return { tier: 3, role: "artist" };
  if (s.agent === "manager") return { tier: 2, role: "manager" };
  if (!s.parent_id) return { tier: 1, role: "tier1" };
  if (s.agent === "scout") return { tier: 3, role: "scout" };
  return { tier: 3, role: "worker" };
}

const MODEL_NAMES = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable", deepseek: "DeepSeek", flash: "Flash", pro: "Pro", gpt: "GPT", grok: "Grok" };
// "anthropic/claude-opus-5-6" reads "Opus 5.6"; "deepseek/deepseek-flash" reads "DeepSeek Flash".
function spokenModel(key) {
  if (!key) return null;
  const parts = String(key).split("/").pop().split("-").filter((p) => p !== "claude");
  const out = [];
  for (const p of parts) {
    if (/^\d+$/.test(p) && out.length > 0 && /^[\d.]+$/.test(out[out.length - 1])) out[out.length - 1] += `.${p}`;
    else out.push(MODEL_NAMES[p] || (/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)));
  }
  return out.join(" ") || null;
}

const CODE_EXT = new Set(["cs", "xml", "mjs", "js", "ts", "tsx", "py", "rs", "wgsl", "css", "json", "toml", "ps1"]);
const fileExt = (p) => {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(p || ""));
  return m ? m[1].toLowerCase() : "";
};
const fileClass = (p) => {
  const ext = fileExt(p);
  if (CODE_EXT.has(ext)) return "code";
  if (ext === "md" || ext === "txt" || ext === "pdf" || ext === "rst" || ext === "adoc") return "text";
  return "other";
};
const countLines = (text) => {
  if (text == null) return 0;
  const s = String(text);
  if (s === "") return 0;
  return s.split(/\r?\n/).length;
};

// Reads everything for one session; cached by signature so only changed conversations are read again.
function detailSession(db, s, cutoff24, broken, busy, prices, now) {
  const detail = {
    steps: 0,
    chatgptCredits: 0,
    chatgptCreditKnown: true,
    lastTokens: null,
    lastModel: null,
    lastError: false,
    idleOutcome: null,
    lastMsgAt: 0,
    lastPartAt: 0,
    lastActivityAt: 0,
    lastStep: "",
    toolSince: null,
    said: "",
    errorText: "",
    writes: [],
    tests: { passed: 0, failed: 0 },
    toolResults: [],
    runningEstimate: null,
  };
  let messages = [];
  try {
    messages = db
      .prepare("select id, type, time_created, time_updated, data from session_message where session_id = ? order by seq")
      .all(s.id);
  } catch {
    messages = [];
  }
  let lastAssistant = null;
  let lastIdle = null;
  let runningMsg = null;
  for (const m of messages) {
    const d = parseJson(m.data);
    if (!d) {
      broken.count += 1;
      continue;
    }
    const at = Math.max(Number(m.time_created) || 0, Number(m.time_updated) || 0);
    if (at > detail.lastMsgAt) detail.lastMsgAt = at;
    if (m.type === "assistant") {
      lastAssistant = d;
      if (d.tokens) {
        detail.steps += 1;
        if (d.model?.providerID === "openai") {
          const credits = chatgptStepCredits(d.model, d.tokens);
          if (credits == null) detail.chatgptCreditKnown = false;
          else detail.chatgptCredits += credits;
        }
        detail.lastTokens = d.tokens;
        detail.lastModel = d.model || detail.lastModel;
        runningMsg = null;
      } else {
        runningMsg = { id: m.id, created: Number(m.time_created) || 0, updated: Number(m.time_updated) || 0, data: d };
      }
    } else if (m.type === "idle") {
      lastIdle = d;
    }
  }
  if (lastAssistant) {
    detail.lastError = Boolean(lastAssistant.error) || lastAssistant.finish === "error" || lastAssistant.rawFinish === "error";
    if (lastAssistant.error) detail.errorText = errorWords(lastAssistant.error);
  }
  if (!detail.errorText && lastIdle && lastIdle.error) detail.errorText = errorWords(lastIdle.error);
  detail.idleOutcome = s.idle_outcome || (lastIdle ? lastIdle.outcome || null : null);
  try {
    const row = db
      .prepare(
        "select time_created, time_updated, data from session_part where session_id = ? and type = 'tool' order by time_created desc, ordinal desc limit 1",
      )
      .get(s.id);
    if (row) {
      detail.lastPartAt = Math.max(Number(row.time_created) || 0, Number(row.time_updated) || 0);
      const d = parseJson(row.data);
      if (d) {
        const status = d.state?.status;
        if (status === "running" || status === "streaming") detail.toolSince = Number(row.time_created) || 0;
        detail.lastStep = toolWords(d);
      } else broken.count += 1;
    }
  } catch {
    /* no tool part readable */
  }
  try {
    const row = db
      .prepare(
        "select time_created, time_updated, data from session_part where session_id = ? and type = 'text' order by time_created desc, ordinal desc limit 1",
      )
      .get(s.id);
    if (row) {
      const at = Math.max(Number(row.time_created) || 0, Number(row.time_updated) || 0);
      if (at > detail.lastPartAt) detail.lastPartAt = at;
      const d = parseJson(row.data);
      if (d) detail.said = clampText(d.text, 280);
      else broken.count += 1;
    }
  } catch {
    /* no text part readable */
  }
  detail.lastActivityAt = Math.max(
    Number(s.time_updated) || 0,
    detail.lastMsgAt || 0,
    detail.lastPartAt || 0,
  );
  // A step that is running now: input from the last completed step, output from what has streamed so far.
  if (busy && runningMsg && runningMsg.data && detail.lastTokens) {
    try {
      const parts = db
        .prepare("select type, data from session_part where message_id = ? order by ordinal")
        .all(runningMsg.id);
      let chars = 0;
      for (const p of parts) {
        const d = parseJson(p.data);
        if (!d) {
          broken.count += 1;
          continue;
        }
        if (p.type === "text" || p.type === "reasoning") chars += String(d.text ?? "").length;
        else if (p.type === "tool") {
          const inp = d.state?.input;
          chars += typeof inp === "string" ? inp.length : inp ? JSON.stringify(inp).length : 0;
        }
      }
      if (chars > 0) {
        const modelRef = runningMsg.data.model || parseJson(s.model) || null;
        const key = modelKey({ model: modelRef });
        const family = familyOf(key, { model: modelRef });
        const outTok = chars / charsPerToken(family);
        const est = stepCost(
          {
            model: modelRef,
            tokens: {
              input: detail.lastTokens.input || 0,
              output: outTok,
              reasoning: 0,
              cache: detail.lastTokens.cache || {},
            },
          },
          prices,
          now,
        );
        if (est != null) {
          detail.runningEstimate = { family, model: key, cost: est, t: now, chars, outTok, sessionId: s.id };
        }
      }
    } catch {
      /* no running estimate readable */
    }
  }
  try {
    const rows = db
      .prepare(
        "select message_id, ordinal, time_created, data from session_part where session_id = ? and type = 'tool' order by time_created",
      )
      .all(s.id);
    detail.toolResults = toolResultsOf(rows, s.id, broken, detail);
  } catch {
    detail.toolResults = [];
  }
  return detail;
}

function sessionSignature(s, msgMax, partMax) {
  return [
    s.time_updated,
    s.time_busy,
    s.time_idle,
    s.idle_outcome,
    s.cost,
    s.title,
    s.agent,
    s.model,
    msgMax || 0,
    partMax || 0,
  ].join("\u0001");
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
  // bucketed to the minute so the per-session cache survives rebuilds inside the same minute
  const cutoff24 = Math.floor((now - DAY) / MINUTE) * MINUTE;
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
                time_created, time_updated, time_busy, time_idle, idle_outcome,
                summary_additions, summary_deletions, summary_files, summary_diffs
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

  // per-session newest write, so a session whose messages or parts changed is read again even if session_v2 is behind
  const msgMax = new Map();
  const partMax = new Map();
  try {
    for (const r of db.prepare("select session_id, max(time_updated) m from session_message group by session_id").all())
      msgMax.set(r.session_id, Number(r.m) || 0);
  } catch {
    /* keep empty */
  }
  try {
    for (const r of db.prepare("select session_id, max(time_updated) m from session_part group by session_id").all())
      partMax.set(r.session_id, Number(r.m) || 0);
  } catch {
    /* keep empty */
  }

  const cache = engine.cache;
  const minds = [];
  const mindIndex = new Map();
  const mindDetails = new Map();
  const allToolResults = [];
  const runningEstimates = [];
  const folders = new Set();
  const foldersMeta = new Map();

  for (const s of sessions) {
    const sig = sessionSignature(s, msgMax.get(s.id), partMax.get(s.id));
    const busy = s.time_busy != null && Number(s.time_busy) > Number(s.time_idle ?? 0);
    let cached = cache.get(s.id);
    if (!cached || cached.sig !== sig) {
      let detail;
      try {
        detail = detailSession(db, s, cutoff24, broken, busy, prices, now);
      } catch {
        detail = {
          steps: 0,
          lastTokens: null,
          lastModel: null,
          lastError: false,
          idleOutcome: null,
          lastMsgAt: 0,
          lastPartAt: 0,
          lastActivityAt: 0,
          lastStep: "",
          toolSince: null,
          said: "",
          errorText: "",
          writes: [],
          tests: { passed: 0, failed: 0 },
          toolResults: [],
          runningEstimate: null,
        };
      }
      cached = { sig, cutoff: cutoff24, detail };
      cache.set(s.id, cached);
    }
    const detail = cached.detail;
    allToolResults.push(...detail.toolResults);
    if (detail.runningEstimate) runningEstimates.push(detail.runningEstimate);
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

    const lastAt = Math.max(
      Number(s.time_updated) || 0,
      detail.lastActivityAt || 0,
      detail.lastMsgAt || 0,
      detail.lastPartAt || 0,
    );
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

    const tr = tierRole(s, leads);
    const tier = tr.tier;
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
      role: tr.role,
      agent: s.agent ?? null,
      parent: s.parent_id ?? null,
      lead,
      project: meta.name,
      model: modelName,
      modelName: spokenModel(modelName),
      effort,
      provider: familyOf(modelName, { model: model || {} }),
      state,
      waitingFor,
      startedAt: iso(s.time_created),
      lastAt: iso(lastAt),
      lastStep: detail.lastStep || "",
      toolSince: detail.toolSince != null ? iso(detail.toolSince) : null,
      steps: detail.steps,
      cost: r6((Number(s.cost) || 0) + (detail.runningEstimate ? detail.runningEstimate.cost : 0)),
      spent5: 0,
      output: null,
      plan: familyOf(modelName, { model: model || {} }) === "chatgpt" ? {
        fiveHourPercent: null,
        weekPercent: null,
        credits: detail.chatgptCreditKnown ? r6(detail.chatgptCredits) : null,
      } : null,
      perDollar: null,
      rollup: null,
      error: state === "failed" ? detail.errorText || null : null,
      context: { used, window: contextWindow(modelName, prices) },
      said: detail.said || "",
    };
    minds.push(mind);
    mindIndex.set(s.id, mind);
    mindDetails.set(s.id, { detail, session: s });
  }

  // --- results: tool-derived, then commits ---
  const results = [];
  const seenKeys = new Set();
  const seenFiles = new Set();
  const recentResults = allToolResults.filter((r) => !r.at || Date.parse(r.at) >= cutoff24);
  // a picture or report written (or edited) more than once is one result: the newest write wins
  const fileResults = recentResults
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
  for (const r of recentResults) {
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
      title: `Committed: ${clampText(c.subject, 160)}`,
      by: c.author,
      project: foldersMeta.get(c.folder)?.name || baseName(c.folder),
      ok: true,
      proof: String(c.sha).slice(0, 7),
      path: c.folder,
    });
  }
  results.sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  if (results.length > 300) results.length = 300;

  // --- output per mind: lines and files really changed, from the app's count, edit/write calls, or git ---
  const normPath = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+/g, "/").toLowerCase();
  const absIn = (folder, rel) => normPath(path.join(folder || "", rel));
  const summaryPathsOf = (s) => {
    const paths = [];
    if (!s.summary_diffs) return paths;
    try {
      const v = typeof s.summary_diffs === "string" ? JSON.parse(s.summary_diffs) : s.summary_diffs;
      const add = (x) => {
        if (typeof x === "string" && x) paths.push(absIn(s.directory, x));
        else if (x && typeof x === "object") {
          const p = x.path || x.file || x.name || x.filePath;
          if (typeof p === "string" && p) paths.push(absIn(s.directory, p));
        }
      };
      if (Array.isArray(v)) v.forEach(add);
      else if (v && typeof v === "object") {
        if (typeof v.path === "string" || typeof v.file === "string") add(v);
        else for (const [k, val] of Object.entries(v)) {
          if (typeof val === "object" && val) add({ path: k, ...val });
          else if (typeof val === "number" || typeof val === "string") add(k);
        }
      }
    } catch {
      /* summary_diffs not readable as JSON: paths stay unknown */
    }
    return paths;
  };
  const hasSummary = (s) =>
    s.summary_additions != null || s.summary_deletions != null || s.summary_files != null || s.summary_diffs != null;
  const emptyOut = () => ({
    added: 0,
    removed: 0,
    files: 0,
    commits: 0,
    tests: { passed: 0, failed: 0 },
    handedIn: 0,
    code: { added: 0, removed: 0, files: 0 },
    text: { added: 0, removed: 0, files: 0 },
    source: null,
    unknown: null,
  });
  const commitsByFolder = new Map();
  for (const c of gitList || []) {
    if (!folders.has(c.folder)) continue;
    if (!commitsByFolder.has(c.folder)) commitsByFolder.set(c.folder, []);
    commitsByFolder.get(c.folder).push(c);
  }
  const owners = new Map();
  const noteOwner = (p, id) => {
    const n = normPath(p);
    if (!n) return;
    if (!owners.has(n)) owners.set(n, new Set());
    owners.get(n).add(id);
  };
  for (const m of minds) {
    const md = mindDetails.get(m.id);
    const s = md.session;
    for (const w of md.detail.writes || []) noteOwner(w.path, m.id);
    if (hasSummary(s)) for (const p of summaryPathsOf(s)) noteOwner(p, m.id);
  }
  const fallbackClaimed = new Set();
  const outputOf = (m) => {
    const md = mindDetails.get(m.id);
    const detail = md.detail;
    const s = md.session;
    const out = emptyOut();
    out.tests = { passed: detail.tests?.passed || 0, failed: detail.tests?.failed || 0 };
    const window = [Date.parse(m.startedAt || 0) || 0, Date.parse(m.lastAt || 0) || 0];
    const inWindow = (c) => {
      const t = Date.parse(c.at);
      return t >= window[0] && t <= window[1] + 1000;
    };
    const folderCommits = (commitsByFolder.get(s.directory) || []).filter(inWindow);
    const writes = (detail.writes || []).filter((w) => fileClass(w.path) !== "other");
    const sumWrites = (list) => {
      for (const w of list) {
        const cls = fileClass(w.path);
        if (cls !== "code" && cls !== "text") continue;
        out.added += w.added;
        out.removed += w.removed;
        out[cls].added += w.added;
        out[cls].removed += w.removed;
      }
      const files = new Set(list.filter((w) => fileClass(w.path) !== "other").map((w) => normPath(w.path)));
      out.files = files.size;
      out.code.files = new Set(list.filter((w) => fileClass(w.path) === "code").map((w) => normPath(w.path))).size;
      out.text.files = new Set(list.filter((w) => fileClass(w.path) === "text").map((w) => normPath(w.path))).size;
    };
    const ownPaths = new Set();
    if (hasSummary(s)) {
      out.source = "app";
      out.added = Number(s.summary_additions) || 0;
      out.removed = Number(s.summary_deletions) || 0;
      out.files = Number(s.summary_files) || 0;
      const paths = summaryPathsOf(s);
      for (const p of paths) {
        ownPaths.add(p);
        const cls = fileClass(p);
        if (cls === "code") out.code.files += 1;
        else if (cls === "text") out.text.files += 1;
      }
      if (out.files > 0 && out.code.files + out.text.files === 0) {
        // no per-file paths recorded: added lines cannot be split into code and text
        out.code.added = 0;
      } else {
        for (const w of writes) if (ownPaths.has(normPath(w.path))) {
          const cls = fileClass(w.path);
          if (cls === "code") out.code.added += w.added;
          else if (cls === "text") out.text.added += w.added;
          if (cls === "code") out.code.removed += w.removed;
          else if (cls === "text") out.text.removed += w.removed;
        }
      }
      out.commits = folderCommits.filter((c) => (c.files || []).some((f) => ownPaths.has(absIn(c.folder, f.path)))).length;
    } else if (writes.length > 0) {
      out.source = "calls";
      sumWrites(writes);
      for (const w of writes) ownPaths.add(normPath(w.path));
      out.commits = folderCommits.filter((c) => (c.files || []).some((f) => ownPaths.has(absIn(c.folder, f.path)))).length;
    } else {
      // files written by programs count through git, only if no other mind changed them
      const workedFolders = new Set();
      for (const w of detail.writes || []) workedFolders.add(normPath(path.dirname(w.path)));
      if (workedFolders.size === 0 && s.directory) workedFolders.add(normPath(s.directory));
      const under = (p) => [...workedFolders].some((d) => p === d || p.startsWith(d + "/"));
      const files = new Map();
      let commits = 0;
      for (const c of folderCommits) {
        let touched = false;
        for (const f of c.files || []) {
          const p = absIn(c.folder, f.path);
          if (!under(p)) continue;
          const own = owners.get(p);
          if (own && [...own].some((id) => id !== m.id)) continue;
          if (fallbackClaimed.has(p)) continue;
          touched = true;
          const prev = files.get(p) || { added: 0, removed: 0, path: p };
          prev.added += f.added;
          prev.removed += f.deleted;
          files.set(p, prev);
        }
        if (touched) commits += 1;
      }
      if (files.size > 0) {
        out.source = "git";
        for (const [p, v] of files) {
          fallbackClaimed.add(p);
          ownPaths.add(p);
          const cls = fileClass(p);
          if (cls !== "code" && cls !== "text") continue;
          out.added += v.added;
          out.removed += v.removed;
          out[cls].added += v.added;
          out[cls].removed += v.removed;
          out[cls].files += 1;
        }
        out.files = [...files.keys()].filter((p) => fileClass(p) !== "other").length;
        out.commits = commits;
      } else {
        out.unknown = "no recorded change count, no edit or write call, and no git change found";
      }
    }
    // handed in: files in a queue folder, or reports named in its last answer
    const saidLower = String(m.said || "").toLowerCase();
    const handed = new Set();
    const paths = new Set();
    for (const w of detail.writes || []) paths.add(normPath(w.path));
    for (const r of detail.toolResults || []) if (r.kind === "report" && r.path) paths.add(normPath(r.path));
    for (const p of paths) {
      const queue = /(?:^|\/)(?:queue|inbox|outbox|hand-?in|handin)(?:\/|$)/i.test(p);
      const base = p.split("/").pop() || "";
      if (queue || (REPORT_EXT.test(p) && base && saidLower.includes(base))) handed.add(p);
    }
    out.handedIn = handed.size;
    return out;
  };
  const addOut = (a, b) => {
    a.added += b.added;
    a.removed += b.removed;
    a.files += b.files;
    a.commits += b.commits;
    a.tests.passed += b.tests.passed;
    a.tests.failed += b.tests.failed;
    a.handedIn += b.handedIn;
    a.code.added += b.code.added;
    a.code.removed += b.code.removed;
    a.code.files += b.code.files;
    a.text.added += b.text.added;
    a.text.removed += b.text.removed;
    a.text.files += b.text.files;
  };
  const perDollarOf = (cost, codeAdded) =>
    cost >= 0.05 && codeAdded > 0 ? Math.round((codeAdded / cost) * 100) / 100 : null;
  for (const m of minds) {
    m.output = outputOf(m);
    m.perDollar = perDollarOf(m.cost, m.output.code.added);
  }
  const chatgptQuota = chatgptPlan(opts, now);
  const shortCreditsPerPercent = Number(chatgptQuota.plan?.limits?.short?.estimate?.creditsPerPercent) || 1.24;
  const weekCreditsPerPercent = Number(chatgptQuota.plan?.limits?.weekly?.estimate?.creditsPerPercent) || 5.59;
  for (const m of minds) {
    if (m.provider !== "chatgpt" || !m.plan) continue;
    const credits = m.plan.credits;
    m.plan.fiveHourPercent = Number.isFinite(credits) ? Math.round((credits / shortCreditsPerPercent) * 100) / 100 : null;
    m.plan.weekPercent = Number.isFinite(credits) ? Math.round((credits / weekCreditsPerPercent) * 100) / 100 : null;
  }
  // leads carry their own and the sum with all helpers
  const childrenOf = new Map();
  for (const m of minds) {
    if (!m.parent) continue;
    if (!childrenOf.has(m.parent)) childrenOf.set(m.parent, []);
    childrenOf.get(m.parent).push(m.id);
  }
  const rolled = new Map();
  const roll = (id) => {
    if (rolled.has(id)) return rolled.get(id);
    const mind = mindIndex.get(id);
    const acc = { cost: mind ? mind.cost : 0, output: emptyOut(), helpers: 0,
      credits: mind?.provider === "chatgpt" ? mind.plan?.credits : 0, hasChatgpt: mind?.provider === "chatgpt" };
    if (mind) addOut(acc.output, mind.output);
    for (const kid of childrenOf.get(id) || []) {
      if (!mindIndex.has(kid)) continue;
      const r = roll(kid);
      acc.cost += r.cost;
      acc.helpers += 1 + r.helpers;
      addOut(acc.output, r.output);
      if (r.hasChatgpt) {
        acc.credits = (acc.credits || 0) + (r.credits || 0);
        acc.hasChatgpt = true;
      }
    }
    rolled.set(id, acc);
    return acc;
  };
  for (const m of minds) {
    const r = roll(m.id);
    if (r.helpers > 0) {
      m.rollup = {
        cost: r6(r.cost),
        output: r.output,
        perDollar: perDollarOf(r6(r.cost), r.output.code.added),
        plan: r.hasChatgpt ? {
          credits: r6(r.credits || 0),
          fiveHourPercent: Math.round(((r.credits || 0) / shortCreditsPerPercent) * 100) / 100,
          weekPercent: Math.round(((r.credits || 0) / weekCreditsPerPercent) * 100) / 100,
        } : null,
      };
    }
  }

  // --- money: recorded steps plus an estimate for steps running now; hourly rate from the last 5 minutes ---
  const localMidnight = new Date(now);
  localMidnight.setHours(0, 0, 0, 0);
  const todayStart = localMidnight.getTime();
  const rateStart = now - RATE_WINDOW;
  const moneyCutoff = moneyEntryTime != null ? Math.min(cutoff24, moneyEntryTime - CLAUDE_LAG - HOUR) : cutoff24;
  const courseStart = Math.floor((now - DAY) / COURSE_BUCKET) * COURSE_BUCKET;
  const courseEnd = Math.floor(now / COURSE_BUCKET) * COURSE_BUCKET;
  const balance = engine.balance || { left: null, at: 0, reason: null };
  const balanceRawLeft =
    typeof balance.left === "number" && Number.isFinite(balance.left) ? balance.left : null;
  // DeepSeek's balance answer is about 3 minutes late: spending since (read time - 3 minutes) is not in it.
  const balanceCutoff = Number(balance.at) > 0 ? Number(balance.at) - BALANCE_LAG : null;

  const agg = {
    claude: { today: 0, rate5: 0 },
    deepseek: { today: 0, rate5: 0 },
    chatgpt: { today: 0, rate5: 0 },
    claudeSinceEntry: 0,
    deepseekSinceBalance: 0,
    course: new Map(),
    byModel: new Map(),
    byTier: new Map([0.5, 1, 1.5, 2, 3].map((t) => [t, { today: 0, hour: 0 }])),
    byProvider: new Map([
      ["claude", { today: 0, hour: 0 }],
      ["deepseek", { today: 0, hour: 0 }],
      ["chatgpt", { today: 0, hour: 0 }],
    ]),
  };
  const spent5BySession = new Map();
  const hourAgo = now - HOUR;
  const addByGroup = (fam, tier, cost, t) => {
    if (!fam) return;
    const g = agg.byTier.get(tier);
    if (g) {
      if (t >= todayStart) g.today += cost;
      if (t >= hourAgo) g.hour += cost;
    }
    const p = agg.byProvider.get(fam);
    if (p) {
      if (t >= todayStart) p.today += cost;
      if (t >= hourAgo) p.hour += cost;
    }
  };
  for (let t = courseStart; t <= courseEnd; t += COURSE_BUCKET) agg.course.set(t, { claude: 0, deepseek: 0, chatgpt: 0 });

  let assistantRows = [];
  try {
    assistantRows = db
      .prepare(
        "select type, session_id, time_created, time_updated, data from session_message where type in ('assistant','compaction') and time_created >= ?",
      )
      .all(moneyCutoff);
  } catch {
    assistantRows = [];
  }
  const costBySession = new Map();
  for (const row of assistantRows) {
    const d = parseJson(row.data);
    if (!d) {
      broken.count += 1;
      continue;
    }
    const compaction = row.type === "compaction";
    if (!compaction && !d.tokens) continue;
    if (compaction && d.status && d.status !== "completed") continue;
    const startedT = Number(row.time_created) || 0;
    const t = Number.isFinite(Number(d.time?.completed))
      ? Number(d.time.completed)
      : compaction
        ? Number(row.time_updated) || startedT
        : Number(row.time_created) || 0;
    const key = modelKey(d) || "unknown/unknown";
    const computed = d.tokens ? stepCost(d, prices, t) : null;
    const cost = computed == null ? Number(d.cost) || 0 : computed;
    if (d.tokens || Number.isFinite(Number(d.cost))) {
      if (row.session_id) costBySession.set(row.session_id, (costBySession.get(row.session_id) || 0) + cost);
    }
    const fam = familyOf(key, d);
    addByGroup(fam, mindIndex.get(row.session_id)?.tier ?? 3, cost, t);
    if (fam && agg[fam] && t >= todayStart) agg[fam].today += cost;
    if (fam && agg[fam] && t >= rateStart) {
      agg[fam].rate5 += cost;
      spent5BySession.set(row.session_id, (spent5BySession.get(row.session_id) || 0) + cost);
    }
    if (fam === "claude" && moneyEntryTime != null && t > moneyEntryTime - CLAUDE_LAG) agg.claudeSinceEntry += cost;
    if (fam === "deepseek" && balanceCutoff != null && t >= balanceCutoff) agg.deepseekSinceBalance += cost;
    const bucket = Math.floor(t / COURSE_BUCKET) * COURSE_BUCKET;
    const b = agg.course.get(bucket);
    if (b && fam) b[fam] += cost;
    if (t >= todayStart && !compaction) {
      const bm = agg.byModel.get(key) || { model: key, today: 0, steps: 0 };
      bm.today += cost;
      bm.steps += 1;
      agg.byModel.set(key, bm);
    } else if (t >= todayStart && compaction) {
      const bm = agg.byModel.get(key) || { model: key, today: 0, steps: 0 };
      bm.today += cost;
      agg.byModel.set(key, bm);
    }
  }
  // estimates for steps that are running now (never counted with their recorded step: a step without tokens is not recorded)
  for (const est of runningEstimates) {
    const fam = est.family;
    if (!fam) continue;
    const cost = est.cost;
    const t = est.t;
    if (est.sessionId) costBySession.set(est.sessionId, (costBySession.get(est.sessionId) || 0) + cost);
    addByGroup(fam, mindIndex.get(est.sessionId)?.tier ?? 3, cost, t);
    if (agg[fam] && t >= todayStart) agg[fam].today += cost;
    if (t >= rateStart) {
      if (agg[fam]) agg[fam].rate5 += cost;
      if (est.sessionId)
        spent5BySession.set(est.sessionId, (spent5BySession.get(est.sessionId) || 0) + cost);
    }
    if (fam === "claude" && moneyEntryTime != null && t > moneyEntryTime - CLAUDE_LAG) agg.claudeSinceEntry += cost;
    if (fam === "deepseek" && balanceCutoff != null && t >= balanceCutoff) agg.deepseekSinceBalance += cost;
    const bucket = Math.floor(t / COURSE_BUCKET) * COURSE_BUCKET;
    const b = agg.course.get(bucket);
    if (b) b[fam] += cost;
    if (t >= todayStart) {
      const key = est.model || "unknown/unknown";
      const bm = agg.byModel.get(key) || { model: key, today: 0, steps: 0 };
      bm.today += cost;
      agg.byModel.set(key, bm);
    }
  }

  for (const [id, m] of mindIndex) {
    m.spent5 = r6(spent5BySession.get(id) || 0);
    m.cost = r6(costBySession.get(id) || 0);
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

  const claudeHour = r6(agg.claude.rate5 * (HOUR / RATE_WINDOW));
  const deepseekHour = r6(agg.deepseek.rate5 * (HOUR / RATE_WINDOW));
  const chatgptHour = r6(agg.chatgpt.rate5 * (HOUR / RATE_WINDOW));
  const deepseekLeft = balanceRawLeft != null ? r6(balanceRawLeft - agg.deepseekSinceBalance) : null;
  const hoursLeft = deepseekLeft != null && deepseekHour > 0 ? Math.round((deepseekLeft / deepseekHour) * 100) / 100 : null;

  const course = [...agg.course.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, v]) => ({ t: iso(t), claude: r6(v.claude), deepseek: r6(v.deepseek) }));
  const byModel = [...agg.byModel.values()]
    .map((m) => ({ model: m.model, today: r6(m.today), steps: m.steps }))
    .sort((a, b) => b.today - a.today);

  const money = {
    claude: {
      today: r6(agg.claude.today),
      hour: claudeHour,
      left: claudeLeft,
      note: claudeNote,
      readAt: moneyEntryTime != null ? iso(moneyEntryTime) : null,
    },
    deepseek: { today: r6(agg.deepseek.today), hour: deepseekHour, left: deepseekLeft, hoursLeft },
    chatgpt: {
      ...chatgptQuota,
      fiveHour: chatgptQuota.fiveHour && { ...chatgptQuota.fiveHour, perHour: chatgptQuota.fiveHour.perHour ?? r6(chatgptHour / shortCreditsPerPercent) },
      week: chatgptQuota.week && { ...chatgptQuota.week, perHour: chatgptQuota.week.perHour ?? r6(chatgptHour / weekCreditsPerPercent) },
    },
    grok: {
      ...grokPlan(opts, now),
      atWork: minds.filter((m) => m.provider === "grok" && m.state === "working").length,
      modelNote: "Grok CLI subscription plan; separate from OpenCode xai/grok-4.7",
    },
    course,
    byModel,
    byTier: [0.5, 1, 1.5, 2, 3].map((tier) => {
      const v = agg.byTier.get(tier);
      return { tier, today: r6(v.today), hour: r6(v.hour) };
    }),
    byProvider: ["claude", "deepseek", "chatgpt"].map((provider) => {
      const v = agg.byProvider.get(provider);
      return { provider, today: r6(v.today), hour: r6(v.hour) };
    }),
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
        claude: { today: 0, hour: 0, left: null, note: "no database", readAt: null },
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

const BALANCE_EVERY = 60_000;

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
      listenGraceMs: 5000,
      tickMs: 500,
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
    this.pending = false;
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
    this.pending = false;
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
    if (changed) this.pending = true;
    if (this.pending && now - this.lastEmit >= 1000) {
      this.pending = false;
      await this.emit(now);
    }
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

