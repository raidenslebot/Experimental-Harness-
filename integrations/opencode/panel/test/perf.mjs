// Measures the visible feed on the real database: CPU share of one core and the longest snapshot.
// Run: node test/perf.mjs [projectDir]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Feed, defaultDbPath, defaultConfigDir } from "../server/feed.js";

const PROJECT = process.argv[2] || process.cwd();
const REAL = defaultDbPath();
const work = fs.mkdtempSync(path.join(os.tmpdir(), "panel-perf-"));
const copy = path.join(work, "opencode.db");
{
  const db = new DatabaseSync(REAL, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  db.prepare("VACUUM INTO ?").run(copy);
  db.close();
}
const size = fs.statSync(copy).size;
const countRow = (() => {
  const db = new DatabaseSync(copy, { readOnly: true });
  const n = db.prepare("select count(*) n from session_v2").get().n;
  db.close();
  return n;
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cpuMs = (u) => (u.user + u.system) / 1000;

const feed = new Feed({
  dbPath: copy,
  configDir: defaultConfigDir(),
  projectDir: PROJECT,
  fetchBalance: async () => ({ left: null, reason: "perf run" }),
  tickMs: 500,
  listenGraceMs: 5000,
});
const emitted = [];
feed.setEmit(() => emitted.push(1));
await feed.snapshot(); // first look (also opens the db, one git query)
await sleep(200);

// visible, nothing changes: a snapshot ask every second and the 500 ms tick, as the panel does
const wall = 10000;
const c0 = process.cpuUsage();
const t0 = performance.now();
let maxSnap = 0;
let asks = 0;
while (performance.now() - t0 < wall) {
  const s0 = performance.now();
  await feed.snapshot();
  maxSnap = Math.max(maxSnap, performance.now() - s0);
  asks += 1;
  await sleep(500);
  await feed.tick();
  await sleep(500);
}
const c1 = process.cpuUsage(c0);
const wallMs = performance.now() - t0;
const pct = (cpuMs(c1) / wallMs) * 100;
console.log("DB_BYTES", size, "SESSIONS", countRow);
console.log("VISIBLE_IDLE", `wall_ms=${Math.round(wallMs)}`, `cpu_ms=${cpuMs(c1).toFixed(1)}`, `cpu_percent_of_one_core=${pct.toFixed(3)}`, `asks=${asks}`, `max_snapshot_ms=${maxSnap.toFixed(1)}`, pct < 1 && maxSnap < 200 ? "ok" : "OVER");

// visible while the database changes: five title changes one second apart
let maxBuild = 0;
for (let i = 1; i <= 5; i++) {
  const w = new DatabaseSync(copy);
  w.prepare("update session_v2 set title = ? where rowid = (select min(rowid) from session_v2)").run(`Perf: change ${i}`);
  w.close();
  const s0 = performance.now();
  await feed.snapshot();
  maxBuild = Math.max(maxBuild, performance.now() - s0);
  await sleep(1000);
}
console.log("VISIBLE_CHANGING", `max_snapshot_ms=${maxBuild.toFixed(1)}`, `events=${emitted.length}`, maxBuild < 200 ? "ok" : "SLOW");

// hidden / nobody listening: no timer, no asks, no cpu
feed.stop();
const c2 = process.cpuUsage();
await sleep(1500);
const c3 = process.cpuUsage(c2);
const restPct = (cpuMs(c3) / 1500) * 100;
console.log("AT_REST", `cpu_percent_of_one_core=${restPct.toFixed(4)}`, `timer=${feed.timer === null ? "none" : "RUNNING"}`, `db=${feed.db === null ? "closed" : "OPEN"}`, restPct < 0.1 ? "ok" : "BUSY");
fs.rmSync(work, { recursive: true, force: true });
