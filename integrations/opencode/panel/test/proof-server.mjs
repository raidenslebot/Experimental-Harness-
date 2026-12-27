// Proof in a private OpenCode server with its own config and data folders:
// loads the panel plugin, calls RPC harness-panel.snapshot() on a read-only copy of the real
// database, prints the copy size, the time it took, the number of minds and the money, compares
// the money with an independent query, proves a changed record reaches the view's data within
// 1.2 s five times in a row, and proves Stop and Pause on helpers that are really working.
// Run: node test/proof-server.mjs [projectDir]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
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
// The copy is ours: copied busy marks are stale in a private server, so every copied conversation starts idle.
{
  const w = new DatabaseSync(copy);
  w.exec("PRAGMA busy_timeout = 5000");
  w.prepare("update session_v2 set time_idle = coalesce(time_updated, time_idle), time_busy = null where time_busy is not null").run();
  w.close();
}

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

// The gui action code (CommonJS for the app) tested directly against this private server.
const actsDir = path.join(work, "acts");
fs.mkdirSync(path.join(actsDir, "gui", "locales"), { recursive: true });
fs.writeFileSync(path.join(actsDir, "package.json"), '{"type":"commonjs"}');
for (const f of ["acts.js", "words.js", "crew.js"]) fs.copyFileSync(path.join(PANEL, "gui", f), path.join(actsDir, "gui", f));
fs.copyFileSync(path.join(PANEL, "gui", "locales", "en.json"), path.join(actsDir, "gui", "locales", "en.json"));
const actRequire = createRequire(path.join(actsDir, "gui", "x.cjs"));
const catalog = JSON.parse(fs.readFileSync(path.join(actsDir, "gui", "locales", "en.json"), "utf8"));
const T = (key, args = {}) => {
  let s = catalog[key] ?? key;
  for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{{${k}}}`, String(v));
  return s;
};

let url = "";
let pass = true;
const sseEvents = [];
let sseAbort = null;
let pollStop = false;
let lastPoll = null;

function fail(msg) {
  console.log("FAIL", msg);
  pass = false;
}

// Independent money query on the copy: recorded steps + estimates for running steps.
function ownMoney(dbFile, now) {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const todayStart = midnight.getTime();
  const rateStart = now - 5 * 60000;
  const rows = db
    .prepare(
      `select m.type typ, m.session_id sid, m.time_created t, m.time_updated tu, m.data d
         from session_message m where m.type in ('assistant','compaction') and m.time_created >= ?`,
    )
    .all(todayStart - 12 * 3600000);
  const PRICES = {
    "deepseek/deepseek-flash": [0.15, 0.6, 0.003, 0],
    "deepseek/deepseek-v4-pro": [0.66, 1.98, 0.022, 0],
    "anthropic/claude-opus-5-6": [4, 20, 0.2, 8],
    "anthropic/claude-sonnet-5-6": [2, 10, 0.1, 4],
    "anthropic/claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
  };
  const own = { claude: { today: 0, rate5: 0 }, deepseek: { today: 0, rate5: 0 } };
  const priceFor = (m) => {
    if (!m) return null;
    const key = `${m.providerID}/${m.id}`;
    return PRICES[key] || null;
  };
  const lastTokens = new Map();
  for (const r of rows) {
    const d = JSON.parse(r.d);
    const key = d.model ? `${d.model.providerID}/${d.model.id}` : null;
    if (!d.tokens) continue;
    const p = priceFor(d.model);
    if (!p) continue;
    const tk = d.tokens;
    const rowT = Number.isFinite(Number(d.time?.completed)) ? Number(d.time.completed) : r.typ === 'compaction' ? Number(r.tu) || Number(r.t) : Number(r.t);
    const ctxN = (tk.input || 0) + (tk.cache?.read || 0) + (tk.cache?.write || 0); const pr = key === "anthropic/claude-haiku-5-5" && ctxN > 100000 ? [0.5, 2.5, 0.05, 0.625] : p; const ttl1h = rowT >= Date.parse("2026-12-27T01:50:21Z") && (key === "anthropic/claude-opus-5-6" || key === "anthropic/claude-sonnet-5-6"); const wr = ttl1h ? p[3] : key === "anthropic/claude-opus-5-6" ? 5 : key === "anthropic/claude-sonnet-5-6" ? 2.5 : pr[3]; const cost = ((tk.input || 0) * pr[0] + ((tk.output || 0) + (tk.reasoning || 0)) * pr[1] + (tk.cache?.read || 0) * pr[2] + (tk.cache?.write || 0) * wr) / 1e6;
    const fam = /claude/.test(key || "") ? "claude" : /deepseek/.test(key || "") ? "deepseek" : null;
    if (!fam) continue;
    if (rowT >= todayStart) own[fam].today += cost;
    if (rowT >= rateStart) own[fam].rate5 += cost;
    if (r.typ === "assistant") { const prev = lastTokens.get(r.sid); if (!prev || rowT >= prev.t) lastTokens.set(r.sid, { t: rowT, tokens: tk }); }
  }
  // running steps: latest assistant message without tokens in a busy session
  const busy = db.prepare("select id from session_v2 where time_busy is not null and time_busy > coalesce(time_idle,0)").all();
  for (const s of busy) {
    const msgs = db.prepare("select id, time_created, data from session_message where session_id = ? and type = 'assistant' order by seq").all(s.id);
    let running = null;
    for (const m of msgs) {
      const d = JSON.parse(m.data);
      if (d.tokens) running = null;
      else running = { ...m, d };
    }
    if (!running) continue;
    const prev = lastTokens.get(s.id);
    if (!prev) continue;
    const parts = db.prepare("select type, data from session_part where message_id = ?").all(running.id);
    let chars = 0;
    for (const p of parts) {
      const d = JSON.parse(p.data);
      if (p.type === "text" || p.type === "reasoning") chars += String(d.text ?? "").length;
      else if (p.type === "tool") {
        const inp = d.state?.input;
        chars += typeof inp === "string" ? inp.length : inp ? JSON.stringify(inp).length : 0;
      }
    }
    if (chars <= 0) continue;
    const p = priceFor(running.d.model);
    if (!p) continue;
    const key = `${running.d.model.providerID}/${running.d.model.id}`;
    const fam = /claude/.test(key) ? "claude" : /deepseek/.test(key) ? "deepseek" : null;
    if (!fam) continue;
    const cpt = fam === "deepseek" ? 3.27 : 2.42;
    const outTok = chars / cpt;
    const tk = prev.tokens;
    const cost = ((tk.input || 0) * p[0] + outTok * p[1] + (tk.cache?.read || 0) * p[2] + (tk.cache?.write || 0) * p[3]) / 1e6;
    if (now >= todayStart) own[fam].today += cost;
    if (now >= rateStart) own[fam].rate5 += cost;
  }
  db.close();
  const r6 = (n) => Math.round(n * 1e6) / 1e6;
  return {
    claude: { today: r6(own.claude.today), hour: r6(own.claude.rate5 * 12) },
    deepseek: { today: r6(own.deepseek.today), hour: r6(own.deepseek.rate5 * 12) },
  };
}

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

  const api = async (method, p, body, timeout = 60000) => {
    const res = await fetch(url + p, {
      method,
      headers: { authorization: AUTH, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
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
  console.log("PLUGIN", plugin ? `${plugin.id} status=${plugin.state?.status}` : "not listed");
  if (!plugin || plugin.state?.status !== "active") throw new Error("harness-panel plugin is not active");

  // listen to the server event stream for the panel's own `changed` event
  sseAbort = new AbortController();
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
            sseEvents.push({ at: Date.now(), data: ev.data });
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
  if (first.status !== 200) throw new Error("snapshot RPC failed " + JSON.stringify(first.json).slice(0, 300));
  let snap = first.json?.output ?? first.json;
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
  console.log("COPY_BYTES", copySize);
  console.log("ELAPSED_MS", first.ms, "WARM_MS", second.ms, "WAITED_FOR_BALANCE_MS", waited);
  const firstEventCount = sseEvents.length;
  console.log("EVENT_CHANGED_SEEN", firstEventCount, "EVENT_MINDS", sseEvents[0]?.data?.minds?.length ?? null);
  console.log("AT", snap.at, "PROJECT", JSON.stringify(snap.project));
  console.log("MINDS", snap.minds.length, "tiers", JSON.stringify(snap.minds.reduce((a, m) => ((a[m.tier] = (a[m.tier] || 0) + 1), a), {})), "states", JSON.stringify(snap.minds.reduce((a, m) => ((a[m.state] = (a[m.state] || 0) + 1), a), {})));
  console.log("MONEY_CLAUDE", JSON.stringify(snap.money.claude));
  console.log("MONEY_DEEPSEEK", JSON.stringify(snap.money.deepseek));
  const kinds = {};
  for (const r of snap.results) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  console.log("RESULTS", snap.results.length, JSON.stringify(kinds));

  // 3. independent own query on the same copy
  const own = ownMoney(copy, Date.parse(snap.at));
  const near = (a, b) => Math.abs(a - b) <= 2e-6;
  console.log("OWN_QUERY", JSON.stringify(own));
  console.log(
    "COMPARE",
    `claude today snapshot=${snap.money.claude.today} own=${own.claude.today} match=${near(snap.money.claude.today, own.claude.today)} rate=${snap.money.claude.hour}/${own.claude.hour}`,
    `deepseek today snapshot=${snap.money.deepseek.today} own=${own.deepseek.today} match=${near(snap.money.deepseek.today, own.deepseek.today)} rate=${snap.money.deepseek.hour}/${own.deepseek.hour}`,
  );
  if (!near(snap.money.claude.today, own.claude.today) || !near(snap.money.deepseek.today, own.deepseek.today)) fail("money differs from own query");

  // 4. a changed record reaches the view's data within 1.2 s, five times in a row
  const target = snap.minds.find((m) => m.state === "done") || snap.minds[0];
  if (!target) throw new Error("no mind to change");
  // a panel polls the snapshot once a second; the event stream also pushes `changed`
  (async () => {
    while (!pollStop) {
      const r = await callSnapshot();
      if (r.status === 200) lastPoll = { at: Date.now(), snap: r.json?.output ?? r.json };
      await sleep(1000);
    }
  })();
  const latencies = [];
  for (let i = 1; i <= 5; i++) {
    const task = `liveprobe ${i}`;
    const title = `Probe: ${task}`;
    const w = new DatabaseSync(copy);
    w.exec("PRAGMA busy_timeout = 5000");
    const t0 = Date.now();
    w.prepare("update session_v2 set title = ?, time_updated = ? where id = ?").run(title, t0, target.id);
    w.close();
    let latency = null;
    let via = "";
    const until = t0 + 2500;
    while (Date.now() < until) {
      const ev = sseEvents.find((e) => e.at >= t0 && e.data?.minds?.some((m) => m.task === task));
      if (ev && latency === null) {
        latency = ev.at - t0;
        via = "event";
      }
      if (lastPoll && lastPoll.at >= t0 && lastPoll.snap?.minds?.some((m) => m.task === task)) {
        const p = lastPoll.at - t0;
        if (latency === null || p < latency) {
          latency = p;
          via = "poll";
        }
      }
      if (latency !== null) break;
      await sleep(25);
    }
    latencies.push(latency);
    console.log(`LATENCY_${i}_MS`, latency, `via=${via}`, latency !== null && latency <= 1200 ? "ok" : "LATE");
    if (latency === null || latency > 1200) fail(`change ${i} took ${latency} ms`);
    await sleep(1200);
  }
  console.log("LIVE_LATENCIES_MS", JSON.stringify(latencies));
  pollStop = true;

  // 5. Stop and Pause on helpers that are really working (the panel's own action code)
  const lead = await api("POST", "/api/session", { title: "Probe lead: watches helpers" });
  const leadId = lead.json?.data?.id ?? lead.json?.id;
  if (!leadId) throw new Error("could not create the lead session: " + JSON.stringify(lead.json).slice(0, 200));
  const makeHelper = async (name) => {
    const h = await api("POST", "/api/session", {
      parentID: leadId,
      title: `${name}: waits in a long command`,
      agent: "build",
      model: { providerID: "deepseek", id: "deepseek-flash" },
    });
    const id = h.json?.data?.id ?? h.json?.id;
    if (!id) throw new Error("could not create helper: " + JSON.stringify(h.json).slice(0, 200));
    return id;
  };
  const activeIds = async () => {
    const r = await api("GET", "/api/session/active");
    const data = r.json?.data ?? r.json ?? {};
    return Object.keys(data && typeof data === "object" ? data : {});
  };
  const waitWorking = async (id, label) => {
    const until = Date.now() + 60000;
    while (Date.now() < until) {
      const r = await callSnapshot();
      const s = r.json?.output ?? r.json;
      const m = s.minds.find((x) => x.id === id);
      if (m && m.state === "working" && m.toolSince) return m;
      await sleep(400);
    }
    throw new Error(`${label} did not start a running tool in time`);
  };
  const promptHelper = async (id) => {
    const r = await api("POST", `/api/session/${id}/prompt`, {
      text: 'Run this shell command with the shell tool and wait for it to finish: node -e "setTimeout(()=>{},60000)" . Do not answer until the command has finished.',
    });
    if (r.status >= 300) throw new Error("prompt failed " + r.status + " " + JSON.stringify(r.json).slice(0, 200));
  };
  const dbHas = (sql, args) => {
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      const row = db.prepare(sql).get(...args);
      return !!row;
    } finally {
      db.close();
    }
  };
  const waitIdle = async (ids, t0) => {
    while (Date.now() - t0 <= 2500) {
      const active = await activeIds();
      if (ids.every((id) => !active.includes(id))) return Date.now() - t0;
      await sleep(50);
    }
    return null;
  };
  const waitTold = async (leadId, needle, t0) => {
    while (Date.now() - t0 <= 2500) {
      if (dbHas("select 1 from session_message where session_id = ? and data like ? limit 1", [leadId, `%${needle}%`])) return Date.now() - t0;
      await sleep(50);
    }
    return null;
  };

  const helper1 = await makeHelper("Probe helper one");
  await promptHelper(helper1);
  const working1 = await waitWorking(helper1, "helper one");
  console.log("HELPER1_WORKING", JSON.stringify({ state: working1.state, lastStep: working1.lastStep, toolSince: working1.toolSince }));
  const acts = actRequire("./acts.js");
  const ctx = {
    GetService(name) {
      if (name === "Server")
        return {
          RequestAsync: async (method, p, payload) => {
            const r = await api(method, p, payload, 10000);
            return { ok: r.status < 300, status: r.status, json: r.json };
          },
        };
      if (name === "Sessions") return { Routed: () => null };
      if (name === "Tabs") return { Open() {} };
      if (name === "Toast") return { Info() {}, Error() {} };
      if (name === "Composer") return { AttachNote() {}, Focus() {} };
      if (name === "Popover") return { Close() {} };
      if (name === "I18n") return { T };
      throw new Error(`unexpected service ${name}`);
    },
  };
  const feedStub = { snap: () => snap, built: () => ({ nodes: {}, roots: [] }), mind: () => null };
  const actions = acts.create(ctx, feedStub);
  const mind1 = { id: helper1, parent: leadId, lead: leadId, name: "Probe helper one", task: "waits in a long command", tier: 3, agent: "build", model: "deepseek/deepseek-flash" };
  const tStop = Date.now();
  await actions.stop(mind1);
  const idleStop = await waitIdle([helper1], tStop);
  const toldStop = await waitTold(leadId, "was stopped from the harness panel", tStop);
  console.log("STOP", `idle_ms=${idleStop}`, `lead_told_ms=${toldStop}`, idleStop !== null && idleStop <= 2000 && toldStop !== null && toldStop <= 2000 ? "ok" : "FAIL");
  if (idleStop === null || idleStop > 2000) fail(`helper not idle within 2 s after Stop (${idleStop})`);
  if (toldStop === null) fail("lead was not told after Stop");

  const helper2 = await makeHelper("Probe helper two");
  await promptHelper(helper2);
  const working2 = await waitWorking(helper2, "helper two");
  console.log("HELPER2_WORKING", JSON.stringify({ state: working2.state, lastStep: working2.lastStep, toolSince: working2.toolSince }));
  const snap2 = (await callSnapshot()).json?.output;
  const helpers = snap2.minds.filter((m) => (m.provider || "") === "deepseek" && m.state === "working" && String(m.tier) !== "1" && String(m.tier) !== "1.5").map((m) => ({ ...m, parent: m.parent || leadId, lead: m.lead || leadId }));
  const helperIds = helpers.map((m) => m.id);
  const tPause = Date.now();
  await actions.pause("deepseek", helpers);
  const idlePause = await waitIdle(helperIds, tPause);
  const toldPause = await waitTold(leadId, "from the harness panel", tPause);
  console.log("PAUSE", `helpers=${helpers.length}`, `idle_ms=${idlePause}`, `lead_told_ms=${toldPause}`, helpers.length >= 1 && idlePause !== null && idlePause <= 2000 && toldPause !== null && toldPause <= 2000 ? "ok" : "FAIL");
  if (helpers.length < 1 || idlePause === null || idlePause > 2000) fail(`helpers not idle within 2 s after Pause (${idlePause})`);
  if (toldPause === null) fail("lead was not told after Pause");

  console.log("PROOF", pass ? "PASS" : "FAIL");
  if (!pass) process.exitCode = 1;
  sseAbort.abort();
  void sseTask;
} catch (e) {
  console.log("PROOF_ERROR", String(e?.message || e));
  try {
    console.log("SERVER_STDERR_TAIL", fs.readFileSync(stderrLog, "utf8").split(/\r?\n/).slice(-12).join("\n").slice(0, 1500));
  } catch {}
  process.exitCode = 1;
} finally {
  pollStop = true;
  try {
    if (sseAbort) sseAbort.abort();
  } catch {}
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
