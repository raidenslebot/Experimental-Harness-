import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  snapshotOnce,
  stepCost,
  testVerdict,
  projectInfo,
  Feed,
  DEFAULT_PRICES,
  chatgptPlan,
  grokPlan,
  chatgptStepCredits,
} from "../server/feed.js";
import { tempDir, makeRepo, addCommit, createDb, step } from "./helper.mjs";

const LOCAL_NOON = new Date(2026, 11, 27, 12, 0, 0).getTime();
const MIN = 60000;

test("ChatGPT plan feed preserves both live windows and reads no more than once per minute", () => {
  const at = Date.parse("2026-12-27T19:49:00.000Z");
  let calls = 0;
  const runPlan = () => {
    calls += 1;
    return JSON.stringify({
      status: "estimated",
      limits: {
        short: { usedPercent: 16, resetsAt: at + 1800000 },
        weekly: { usedPercent: 2, resetsAt: at + 86400000 },
      },
    });
  };
  const opts = { runPlan };
  const value = chatgptPlan(opts, at);
  assert.deepEqual(value.fiveHour, { usedPercent: 16, resetsAt: at + 1800000, perHour: null });
  assert.deepEqual(value.week, { usedPercent: 2, resetsAt: at + 86400000, perHour: null });
  assert.equal(value.note, "estimated");
  assert.equal(calls, 1);
  assert.equal(chatgptPlan(opts, at + 59000).fiveHour.usedPercent, 16);
  assert.equal(calls, 1);
});

test("ChatGPT credits use Plutus' model-specific token prices; Grok is weekly CLI-only", () => {
  const model = { providerID: "openai", id: "gpt-6.2-sol" };
  const credits = chatgptStepCredits(model, {
    input: 1_000_000, output: 1_000_000, reasoning: 0,
    cache: { read: 1_000_000, write: 0 },
  });
  assert.equal(credits, 302.5);
  const at = Date.parse("2026-12-26T20:00:00");
  const grok = grokPlan({
    runGrok: () => "Plan: Premium\nWeekly limit: 97%\nNext reset: December 31, 22:59",
  }, at);
  assert.equal(grok.week.usedPercent, 97);
  assert.ok(grok.week.resetsAt > at);
  assert.equal("fiveHour" in grok, false);
  assert.match(grok.note, /not OpenCode/);
});

