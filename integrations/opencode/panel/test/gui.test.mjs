import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// The gui files are CommonJS for the app's window engine; this package is ESM, so test a CommonJS copy.
const guiSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "gui");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "panel-gui-test-"));
fs.mkdirSync(path.join(tmp, "gui"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"commonjs"}');
for (const file of ["words.js", "crew.js", "needs.js", "feed.js"]) {
  fs.copyFileSync(path.join(guiSrc, file), path.join(tmp, "gui", file));
}
const require = createRequire(path.join(tmp, "gui", "x.cjs"));
const words = require("./words.js");
const needs = require("./needs.js");
const feedModule = require("./feed.js");

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const t = (key, args = {}) => `${key}` + (Object.keys(args).length ? `(${Object.values(args).join(",")})` : "");
const who = (m) => m.name || m.task || m.id;

test("last line: plain words only, never a raw command, no plain words no line", () => {
  assert.equal(words.outcome({ title: "Tests passed: 12" }), "Tests passed: 12");
  assert.equal(words.outcome({ title: "Installed Sol62 artwork" }), "Installed Sol62 artwork");
  assert.equal(words.outcome({ title: "Committed: Add the panel feed" }), "Committed: Add the panel feed");
  assert.equal(words.outcome({ title: "node --test test/foo.test.mjs" }), null);
  assert.equal(words.outcome({ title: "Set-Location C:\\Games\\x; pytest" }), null);
  assert.equal(words.outcome({ title: "C:/Users/example/run.mjs" }), null);
  assert.equal(words.outcome({ title: "  " }), null);
  assert.equal(words.outcome({}), null);
  assert.equal(words.outcome(null), null);
});

test("warnings: one entry per key, top spenders, working helpers never include tier 1", () => {
  const snap = {
    money: {
      claude: { today: 1, hour: 120, left: 500, note: "" },
      deepseek: { today: 2, hour: 0.5 * 12, left: 0.4, hoursLeft: 0.8 },
    },
    attention: [
      { level: "high", text: "DeepSeek balance lasts about 0.8 hours at the present rate", mind: null, at: "x" },
      { level: "high", text: "DeepSeek is empty in about 48m", mind: null, at: "x" },
      { level: "medium", text: "the live harness version is 2 commits behind", mind: null, at: "x" },
    ],
    minds: [
      { id: "a", name: "Alpha", tier: 1, model: "anthropic/claude-opus-5-6", provider: "claude", state: "working", lastAt: new Date(NOW).toISOString(), spent5: 0.9 },
      { id: "b", name: "Beta", tier: 2, model: "anthropic/claude-opus-5-6", provider: "claude", state: "working", lastAt: new Date(NOW - 1000).toISOString(), spent5: 0.5 },
      { id: "c", name: "Gamma", tier: 3, model: "anthropic/claude-sonnet-5-6", provider: "claude", state: "working", lastAt: new Date(NOW - 2000).toISOString(), spent5: 0.3 },
      { id: "d", name: "Delta", tier: 3, model: "deepseek/deepseek-flash", provider: "deepseek", state: "working", lastAt: new Date(NOW - 3000).toISOString(), spent5: 0.2 },
      { id: "e", name: "Eps", tier: 3, model: "deepseek/deepseek-flash", provider: "deepseek", state: "done", lastAt: new Date(NOW - 4000).toISOString(), spent5: 0.1 },
      { id: "f", name: "Zeta", tier: 1.5, model: "deepseek/deepseek-flash", provider: "deepseek", state: "working", lastAt: new Date(NOW - 5000).toISOString(), spent5: 0.05 },
      { id: "g", name: "Eta", tier: 3, model: "deepseek/deepseek-flash", state: "silent", lastAt: new Date(NOW - 400000).toISOString(), spent5: 0 },
      { id: "h", name: "Theta", tier: 2, model: "anthropic/claude-opus-5-6", state: "failed", error: "boom happened at once.", said: "some text", lastAt: new Date(NOW - 1000).toISOString(), spent5: 0 },
    ],
  };
  const list = needs.list(snap, NOW, t, who);
  // one empty-in entry per key (Claude too: 500/120h = 4.17h > 2 so no; DeepSeek 0.4/6h = 4min)
  const keys = list.filter((n) => n.kind === "key");
  assert.equal(keys.length, 1);
  assert.equal(keys[0].keyName, "deepseek");
  // the server's duplicate balance texts and the version line remain separate, duplicates merge
  assert.equal(list.filter((n) => n.kind === "told").length, 1);
  const failed = list.find((n) => n.kind === "failed");
  assert.equal(failed.id, "h");
  assert.equal(failed.why, "boom happened at once.");
  assert.ok(list.some((n) => n.kind === "silent" && n.id === "g"));

  const spenders = needs.spenders(snap, "claude", 5);
  assert.deepEqual(spenders.map((m) => m.id), ["a", "b", "c"]);
  const ds = needs.spenders(snap, "deepseek", 5);
  assert.deepEqual(ds.map((m) => m.id), ["d", "e", "f"]);
  const helpers = needs.helpers(snap, "deepseek");
  assert.deepEqual(helpers.map((m) => m.id), ["d"], "done and tier 1.5 are not paused");
  assert.equal(needs.helpers(snap, "claude").length, 2);

  // nothing wrong: no warning at all
  const quiet = { minds: [], money: { claude: { left: 100, hour: 0 }, deepseek: { left: 100, hour: 0 } }, attention: [] };
  assert.deepEqual(needs.list(quiet, NOW, t, who), []);
});

test("view clock: ages tick every second while drawn, nothing runs hidden or when no view draws", async () => {
  const delays = [];
  globalThis.task = {
    spawn(fn) {
      Promise.resolve(fn()).catch(() => {});
    },
    delay(seconds, fn) {
      const id = { run: fn, seconds, cancelled: false };
      delays.push(id);
      return id;
    },
    cancel(id) {
      if (id) id.cancelled = true;
      const at = delays.indexOf(id);
      if (at >= 0) delays.splice(at, 1);
    },
  };
  let visCb = null;
  const ctx = {
    CreateSignal: () => {
      const s = { v: 0, Fire() { s.v++; }, Version() { return s.v; } };
      return s;
    },
    Disposing: { Connect() {} },
    GetService(name) {
      if (name === "Server") return { IsLive: () => true, OnEvent: () => ({ Connect() {} }), Connected: { Connect() {} }, RpcAsync: async () => ({ ok: true, json: { at: "now", project: null, minds: [], money: null, results: [], attention: [], unknown: [] } }) };
      if (name === "Sessions") return { List: () => [], RoutedChanged: { Connect() {} }, Changed: { Connect() {} } };
      if (name === "App") return { VisibilityChanged: { Connect: (cb) => { visCb = cb; } } };
      throw new Error(`unexpected service ${name}`);
    },
  };
  const feed = feedModule.create(ctx);
  await new Promise((r) => setTimeout(r, 0));
  // replace the module's signals? feed exposes clock/changed from closure; we cannot swap; count via timers instead
  const poll = delays.find((d) => d.seconds === 60);
  assert.ok(poll, "the feed keeps the server listening; changes come by event");
  delays.length = 0;

  feed.tick();
  const clockTimer = delays.find((d) => d.seconds === 1);
  assert.ok(clockTimer, "a drawn view starts the one-second clock");
  const before = feed.clock.Version();
  delays.length = 0;
  clockTimer.run();
  assert.equal(feed.clock.Version(), before + 1, "the clock fires after one second");
  const next = delays.find((d) => d.seconds === 1);
  assert.ok(next, "the clock keeps going while the view is drawn");

  // hidden: the timer is cancelled and tick schedules nothing
  visCb(false);
  assert.equal(delays.length, 0, "nothing is left ticking while hidden");
  feed.tick();
  assert.equal(delays.length, 0, "a hidden view schedules no clock");
  visCb(true);
  await new Promise((r) => setTimeout(r, 0));

  // no draw for more than 2.5 seconds: the clock stops by itself
  delays.length = 0;
  feed.tick();
  const t2 = delays.find((d) => d.seconds === 1);
  delays.length = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + 5000;
  const b2 = feed.clock.Version();
  try {
    t2.run();
  } finally {
    Date.now = realNow;
  }
  assert.equal(feed.clock.Version(), b2, "no draw means no clock");
  assert.equal(delays.length, 0);
  for (const d of delays.slice()) if (!d.cancelled) d.run();
});
