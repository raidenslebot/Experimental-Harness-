import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { snapshotOnce, stepCost, Feed } from "../server/feed.js";
import { tempDir, createDb, step } from "./helper.mjs";

const NOW = new Date(2026, 11, 27, 12, 0, 0).getTime();
const MIN = 60000;

function baseFixture(now = NOW) {
  const root = tempDir();
  const configDir = path.join(root, "config");
  fs.mkdirSync(configDir, { recursive: true });
  const f = createDb(root);
  return { root, configDir, f };
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;

test("running step: spent = recorded + estimate, corrected when the step ends, never twice", async () => {
  const { root, configDir, f } = baseFixture();
  const recorded = (1000 * 0.15 + 100 * 0.6) / 1e6; // 0.00021
  f.session({
    id: "ses_run",
    directory: root,
    title: "Runner: works",
    agent: "deepseek",
    model: JSON.stringify({ id: "deepseek-flash", providerID: "deepseek", variant: "high" }),
    cost: recorded,
    time_created: NOW - 60000,
    time_updated: NOW - 1000,
    time_busy: NOW - 1000,
    time_idle: null,
  });
  const doneMsg = f.message({
    session_id: "ses_run",
    type: "assistant",
    time: NOW - 20000,
    data: step("deepseek", "deepseek-flash", { input: 1000, output: 100 }),
  });
  const runMsg = f.message({
    session_id: "ses_run",
    type: "assistant",
    time: NOW - 15000,
    data: { agent: "deepseek", model: { id: "deepseek-flash", providerID: "deepseek", variant: "high" }, content: [], time: { created: NOW - 15000, firstToken: NOW - 14000 } },
  });
  const reasoning = f.part({
    message_id: runMsg.id,
    session_id: "ses_run",
    type: "reasoning",
    time: NOW - 13000,
    data: { type: "reasoning", text: "x".repeat(327) },
  });
  f.part({
    message_id: runMsg.id,
    session_id: "ses_run",
    type: "tool",
    time: NOW - 12000,
    data: { type: "tool", name: "shell", state: { status: "running", input: { command: "echo hi" } } },
  });
  f.close();

  const chars = 327 + JSON.stringify({ command: "echo hi" }).length;
  const est = (1000 * 0.15 + (chars / 3.27) * 0.6) / 1e6;
  const snap1 = snapshotOnce({ dbPath: f.dbPath, configDir, projectDir: root, now: NOW, balance: { left: 5, reason: null } });
  const m1 = snap1.minds.find((m) => m.id === "ses_run");
  assert.equal(m1.steps, 1, "only the recorded step counts as a step");
  assert.equal(m1.cost, round6(recorded + est), "the mind's cost includes the running estimate");
  assert.equal(snap1.money.deepseek.today, round6(recorded + est));
  assert.equal(snap1.money.deepseek.hour, round6((recorded + est) * 12), "the hourly rate carries the running estimate");
  assert.equal(m1.spent5, round6(recorded + est));
  assert.equal(m1.toolSince, new Date(NOW - 12000).toISOString(), "a running tool is timed from its start");
  assert.equal(m1.lastStep, "runs a command: echo hi");

  // stream more text into the running step through Feed: the estimate moves without session_v2 changing
  let clock = NOW;
  const feed = new Feed({
    dbPath: f.dbPath,
    configDir,
    projectDir: root,
    now: () => clock,
    fetchBalance: async () => ({ left: 5, reason: null }),
    listenGraceMs: 60000,
    tickMs: 60000,
  });
  const emitted = [];
  feed.setEmit((s) => emitted.push(s));
  const a = await feed.snapshot();
  assert.equal(a.money.deepseek.today, round6(recorded + est));
  const w = new DatabaseSync(f.dbPath);
  const longer = "y".repeat(654);
  w.prepare("update session_part set data = ?, time_updated = ? where message_id = ? and type = 'reasoning'").run(
    JSON.stringify({ type: "reasoning", text: longer }),
    clock,
    runMsg.id,
  );
  w.close();
  clock += 1100;
  await feed.tick();
  assert.equal(emitted.length, 1, "a changed streamed part is noticed even when session_v2 stands still");
  const chars2 = 654 + JSON.stringify({ command: "echo hi" }).length;
  const est2 = (1000 * 0.15 + (chars2 / 3.27) * 0.6) / 1e6;
  assert.equal(emitted[0].money.deepseek.today, round6(recorded + est2));

  // the step ends: recorded tokens replace the estimate, never both
  const second = (2000 * 0.15 + 300 * 0.6) / 1e6; // 0.00048
  const w2 = new DatabaseSync(f.dbPath);
  w2.prepare("update session_message set data = ? where id = ?").run(
    JSON.stringify({
      ...step("deepseek", "deepseek-flash", { input: 2000, output: 300 }),
      model: { id: "deepseek-flash", providerID: "deepseek", variant: "high" },
      time: { created: NOW - 15000, completed: NOW },
    }),
    runMsg.id,
  );
  w2.prepare("update session_v2 set cost = ?, time_idle = ?, idle_outcome = 'succeeded' where id = ?").run(
    recorded + second,
    NOW + 2000,
    "ses_run",
  );
  w2.prepare("update session_part set data = ?, time_updated = ? where message_id = ? and type = 'tool'").run(
    JSON.stringify({ type: "tool", name: "shell", state: { status: "completed", input: { command: "echo hi" }, content: [{ type: "text", text: "hi" }] } }),
    NOW + 2000,
    runMsg.id,
  );
  w2.close();
  const snap2 = snapshotOnce({ dbPath: f.dbPath, configDir, projectDir: root, now: NOW + 2000, balance: { left: 5, reason: null } });
  const m2 = snap2.minds.find((m) => m.id === "ses_run");
  assert.equal(m2.steps, 2);
  assert.equal(m2.cost, round6(recorded + second), "estimate gone, recorded step counted once");
  assert.equal(snap2.money.deepseek.today, round6(recorded + second));
  assert.equal(m2.toolSince, null, "no running tool once the last tool part is done");
  assert.ok(m1 && doneMsg);
  feed.stop();
});

test("hourly rate from the last 5 minutes; DeepSeek balance lag; nothing to empty when nobody spends", () => {
  const { root, configDir, f } = baseFixture();
  f.session({
    id: "ses_money",
    directory: root,
    title: "Money: moves",
    time_created: NOW - 30 * MIN,
    time_updated: NOW - 1000,
    time_idle: NOW - 1000,
    idle_outcome: "succeeded",
  });
  // 10 minutes ago (outside the 5-minute rate), 2 minutes ago, 30 seconds ago
  f.message({ session_id: "ses_money", type: "assistant", time: NOW - 10 * MIN, data: step("deepseek", "deepseek-flash", { input: 1000 }) });
  f.message({ session_id: "ses_money", type: "assistant", time: NOW - 2 * MIN, data: step("deepseek", "deepseek-flash", { input: 2000 }) });
  f.message({ session_id: "ses_money", type: "assistant", time: NOW - 30000, data: step("deepseek", "deepseek-flash", { input: 3000 }) });
  f.close();
  const c1 = 0.00015,
    c2 = 0.0003,
    c3 = 0.00045;
  const snap = snapshotOnce({
    dbPath: f.dbPath,
    configDir,
    projectDir: root,
    now: NOW,
    balance: { left: 10, at: NOW, reason: null },
  });
  assert.equal(snap.money.deepseek.today, round6(c1 + c2 + c3));
  assert.equal(snap.money.deepseek.hour, round6((c2 + c3) * 12), "hourly rate is 12 times the last 5 minutes");
  // the answer read at NOW is about 3 minutes late: spending from NOW-3min is not in it yet
  assert.equal(snap.money.deepseek.left, round6(10 - (c2 + c3)));
  assert.equal(snap.money.deepseek.hoursLeft, Math.round(((10 - (c2 + c3)) / ((c2 + c3) * 12)) * 100) / 100);

  // nobody spent in the last 5 minutes: hourly rate 0 and no "empty in"
  const { root: root2, configDir: cfg2, f: f2 } = baseFixture();
  f2.session({ id: "ses_old", directory: root2, title: "Old: spend", time_created: NOW - 30 * MIN, time_updated: NOW - 1000, time_idle: NOW - 1000, idle_outcome: "succeeded" });
  f2.message({ session_id: "ses_old", type: "assistant", time: NOW - 10 * MIN, data: step("deepseek", "deepseek-flash", { input: 1000 }) });
  f2.close();
  const quiet = snapshotOnce({ dbPath: f2.dbPath, configDir: cfg2, projectDir: root2, now: NOW, balance: { left: 0.01, at: NOW, reason: null } });
  assert.equal(quiet.money.deepseek.hour, 0);
  assert.equal(quiet.money.deepseek.hoursLeft, null);
  assert.ok(!quiet.attention.some((a) => /DeepSeek|balance lasts/.test(a.text)));
});

test("failed error text and provider/spent5 facts for the warning rows", async () => {
  const { root, configDir, f } = baseFixture();
  f.session({
    id: "ses_fail",
    directory: root,
    title: "Broken: run",
    model: JSON.stringify({ id: "claude-opus-5-6", providerID: "anthropic", variant: "high" }),
    time_created: NOW - 60000,
    time_updated: NOW - 1000,
    time_idle: NOW - 1000,
    idle_outcome: "failed",
  });
  f.message({
    session_id: "ses_fail",
    type: "assistant",
    time: NOW - 30000,
    data: step("anthropic", "claude-opus-5-6", { input: 1000, output: 100 }),
  });
  f.message({
    session_id: "ses_fail",
    type: "idle",
    time: NOW - 1000,
    data: { outcome: "failed", error: { message: "provider refused the request" }, time: { created: NOW - 1000 } },
  });
  f.close();
  const snap = snapshotOnce({ dbPath: f.dbPath, configDir, projectDir: root, now: NOW, balance: { left: 5, reason: null } });
  const m = snap.minds.find((x) => x.id === "ses_fail");
  assert.equal(m.state, "failed");
  assert.equal(m.error, "provider refused the request");
  assert.equal(m.provider, "claude");
  const claudeCost = (1000 * 4 + 100 * 20) / 1e6;
  assert.equal(m.spent5, round6(claudeCost));
  assert.equal(snap.money.claude.hour, round6(claudeCost * 12));
});