function buildFixture() {
  const root = tempDir();
  const repo = path.join(root, "proj");
  const plain = path.join(root, "plain");
  fs.mkdirSync(plain, { recursive: true });
  const first = makeRepo(repo, { now: LOCAL_NOON - 2 * 3600000 });
  const stateDir = path.join(repo, ".harness", "state", "live");
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, "current"), first);
  addCommit(repo, "Later harness change", { now: LOCAL_NOON - 10 * MIN });

  const configDir = path.join(root, "config");
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, "harness-leads.json"), JSON.stringify({ ses_lead15: "ses_root1" }));
  fs.writeFileSync(
    path.join(configDir, "harness-money.json"),
    JSON.stringify({ claude: { left: 10, at: new Date(LOCAL_NOON - 3600000).toISOString() } }),
  );

  const f = createDb(root);
  f.session({
    id: "ses_root1",
    directory: repo,
    title: "Root: leads the work",
    agent: "build",
    model: JSON.stringify({ id: "claude-opus-5-6", providerID: "anthropic", variant: "high" }),
    cost: 1.25,
    time_created: LOCAL_NOON - 2 * 3600000,
    time_updated: LOCAL_NOON - 20000,
    time_busy: LOCAL_NOON - 30000,
    time_idle: LOCAL_NOON - 3600000,
  });
  f.session({
    id: "ses_manager",
    parent_id: "ses_root1",
    directory: repo,
    title: "Manager: runs helpers",
    agent: "manager",
    time_created: LOCAL_NOON - 100 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_busy: LOCAL_NOON - 5000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_worker",
    parent_id: "ses_manager",
    directory: repo,
    title: "Worker: does one thing",
    time_created: LOCAL_NOON - 90 * MIN,
    time_updated: LOCAL_NOON - 5000,
    time_busy: LOCAL_NOON - 5000,
    time_idle: LOCAL_NOON - 3600000,
  });
  f.session({
    id: "ses_judge",
    parent_id: "ses_root1",
    directory: repo,
    title: "Judge: checks the result",
    agent: "judge",
    time_created: LOCAL_NOON - 80 * MIN,
    time_updated: LOCAL_NOON - 2000,
    time_busy: LOCAL_NOON - 3000,
    time_idle: LOCAL_NOON - 2000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_artist",
    parent_id: "ses_root1",
    directory: repo,
    title: "Artist: draws the view",
    agent: "artist",
    model: JSON.stringify({ id: "claude-opus-5-6", providerID: "anthropic", variant: "max" }),
    time_created: LOCAL_NOON - 70 * MIN,
    time_updated: LOCAL_NOON - 2000,
    time_idle: LOCAL_NOON - 2000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_fixme",
    parent_id: "ses_root1",
    directory: repo,
    title: "Fixme: repairs the harness",
    agent: "fixme",
    time_created: LOCAL_NOON - 60 * MIN,
    time_updated: LOCAL_NOON - 2000,
    time_idle: LOCAL_NOON - 2000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_silent",
    parent_id: "ses_root1",
    directory: repo,
    title: "Quiet: nothing new for six minutes",
    time_created: LOCAL_NOON - 50 * MIN,
    time_updated: LOCAL_NOON - 6 * MIN,
    time_busy: LOCAL_NOON - 7 * MIN,
    time_idle: LOCAL_NOON - 30 * MIN,
  });
  f.session({
    id: "ses_done",
    parent_id: "ses_root1",
    directory: repo,
    title: "Finished: ended normally",
    time_created: LOCAL_NOON - 40 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_busy: LOCAL_NOON - 5000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_failed",
    parent_id: "ses_root1",
    directory: repo,
    title: "Broken: ended in an error",
    time_created: LOCAL_NOON - 30 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_busy: LOCAL_NOON - 5000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "failed",
  });
  f.session({
    id: "ses_error",
    parent_id: "ses_root1",
    directory: repo,
    title: "Broken step: no idle outcome",
    time_created: LOCAL_NOON - 25 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_idle: LOCAL_NOON - 1000,
  });
  f.session({
    id: "ses_plain",
    parent_id: "ses_root1",
    directory: repo,
    title: "just a title",
    time_created: LOCAL_NOON - 20 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_lead15",
    directory: plain,
    title: "Lead: other project",
    agent: "build",
    time_created: LOCAL_NOON - 15 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_leadchild",
    parent_id: "ses_lead15",
    directory: plain,
    title: "Helper: in the led project",
    time_created: LOCAL_NOON - 14 * MIN,
    time_updated: LOCAL_NOON - 1000,
    time_idle: LOCAL_NOON - 1000,
    idle_outcome: "succeeded",
  });
  f.session({
    id: "ses_old",
    directory: repo,
    title: "Old: outside the window",
    time_created: LOCAL_NOON - 25 * 3600000,
    time_updated: LOCAL_NOON - 25 * 3600000,
  });
  f.session({
    id: "ses_archived",
    directory: repo,
    title: "Archived: hidden",
    time_created: LOCAL_NOON - 1000,
    time_updated: LOCAL_NOON - 1000,
    time_archived: LOCAL_NOON - 1000,
  });

  // root1: one Claude step, last tool, last text, results
  f.message({
    session_id: "ses_root1",
    type: "assistant",
    time: LOCAL_NOON - 20 * MIN,
    data: step("anthropic", "claude-opus-5-6", { input: 1000, output: 100, reasoning: 50, read: 2000, write: 300 }),
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 15 * 1000,
    data: { type: "tool", name: "read", state: { status: "completed", input: { path: "C:/demo/plan.md" } } },
  });
  f.part({
    session_id: "ses_root1",
    type: "text",
    time: LOCAL_NOON - 10 * 1000,
    data: { type: "text", text: "  Hello   world\nsecond line " },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 40 * MIN,
    data: { type: "tool", name: "write", state: { status: "completed", input: { path: "C:/demo/old.md", content: "a" } } },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 10 * MIN,
    data: { type: "tool", name: "edit", state: { status: "completed", input: { path: "C:/demo/old.md" } } },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 5 * MIN,
    data: { type: "tool", name: "write", state: { status: "completed", input: { path: "C:/demo/pic.png" } } },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 4 * MIN,
    data: { type: "tool", name: "write", state: { status: "error", error: "denied", input: { path: "C:/demo/bad.png" } } },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 3 * MIN,
    data: {
      type: "tool",
      name: "shell",
      state: {
        status: "completed",
        input: { command: "node --test test/foo.test.mjs" },
        content: [{ type: "text", text: "# tests 3\n# pass 3\n# fail 0" }],
      },
    },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 2 * MIN,
    data: {
      type: "tool",
      name: "shell",
      state: {
        status: "completed",
        input: { command: "node --test test/bar.test.mjs" },
        content: [{ type: "text", text: "# tests 4\n# pass 2\n# fail 2" }],
      },
    },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 1 * MIN,
    data: {
      type: "tool",
      name: "shell",
      state: {
        status: "completed",
        input: { command: "pytest -q" },
        content: [{ type: "text", text: "2 passed in 0.10s" }],
      },
    },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 30 * 1000,
    data: {
      type: "tool",
      name: "shell",
      state: { status: "completed", input: { command: "node --test" }, content: [{ type: "text", text: "no counts here" }] },
    },
  });
  f.part({
    session_id: "ses_root1",
    type: "tool",
    time: LOCAL_NOON - 8 * 1000,
    data: { type: "tool", name: "shell", state: { status: "completed", input: { command: "echo hi" }, content: [{ type: "text", text: "hi" }] } },
  });

  // deepseek steps: one in the last hour, one earlier today, one outside 24h
  f.message({
    session_id: "ses_done",
    type: "assistant",
    time: LOCAL_NOON - 30 * MIN,
    data: step("deepseek", "deepseek-flash", { input: 1000, output: 200, reasoning: 100, read: 5000 }),
  });
  f.message({
    session_id: "ses_done",
    type: "assistant",
    time: LOCAL_NOON - 2 * 3600000,
    data: step("deepseek", "deepseek-flash", { input: 1000 }),
  });
  // inside the last 5 minutes: the hourly rate comes from these
  f.message({
    session_id: "ses_worker",
    type: "assistant",
    time: LOCAL_NOON - 2 * MIN,
    data: step("deepseek", "deepseek-flash", { input: 1000 }),
  });
  f.message({
    session_id: "ses_old",
    type: "assistant",
    time: LOCAL_NOON - 25 * 3600000,
    data: step("deepseek", "deepseek-flash", { input: 999999 }),
  });
  // error on the last assistant message without an idle outcome
  f.message({
    session_id: "ses_error",
    type: "assistant",
    time: LOCAL_NOON - 2 * 3600000,
    data: { ...step("deepseek", "deepseek-flash", { input: 10 }), error: "boom" },
  });
  // malformed rows must never stop the snapshot
  f.message({ session_id: "ses_plain", type: "assistant", time: LOCAL_NOON - 500, data: "{broken json" });
  f.part({ session_id: "ses_plain", type: "tool", time: LOCAL_NOON - 400, data: "not json at all" });

  f.close();
  return { root, repo, plain, configDir, dbPath: f.dbPath };
}

