// Proof in a private OpenCode server with its own config and data folders:
// loads the panel plugin, calls RPC harness-panel.snapshot() on a read-only copy of the real
// database, prints the copy size, the time it took, the number of minds and the money, and
// compares the money with an independent query on the same copy.
// Run: node test/proof-server.mjs [projectDir]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const HERE = import.meta.dirname;
const PANEL = path.resolve(HERE, "..");
const PROJECT = process.argv[2] || process.cwd();
const EXE = `${process.env.APPDATA}/rune-opencode.stable/cli/2.6.7-x64-28499b3e75ea/opencode-cli.exe`;
const HOME = os.homedir();
const REAL_DB = path.join(process.env.XDG_DATA_HOME || path.join(HOME, ".local", "share"), "opencode", "opencode.db");
const REAL_CONFIG_DIR = path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "opencode");
const PASSWORD = "panel-proof-" + Math.random().toString(36).slice(2);
const AUTH = "Basic " + Buffer.from(`opencode:${PASSWORD}`).toString("base64");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = fs.mkdtempSync(path.join(os.tmpdir(), "panel-proof-"));
const configHome = path.join(work, "config");
const dataHome = path.join(work, "data");
const cacheHome = path.join(work, "cache");
const stateHome = path.join(work, "state");
for (const d of [configHome, dataHome, cacheHome, stateHome, path.join(dataHome, "opencode"), path.join(configHome, "opencode")]) {
  fs.mkdirSync(d, { recursive: true });
}

// 1. a read-only copy of the real database (consistent snapshot via VACUUM INTO on a readOnly connection)
const copy = path.join(dataHome, "opencode", "opencode.db");
{
  const db = new DatabaseSync(REAL_DB, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  db.prepare("VACUUM INTO ?").run(copy);
  db.close();
}
const copySize = fs.statSync(copy).size;

// 2. private config: same plugin, same key reference (never printed), leads/money files copied if present
const realConfig = fs.readFileSync(path.join(REAL_CONFIG_DIR, "opencode.jsonc"), "utf8");
const keyRef = /"apiKey"\s*:\s*"(\{file:[^}]+\})"/.exec(realConfig)?.[1];
const privateConfig = {
  $schema: "https://opencode.ai/config.json",
  model: "deepseek/deepseek-flash",
  update: "disable",
  plugins: [PANEL],
  ...(keyRef ? { providers: { deepseek: { settings: { apiKey: keyRef } } } } : {}),
};
fs.writeFileSync(path.join(configHome, "opencode", "opencode.jsonc"), JSON.stringify(privateConfig, null, 2));
for (const name of ["harness-leads.json", "harness-money.json"]) {
  const src = path.join(REAL_CONFIG_DIR, name);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(configHome, "opencode", name));
}

const stderrLog = path.join(work, "server.stderr.log");
const stderrStream = fs.createWriteStream(stderrLog);
const child = spawn(EXE, ["serve", "--stdio", "--port", "0", "--print-logs"], {
  cwd: PROJECT,
  env: {
    ...process.env,
    OPENCODE_PASSWORD: PASSWORD,
    XDG_CONFIG_HOME: configHome,
    XDG_DATA_HOME: dataHome,
    XDG_CACHE_HOME: cacheHome,
    XDG_STATE_HOME: stateHome,
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_CLIENT: "panel-proof",
  },
  stdio: ["pipe", "pipe", "pipe"],
});
try {
  os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
} catch {}
child.stderr.pipe(stderrStream);

