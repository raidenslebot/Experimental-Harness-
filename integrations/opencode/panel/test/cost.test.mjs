import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { claudeSpendBetween, stepCost, DEFAULT_PRICES } from "../../cost.mjs";

const FROM = Date.parse("2026-12-27T02:08:29Z");
const TO = Date.parse("2026-12-27T02:35:43.964Z");
const DROP = 16.09; // console: $58.72 -> $42.63

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "panel-cost-test-"));
  const file = path.join(dir, "cost.db");
  const db = new DatabaseSync(file);
  db.exec(
    "create table session_message (id text primary key, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)",
  );
  let seq = 0;
  const add = (type, created, updated, d) =>
    db.prepare("insert into session_message values (?, 's', ?, ?, ?, ?, ?)").run(`m${++seq}`, type, seq, created, updated, JSON.stringify(d));
  const at = new Date((FROM + TO) / 2).toISOString();
  db.exec("pragma user_version = 0");
  // inside the span by end time: opus write 1M tokens $8, sonnet write 1M $4, opus compaction write 0.5M $4, opus write 0.01125M $0.09
  add("assistant", Date.parse(at), Date.parse(at), { model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 1000000 } }, time: { created: Date.parse(at), completed: Date.parse(at) } });
  add("assistant", Date.parse(at), Date.parse(at), { model: { id: "claude-sonnet-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 1000000 } }, time: { created: Date.parse(at), completed: Date.parse(at) } });
  add("compaction", Date.parse(at), Date.parse(at), { status: "completed", model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 500000 } }, cost: 2.5 });
  add("assistant", Date.parse(at), Date.parse(at), { model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 11250 } }, time: { created: Date.parse(at), completed: Date.parse(at) } });
  // a DeepSeek step is not Claude
  add("assistant", Date.parse(at), Date.parse(at), { model: { id: "deepseek-flash", providerID: "deepseek" }, tokens: { input: 1000000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } });
  // ended 1 s after the console cutoff: not yet visible in the reading at TO
  add("assistant", TO - 12 * 60000, TO, { model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 1000000 } }, time: { created: TO - 12 * 60000, completed: TO - 149999 } });
  // ended 1 s before the cutoff of the earlier reading: already in that reading, excluded from the drop
  add("assistant", FROM - 12 * 60000, FROM, { model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 1000000 } }, time: { created: FROM - 12 * 60000, completed: FROM - 150001 } });
  db.close();
  return { dir, file };
}

test("span fixture: $16.09 between two true readings at 2.5 minute lag, compaction and 1-hour writes counted", () => {
  const { dir, file } = fixture();
  const db = new DatabaseSync(file, { readOnly: true });
  const span = claudeSpendBetween(db, FROM, TO);
  assert.equal(Math.round(span.total * 100) / 100, DROP);
  assert.equal(span.compaction, 4);
  assert.equal(span.rows, 4);
  // the lag is explicit: 2 minutes gives more, 3 minutes gives less
  const short = claudeSpendBetween(db, FROM, TO, { lagMs: 120000 });
  const long = claudeSpendBetween(db, FROM, TO, { lagMs: 180000 });
  assert.equal(Math.round(short.total * 100) / 100, 24.09, "a 2-minute lag pulls in the step ended just before the cutoff");
  assert.equal(Math.round(long.total * 100) / 100, 24.09, "a 3-minute lag drops it and pulls in the earlier one");
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("1-hour write price holds for Opus and Sonnet from 01:50:21Z; Haiku stays as configured", () => {
  const opus = { model: { id: "claude-opus-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, cache: { read: 0, write: 1000000 } } };
  assert.equal(stepCost(opus, DEFAULT_PRICES, Date.parse("2026-12-27T01:50:20Z")), 5);
  assert.equal(stepCost(opus, DEFAULT_PRICES, Date.parse("2026-12-27T01:50:21Z")), 8);
  const sonnet = { model: { id: "claude-sonnet-5-6", providerID: "anthropic" }, tokens: { input: 0, output: 0, cache: { read: 0, write: 1000000 } } };
  assert.equal(stepCost(sonnet, DEFAULT_PRICES, Date.parse("2026-12-27T02:00:00Z")), 4);
  const haikuSmall = { model: { id: "claude-haiku-5-5", providerID: "anthropic" }, tokens: { input: 0, output: 0, cache: { read: 0, write: 1000 } } };
  assert.equal(stepCost(haikuSmall, DEFAULT_PRICES, Date.parse("2026-12-27T02:00:00Z")), 0.000125);
  const haikuLarge = { model: { id: "claude-haiku-5-5", providerID: "anthropic" }, tokens: { input: 0, output: 0, cache: { read: 0, write: 1000000 } } };
  assert.equal(stepCost(haikuLarge, DEFAULT_PRICES, Date.parse("2026-12-27T02:00:00Z")), 0.625);
});