test("stepCost: tokens times the app's price list", () => {
  const opus = step("anthropic", "claude-opus-5-6", { input: 1000, output: 100, reasoning: 50, read: 2000, write: 300 });
  // now (after 2026-12-27T01:50:21Z) Opus writes its cache for 1 hour: 2x input = $8, not the recorded 5-minute $5
  assert.equal(Math.round(stepCost(opus, undefined, Date.parse("2026-12-27T02:00:00Z")) * 1e7), Math.round(((1000 * 4 + 150 * 20 + 2000 * 0.2 + 300 * 8) / 1e6) * 1e7));
  // before that moment, and Haiku as configured, the 5-minute (1.25x) write price holds
  assert.equal(Math.round(stepCost(opus, undefined, Date.parse("2026-12-27T01:00:00Z")) * 1e7), Math.round(((1000 * 4 + 150 * 20 + 2000 * 0.2 + 300 * 5) / 1e6) * 1e7));
  const ds = step("deepseek", "deepseek-flash", { input: 1000, output: 200, reasoning: 100, read: 5000 });
  assert.equal(Math.round(stepCost(ds) * 1e9), Math.round(((1000 * 0.15 + 300 * 0.6 + 5000 * 0.003) / 1e6) * 1e9));
  // haiku's context tier applies above 100k prompt tokens
  const haikuLarge = step("anthropic", "claude-haiku-5-5", { input: 120000, output: 1000 });
  assert.equal(Math.round(stepCost(haikuLarge) * 1e6), Math.round(((120000 * 0.5 + 1000 * 2.5) / 1e6) * 1e6));
  const haikuSmall = step("anthropic", "claude-haiku-5-5", { input: 1000, output: 1000 });
  assert.equal(Math.round(stepCost(haikuSmall) * 1e9), Math.round(((1000 * 0.1 + 1000 * 0.5) / 1e6) * 1e9));
  // unknown model: null, so the recorded cost is kept
  assert.equal(stepCost(step("mystery", "unknown-model", { input: 10 })), null);
});