let url = "";
try {
  const readyLine = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("server ready timeout")), 45000);
    child.stdout.on("data", (c) => {
      buf += c.toString();
      if (buf.includes("\n")) {
        clearTimeout(timer);
        resolve(buf.split(/\r?\n/)[0]);
      }
    });
    child.on("exit", (code) => reject(new Error(`server exited ${code}`)));
  });
  url = JSON.parse(readyLine).url;

  const api = async (method, p, body) => {
    const res = await fetch(url + p, {
      method,
      headers: { authorization: AUTH, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };

  // wait for the panel plugin to be active
  let plugin = null;
  for (let i = 0; i < 150; i++) {
    const r = await api("GET", "/api/plugin");
    const list = r.json?.data ?? r.json ?? [];
    plugin = Array.isArray(list) ? list.find((p) => p.id === "harness-panel") : null;
    if (plugin) break;
    await sleep(200);
  }
  console.log(
    "PLUGIN",
    plugin
      ? `${plugin.id} status=${plugin.state?.status}${plugin.state?.error ? " error=" + String(plugin.state.error).split("\n")[0] : ""}`
      : "not listed",
  );
  if (!plugin || plugin.state?.status !== "active") {
    const r = await api("GET", "/api/plugin");
    console.log("PLUGINS_SEEN", JSON.stringify(r.json).slice(0, 800));
    throw new Error("harness-panel plugin is not active");
  }

  // listen to the server event stream for the panel's own `changed` event
  const sseAbort = new AbortController();
  let sseEvents = 0;
  let sseMinds = null;
  const sseTask = (async () => {
    try {
      const res = await fetch(url + "/api/event", {
        headers: { authorization: AUTH, accept: "text/event-stream" },
        signal: sseAbort.signal,
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload.includes("rpc.harness-panel.changed")) continue;
          try {
            const ev = JSON.parse(payload);
            sseEvents += 1;
            sseMinds = ev.data?.minds?.length ?? null;
          } catch {}
        }
      }
    } catch {}
  })();

  const callSnapshot = async () => {
    const t0 = performance.now();
    const r = await api("POST", "/api/rpc/harness-panel/snapshot", { input: {} });
    const ms = Math.round(performance.now() - t0);
    return { ...r, ms };
  };
  const first = await callSnapshot();
  if (first.status !== 200) {
    console.log("RPC_FAILED", first.status, JSON.stringify(first.json).slice(0, 800));
    throw new Error("snapshot RPC failed");
  }
  let snap = first.json?.output ?? first.json;
  // the balance arrives asynchronously; poll the method (and let the SSE event arrive) until it is filled
  let waited = 0;
  let second = null;
  while (snap.money.deepseek.left == null && waited < 10000) {
    await sleep(300);
    waited += 300;
    second = await callSnapshot();
    snap = second.json?.output ?? second.json;
  }
  if (!second) second = await callSnapshot();
  await sleep(300);
  sseAbort.abort();
  void sseTask;
  console.log("COPY_BYTES", copySize);
  console.log("ELAPSED_MS", first.ms, "WARM_MS", second.ms, "WAITED_FOR_BALANCE_MS", waited);
  console.log("EVENT_CHANGED_SEEN", sseEvents, "EVENT_MINDS", sseMinds);
  console.log("AT", snap.at, "PROJECT", JSON.stringify(snap.project));
  console.log("MINDS", snap.minds.length, "tiers", JSON.stringify(snap.minds.reduce((a, m) => ((a[m.tier] = (a[m.tier] || 0) + 1), a), {})), "states", JSON.stringify(snap.minds.reduce((a, m) => ((a[m.state] = (a[m.state] || 0) + 1), a), {})));
  console.log("MONEY_CLAUDE", JSON.stringify(snap.money.claude));
  console.log("MONEY_DEEPSEEK", JSON.stringify(snap.money.deepseek));
  console.log("MONEY_BYMODEL", JSON.stringify(snap.money.byModel));
  console.log("MONEY_COURSE_BUCKETS", snap.money.course.length);
  const kinds = {};
  for (const r of snap.results) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  console.log("RESULTS", snap.results.length, JSON.stringify(kinds));
  console.log("ATTENTION", snap.attention.length, "UNKNOWN", snap.unknown.length, JSON.stringify(snap.unknown.map((u) => u.what)));

  // 3. independent own query on the same read-only copy, raw SQL + prices written out here
  const db = new DatabaseSync(copy, { readOnly: true });
  const now = Date.parse(snap.at);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const rows = db
    .prepare(
      `select json_extract(m.data,'$.model.providerID') prov, json_extract(m.data,'$.model.id') mid,
              sum(json_extract(m.data,'$.tokens.input')) inp, sum(json_extract(m.data,'$.tokens.output')) out,
              sum(json_extract(m.data,'$.tokens.reasoning')) rea, sum(json_extract(m.data,'$.tokens.cache.read')) cr,
              sum(json_extract(m.data,'$.tokens.cache.write')) cw, count(*) n
         from session_message m
        where m.type='assistant' and m.time_created >= ? and json_extract(m.data,'$.tokens') is not null
        group by prov, mid`,
    )
    .all(midnight.getTime());
  const priceOf = (prov, mid) => {
    if (prov === "deepseek" && mid === "deepseek-flash") return [0.15, 0.6, 0.003, 0];
    if (prov === "anthropic" && mid === "claude-opus-5-6") return [4, 20, 0.2, 5];
    if (prov === "anthropic" && mid === "claude-sonnet-5-6") return [2, 10, 0.1, 2.5];
    return null;
  };
  const own = { claude: 0, deepseek: 0 };
  const unpriced = [];
  for (const r of rows) {
    const p = priceOf(r.prov, r.mid);
    if (!p) {
      unpriced.push(`${r.prov}/${r.mid}:${r.n}`);
      continue;
    }
    const usd = ((r.inp || 0) * p[0] + ((r.out || 0) + (r.rea || 0)) * p[1] + (r.cr || 0) * p[2] + (r.cw || 0) * p[3]) / 1e6;
    if (r.prov === "anthropic") own.claude += usd;
    else if (r.prov === "deepseek") own.deepseek += usd;
  }
  db.close();
  const round = (n) => Math.round(n * 1e6) / 1e6;
  console.log("OWN_QUERY_TODAY", JSON.stringify({ claude: round(own.claude), deepseek: round(own.deepseek), unpriced }));
  console.log(
    "COMPARE",
    `claude snapshot=${snap.money.claude.today} own=${round(own.claude)} match=${snap.money.claude.today === round(own.claude)}`,
    `deepseek snapshot=${snap.money.deepseek.today} own=${round(own.deepseek)} match=${snap.money.deepseek.today === round(own.deepseek)}`,
  );
  if (unpriced.length) console.log("UNPRICED_MODELS_IN_OWN_QUERY", unpriced.join(", "));
  const ok = snap.money.claude.today === round(own.claude) && snap.money.deepseek.today === round(own.deepseek) && snap.minds.length > 0;
  console.log("PROOF", ok ? "PASS" : "FAIL");
  if (!ok) process.exitCode = 1;
} catch (e) {
  console.log("PROOF_ERROR", String(e?.message || e));
  try {
    console.log("SERVER_STDERR_TAIL", fs.readFileSync(stderrLog, "utf8").split(/\r?\n/).slice(-12).join("\n").slice(0, 1500));
  } catch {}
  process.exitCode = 1;
} finally {
  try {
    child.stdin.end();
  } catch {}
  await sleep(500);
  try {
    child.kill();
  } catch {}
  try {
    stderrStream.end();
  } catch {}
  await sleep(300);
  try {
    fs.rmSync(work, { recursive: true, force: true });
  } catch {}
}

