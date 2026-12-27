import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// gui/acts.js is CommonJS for the app window; test the real file from a CommonJS copy.
const guiSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "gui");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "panel-acts-test-"));
fs.mkdirSync(path.join(tmp, "gui", "locales"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"commonjs"}');
for (const f of ["acts.js", "words.js", "crew.js"]) fs.copyFileSync(path.join(guiSrc, f), path.join(tmp, "gui", f));
fs.copyFileSync(path.join(guiSrc, "locales", "en.json"), path.join(tmp, "gui", "locales", "en.json"));
const require = createRequire(path.join(tmp, "gui", "x.cjs"));
const crew = require("./crew.js");
const actsModule = require("./acts.js");
const catalog = JSON.parse(fs.readFileSync(path.join(tmp, "gui", "locales", "en.json"), "utf8"));
const T = (key, args = {}) => {
  let s = catalog[key] ?? key;
  for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{{${k}}}`, String(v));
  return s;
};

globalThis.task = { wait: async () => 0, delay() {}, spawn() {} };

function harness() {
  const calls = [];
  const toasts = [];
  const notes = [];
  const kids = ["m1", "h1", "h2"].map((id, i) => ({ id, tier: i ? 3 : 2, name: ["Mara", "One", "Two"][i], task: "t", project: "P", parent: i ? "m1" : "root1", state: i ? "working" : "waiting", startedAt: `2026-12-27T11:0${i}:00Z`, lastAt: "2026-12-27T12:00:00Z" }));
  const root = { id: "root1", tier: 1, role: "tier1", name: "Lead", task: "leads", project: "P", parent: null, lead: null, state: "working", startedAt: "2026-12-27T10:00:00Z", lastAt: "2026-12-27T12:00:00Z" };
  const built = crew.tree([root, ...kids]);
  const feed = { built: () => built, mind: (id) => (id === "root1" ? root : null), snap: () => ({ project: { name: "P", folder: "C:/p" } }) };
  const ctx = {
    GetService(name) {
      if (name === "Server")
        return {
          RequestAsync: async (method, p, payload) => {
            calls.push({ method, path: p, payload });
            return { ok: true, status: 200, json: {} };
          },
        };
      if (name === "Sessions") return { Routed: () => ({ id: "root1", directory: "C:/p" }), Get: () => ({ busy: false }) };
      if (name === "Tabs") return { Open() {} };
      if (name === "Toast") return { Info(m) { toasts.push(["info", m]); }, Error(m) { toasts.push(["error", m]); } };
      if (name === "Composer") return { AttachNote(n) { notes.push(n); }, Focus() {} };
      if (name === "Store") {
        let v = [];
        return { Memory: () => ({ Get: () => v, Set: (n) => { v = n; } }) };
      }
      if (name === "Popover") return { Close() {} };
      if (name === "I18n") return { T };
      throw new Error(`unexpected ${name}`);
    },
  };
  return { acts: actsModule.create(ctx, feed), calls, toasts, notes };
}

test("stop one mind: interrupts it and tells its lead, without starting a paid step", async () => {
  const h = harness();
  const m = { id: "ses_helper", parent: "ses_mgr", lead: "root1", name: "Helper", task: "work", tier: 3, agent: "deepseek" };
  await h.acts.stop(m);
  assert.equal(h.calls[0].path, "/api/session/ses_helper/interrupt");
  const told = h.calls.find((c) => c.path === "/api/session/ses_mgr/synthetic");
  assert.ok(told, "the lead is told first through a synthetic notice");
  assert.match(told.payload.text, /The human stopped Helper\./);
  assert.equal(h.calls.filter((c) => c.path.endsWith("/prompt")).length, 0, "no paid prompt is sent");
  assert.match(h.toasts[0][1], /Helper is stopping/);
  // without a parent, the tier 1 lead is told
  const h2 = harness();
  await h2.acts.stop({ id: "ses_h2", parent: null, lead: "root1", name: "Orphan", task: "work", tier: 3 });
  assert.ok(h2.calls.some((c) => c.path === "/api/session/root1/synthetic"));
});

test("pause all except tier 1: leads before their helpers, tier 1 told once, and all can go on", async () => {
  const h = harness();
  await h.acts.pauseAll();
  assert.deepEqual(h.calls.filter((c) => c.path.endsWith("/interrupt")).map((c) => c.path), ["m1", "h1", "h2"].map((id) => `/api/session/${id}/interrupt`));
  const told = h.calls.filter((c) => c.path.endsWith("/synthetic"));
  assert.equal(told.length, 1);
  assert.equal(told[0].path, "/api/session/root1/synthetic");
  assert.equal(told[0].payload.resume, false);
  assert.match(told[0].payload.text, /Mara, One, Two/);
  assert.equal(h.acts.paused(), 3);
  await h.acts.resumeAll();
  assert.equal(h.calls.filter((c) => c.path.endsWith("/prompt")).length, 3);
  assert.equal(h.acts.paused(), 0);
});

test("ask tier 1 about a problem without a mind: a card with the cause", () => {
  const h = harness();
  h.acts.ask("DeepSeek runs empty in about 40m", "At $2.05 an hour.", null);
  assert.match(h.notes[0].text, /DeepSeek runs empty in about 40m\. At \$2\.05 an hour\./);
});

test("rows: a lane for each tier, everybody finished in one place at the end", () => {
  const at = "2026-12-27T12:00:00Z";
  const m = (id, tier, parent, state, role) => ({ id, tier, parent, state, role, cost: 1, startedAt: at, lastAt: at });
  const built = crew.tree([m("a", 1, null, "working"), m("w", 3, "a", "working"), m("b", 2, "a", "done"), m("k", 3, "b", "working"), m("d", 3, "b", "done"), m("v", 3, "a", "working", "artist")]);
  const rows = crew.rows(built, Date.parse(at), false);
  const mind = Object.fromEntries(rows.filter((r) => r.kind === "mind").map((r) => [r.key, r]));
  assert.deepEqual([mind.a.lane, mind.w.lane, mind.b.lane, mind.k.lane, mind.v.lane], [0, 3, 2, 3, 2]);
  assert.equal(mind.b.slim, true);
  assert.equal(mind.d, undefined);
  assert.deepEqual([rows.at(-1).kind, rows.at(-1).count], ["fold", 1]);
});

test("ask tier 1 about a mind: the existing card still carries who, state and last words", () => {
  const h = harness();
  const m = { id: "ses_x", name: "Helper", task: "work", tier: 3, agent: "deepseek", said: "All done." };
  h.acts.hand(m, "Runs a command", "runs a command: node --test");
  assert.equal(h.notes.length, 1);
  assert.equal(h.notes[0].title, "About Helper");
  assert.match(h.notes[0].text, /This is about Helper \(Tier 3, conversation ses_x\)\. State: Runs a command\. Last step: runs a command: node --test\./);
  assert.match(h.notes[0].text, /Last words: All done\./);
});