test("testVerdict reads pass and fail from test output", () => {
  assert.equal(testVerdict("# tests 3\n# pass 3\n# fail 0").ok, true);
  assert.equal(testVerdict("# tests 3\n# pass 3\n# fail 0").proof, "# pass 3");
  assert.equal(testVerdict("# tests 3\n# pass 3\n# fail 0").pass, 3);
  assert.equal(testVerdict("# tests 4\n# pass 2\n# fail 2").ok, false);
  assert.equal(testVerdict("# tests 4\n# pass 2\n# fail 2").proof, "# fail 2");
  assert.equal(testVerdict("# tests 4\n# pass 2\n# fail 2").fail, 2);
  assert.equal(testVerdict("2 passed in 0.10s").ok, true);
  assert.equal(testVerdict("2 passed in 0.10s").proof, "2 passed in 0.10s");
  assert.equal(testVerdict("no counts here").ok, null);
  assert.equal(testVerdict("").ok, null);
});

test("snapshot: project, minds, tiers, states", () => {
  const fx = buildFixture();
  const snap = snapshotOnce({
    dbPath: fx.dbPath,
    configDir: fx.configDir,
    projectDir: fx.repo,
    now: LOCAL_NOON,
    balance: { left: 5, reason: null },
  });
  assert.deepEqual(Object.keys(snap), ["at", "project", "minds", "money", "results", "attention", "unknown"]);
  assert.equal(snap.at, new Date(LOCAL_NOON).toISOString());
  assert.equal(snap.project.name, "Fixture Project");
  assert.equal(snap.project.harness, "Fixture Harness");
  assert.equal(snap.project.folder, fx.repo);
  assert.equal(snap.project.live.version.length, 40);
  assert.equal(snap.project.live.behind, 1);

  const byId = Object.fromEntries(snap.minds.map((m) => [m.id, m]));
  assert.equal(snap.minds.length, 13, "only unarchived sessions of the last 24h");
  assert.equal(byId.ses_old, undefined);
  assert.equal(byId.ses_archived, undefined);

  // tiers and leads
  assert.equal(byId.ses_root1.tier, 1);
  assert.equal(byId.ses_root1.role, "tier1");
  assert.equal(byId.ses_root1.modelName, "Opus 5.6");
  assert.equal(byId.ses_root1.provider, "claude");
  assert.equal(byId.ses_root1.parent, null);
  assert.equal(byId.ses_root1.lead, null);
  assert.equal(byId.ses_root1.name, "Root");
  assert.equal(byId.ses_root1.task, "leads the work");
  assert.equal(byId.ses_manager.tier, 2);
  assert.equal(byId.ses_manager.lead, "ses_root1");
  assert.equal(byId.ses_worker.tier, 3);
  assert.equal(byId.ses_worker.lead, "ses_root1");
  assert.equal(byId.ses_judge.tier, 3);
  assert.equal(byId.ses_judge.role, "teacher");
  assert.equal(byId.ses_artist.tier, 3);
  assert.equal(byId.ses_artist.role, "artist");
  assert.equal(byId.ses_fixme.tier, 0.5);
  assert.equal(byId.ses_fixme.role, "caterer");
  assert.equal(byId.ses_manager.role, "manager");
  assert.equal(byId.ses_worker.role, "worker");
  assert.equal(byId.ses_worker.tier, 3);
  assert.equal(byId.ses_worker.modelName, "DeepSeek Flash");
  assert.equal(byId.ses_lead15.tier, 1.5);
  assert.equal(byId.ses_lead15.lead, "ses_root1");
  assert.equal(byId.ses_leadchild.tier, 3);
  assert.equal(byId.ses_leadchild.lead, "ses_lead15");
  assert.equal(byId.ses_plain.name, null);
  assert.equal(byId.ses_plain.task, "just a title");
  assert.equal(byId.ses_lead15.project, "plain");
  assert.equal(byId.ses_root1.project, "Fixture Project");

  // states
  assert.equal(byId.ses_root1.state, "working");
  assert.equal(byId.ses_worker.state, "working");
  assert.equal(byId.ses_manager.state, "waiting");
  assert.deepEqual(byId.ses_manager.waitingFor, ["ses_worker"]);
  assert.equal(byId.ses_done.state, "done");
  assert.equal(byId.ses_silent.state, "silent");
  assert.equal(byId.ses_failed.state, "failed");
  assert.equal(byId.ses_error.state, "failed");
  assert.deepEqual(byId.ses_done.waitingFor, []);

  // detail fields
  assert.equal(byId.ses_root1.model, "anthropic/claude-opus-5-6");
  assert.equal(byId.ses_root1.effort, "high");
  assert.equal(byId.ses_root1.steps, 1);
  assert.equal(byId.ses_root1.cost, 0.0098);
  assert.equal(byId.ses_root1.lastStep, "runs a command: echo hi");
  assert.equal(byId.ses_root1.said, "Hello world second line");
  assert.equal(byId.ses_root1.context.used, 3300);
  assert.equal(byId.ses_root1.context.window, 1000000);
  assert.equal(byId.ses_done.steps, 2);

  // malformed rows were skipped and named, never fatal
  assert.ok(snap.unknown.some((u) => /malformed/.test(u.why)));
  assert.ok(byId.ses_plain);

  // output: lines and files really changed, tests, handedIn; leads roll their helpers up
  assert.equal(byId.ses_root1.output.source, "calls");
  assert.equal(byId.ses_root1.output.added, 1);
  assert.equal(byId.ses_root1.output.removed, 0);
  assert.equal(byId.ses_root1.output.files, 1);
  assert.deepEqual(byId.ses_root1.output.text, { added: 1, removed: 0, files: 1 });
  assert.deepEqual(byId.ses_root1.output.code, { added: 0, removed: 0, files: 0 });
  assert.deepEqual(byId.ses_root1.output.tests, { passed: 7, failed: 2 });
  assert.equal(byId.ses_root1.output.commits, 0);
  assert.equal(byId.ses_root1.output.handedIn, 0);
  assert.equal(byId.ses_root1.output.unknown, null);
  assert.equal(byId.ses_root1.perDollar, null, "below 5 cents");
  assert.ok(byId.ses_root1.rollup, "the lead carries its own and its helpers' sums");
  assert.ok(byId.ses_root1.rollup.cost > byId.ses_root1.cost);
  assert.equal(byId.ses_worker.rollup, null, "a helper without helpers has no rollup");
  assert.equal(byId.ses_plain.output.unknown !== null, true, "no source is named as unknown");
});

test("snapshot: money, course and byModel", () => {
  const fx = buildFixture();
  const snap = snapshotOnce({
    dbPath: fx.dbPath,
    configDir: fx.configDir,
    projectDir: fx.repo,
    now: LOCAL_NOON,
    balance: { left: 5, reason: null },
  });
  const { claude, deepseek, course, byModel } = snap.money;
  assert.equal(claude.today, 0.0098);
  assert.equal(claude.left, 9.9902);
  assert.equal(claude.readAt, new Date(LOCAL_NOON - 3600000).toISOString());
  assert.equal(claude.note, "counted from your entry");
  assert.equal(claude.hour, 0);
  assert.equal(deepseek.today, 0.000646);
  assert.equal(deepseek.hour, 0.0018);
  assert.equal(deepseek.left, 5);
  assert.equal(deepseek.hoursLeft, Math.round((5 / 0.0018) * 100) / 100);
  assert.equal(course.length, 145);
  const sumClaude = course.reduce((a, b) => a + b.claude, 0);
  const sumDeepseek = course.reduce((a, b) => a + b.deepseek, 0);
  assert.ok(Math.abs(sumClaude - 0.0098) < 1e-5);
  assert.ok(Math.abs(sumDeepseek - 0.000646) < 1e-5);
  assert.deepEqual(
    byModel.map((m) => [m.model, m.steps]),
    [
      ["anthropic/claude-opus-5-6", 1],
      ["deepseek/deepseek-flash", 4],
    ],
  );
  assert.equal(byModel[0].today, 0.0098);
  assert.equal(byModel[1].today, 0.000646);
  // per tier and per provider, today and the actual last hour
  const byTier = Object.fromEntries(snap.money.byTier.map((x) => [x.tier, x]));
  assert.deepEqual(Object.keys(byTier).map(Number).sort(), [0.5, 1, 1.5, 2, 3]);
  assert.deepEqual(byTier[1], { tier: 1, today: 0.0098, hour: 0.0098 });
  assert.deepEqual(byTier[3], { tier: 3, today: 0.000646, hour: 0.000495 });
  const byProvider = Object.fromEntries(snap.money.byProvider.map((x) => [x.provider, x]));
  assert.deepEqual(byProvider.claude, { provider: "claude", today: 0.0098, hour: 0.0098 });
  assert.deepEqual(byProvider.deepseek, { provider: "deepseek", today: 0.000646, hour: 0.000495 });
});

test("cost repair: 1-hour write price per step, compaction counted", () => {
  const now = Date.parse("2026-12-27T23:00:00Z");
  const root = tempDir();
  const configDir = path.join(root, "config");
  fs.mkdirSync(configDir, { recursive: true });
  const f = createDb(root);
  f.session({ id: "ses_c", directory: root, title: "Cost: repair", time_created: now - 3600000, time_updated: now - 1000, time_idle: now - 1000, idle_outcome: "succeeded" });
  const at = new Date(now - 10 * 60000).toISOString();
  f.message({
    session_id: "ses_c",
    type: "assistant",
    time: now - 10 * 60000,
    data: step("anthropic", "claude-opus-5-6", { input: 0, write: 100 }),
  });
  f.message({
    session_id: "ses_c",
    type: "compaction",
    time: now - 5 * 60000,
    data: { status: "completed", reason: "auto", model: { id: "claude-opus-5-6", providerID: "anthropic", variant: "xhigh" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 200 } }, cost: 0.001 },
  });
  f.message({
    session_id: "ses_c",
    type: "compaction",
    time: now - 4 * 60000,
    data: { status: "completed", reason: "auto", model: { id: "deepseek-flash", providerID: "deepseek" }, tokens: { input: 1000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 },
  });
  f.close();
  fs.writeFileSync(path.join(configDir, "harness-money.json"), JSON.stringify({ claude: { left: 10, at } }));
  const snap = snapshotOnce({ dbPath: f.dbPath, configDir, projectDir: root, now });
  assert.equal(snap.money.claude.today, 0.0024, "300 cache-write tokens at the 1-hour Opus price of $8/M");
  assert.equal(snap.money.claude.hour, Math.round(0.0016 * 12 * 1e6) / 1e6);
  assert.equal(snap.money.claude.readAt, at);
  assert.equal(snap.money.deepseek.today, 0.00015, "a DeepSeek compaction is counted too");
  const claudeBM = snap.money.byModel.find((m) => m.model === "anthropic/claude-opus-5-6");
  assert.equal(claudeBM.steps, 1, "a compaction is cost, not a step");
  assert.equal(claudeBM.today, 0.0024);

});

test("Feed: nothing at rest, listens after snapshot, throttles balance and git, emits on change", async () => {
  const root = tempDir();
  const repo = path.join(root, "proj");
  makeRepo(repo, { now: Date.now() });
  const configDir = path.join(root, "config");
  fs.mkdirSync(configDir, { recursive: true });
  const f = createDb(root);
  f.session({
    id: "ses_one",
    directory: repo,
    title: "One: works",
    time_created: Date.now() - 60000,
    time_updated: Date.now() - 5000,
    time_busy: Date.now() - 5000,
    time_idle: Date.now() - 60000,
  });
  f.close();

  let clock = Date.now();
  let balanceCalls = 0;
  const emitted = [];
  const feed = new Feed({
    dbPath: f.dbPath,
    configDir,
    projectDir: repo,
    now: () => clock,
    fetchBalance: async () => {
      balanceCalls += 1;
      return { left: 5, reason: null };
    },
    listenGraceMs: 15 * MIN,
    tickMs: 5000,
  });
  feed.setEmit((s) => emitted.push(s));

  // at rest before any panel asks: no timer, no db, no balance request
  assert.equal(feed.timer, null);
  assert.equal(feed.db, null);
  assert.equal(balanceCalls, 0);

  const s1 = await feed.snapshot();
  assert.ok(feed.timer !== null, "a timer runs while a panel listens");
  assert.ok(feed.db !== null);
  assert.equal(balanceCalls, 1);
  assert.equal(s1.minds.length, 1);
  assert.equal(s1.minds[0].state, "working");
  assert.equal(emitted.length, 0, "the caller got the snapshot; no changed event for the first build");

  // a second ask inside 2 minutes does not ask DeepSeek again
  clock += 10000;
  const s2 = await feed.snapshot();
  assert.equal(balanceCalls, 1);
  assert.equal(s2.minds.length, 1);
  // still inside a minute: no second request
  clock += 30000;
  await feed.snapshot();
  assert.equal(balanceCalls, 1);

  // nothing changed: a tick inside the same minute emits nothing even though `at` moved
  clock += 1000;
  const changedNoop = await feed.refresh(false);
  assert.equal(changedNoop, false);
  await feed.tick();
  assert.equal(emitted.length, 0);

  // balance is asked again after 60 seconds
  clock += 31000;
  await feed.snapshot();
  assert.equal(balanceCalls, 2);

  // a real change: new activity in the database, tick after a second -> one changed event
  const w = new DatabaseSync(f.dbPath);
  w.prepare("update session_v2 set title = ?, time_updated = ?, time_busy = ?, time_idle = null where id = ?").run(
    "One: changed title",
    clock,
    clock,
    "ses_one",
  );
  w.close();
  clock += 1100;
  await feed.tick();
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].minds[0].name, "One");
  assert.equal(emitted[0].minds[0].task, "changed title");

  // at most once a second: another change 200 ms later waits, nothing emitted yet
  const w2 = new DatabaseSync(f.dbPath);
  w2.prepare("update session_v2 set title = ? where id = ?").run("One: second change", "ses_one");
  w2.close();
  clock += 200;
  await feed.tick();
  assert.equal(emitted.length, 1);

  // git is not asked again inside 30 seconds even after activity; after 30 s and activity it is
  const gitAt = feed.git.at;
  const w3 = new DatabaseSync(f.dbPath);
  w3.prepare("update session_v2 set title = ? where id = ?").run("One: third change", "ses_one");
  w3.close();
  clock += 1100;
  await feed.tick();
  assert.equal(feed.git.at, gitAt, "git query is rate-limited to 30 seconds");
  addCommit(repo, "A new commit", { now: clock });
  const w4 = new DatabaseSync(f.dbPath);
  w4.prepare("update session_v2 set title = ? where id = ?").run("One: fourth change", "ses_one");
  w4.close();
  clock += 31000;
  await feed.tick();
  assert.ok(feed.git.at > gitAt, "git queried again after 30 seconds and activity");
  assert.ok(emitted.at(-1).results.some((r) => r.kind === "commit" && r.title === "Committed: A new commit"));

  // after the listen grace passes with no snapshot() call, everything stops and the db closes
  clock += 16 * MIN;
  await feed.tick();
  assert.equal(feed.timer, null);
  assert.equal(feed.db, null);
  const before = balanceCalls;
  clock += 5 * MIN;
  await feed.tick();
  assert.equal(balanceCalls, before, "no network request while no panel listens");

  // asking again wakes it
  const s3 = await feed.snapshot();
  assert.ok(feed.timer !== null);
  assert.equal(s3.minds.length, 1);
  feed.stop();
});









