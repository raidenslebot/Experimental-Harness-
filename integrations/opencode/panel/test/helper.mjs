// Builds a small made-up OpenCode database and project folders for the panel tests.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

export function tempDir(prefix = "panel-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function git(cwd, args, env = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, ...env },
  }).trim();
}

export function makeRepo(dir, { commit = true, now = Date.now() } = {}) {
  fs.mkdirSync(path.join(dir, ".harness"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".harness", "project.json"),
    JSON.stringify({ name: "Fixture Project", harness: "Fixture Harness" }),
  );
  fs.writeFileSync(path.join(dir, ".harness", "VERSION"), "9.9.9\n");
  if (!commit) return null;
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "test@example.invalid"]);
  git(dir, ["config", "user.name", "Fixture Author"]);
  git(dir, ["add", ".harness"]);
  const when = new Date(now - 3600000).toISOString();
  git(dir, ["commit", "-q", "-m", "Initial harness version"], { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when });
  return git(dir, ["rev-parse", "HEAD"]);
}

export function addCommit(dir, message, { now = Date.now(), files = [".harness"] } = {}) {
  const stamp = new Date(now).toISOString();
  for (const file of files) {
    const target = path.join(dir, file, `note-${now}.txt`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${message}\n`);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message], { GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp });
  return git(dir, ["rev-parse", "HEAD"]);
}

const SCHEMA = `
create table session_v2 (
  id text primary key, parent_id text, project_id text, directory text, title text, agent text,
  model text, cost real, time_created integer, time_updated integer, time_busy integer, time_idle integer,
  idle_outcome text, time_archived integer,
  summary_additions integer, summary_deletions integer, summary_files integer, summary_diffs text
);
create table session_message (
  id text primary key, session_id text, type text, seq integer, time_created integer, time_updated integer, data text
);
create table session_part (
  message_id text, session_id text, ordinal integer, type text, call_id text,
  time_created integer, time_updated integer, data text
);
`;

export function createDb(dir) {
  const dbPath = path.join(dir, "opencode.db");
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  const out = {
    dbPath,
    db,
    seq: 0,
    session(s) {
      const row = {
        parent_id: null,
        project_id: "p1",
        directory: dir,
        title: null,
        agent: "deepseek",
        model: JSON.stringify({ id: "deepseek-flash", providerID: "deepseek", variant: "high" }),
        cost: 0,
        time_created: s.time_updated ?? s.time_created,
        time_updated: s.time_updated ?? s.time_created,
        time_busy: null,
        time_idle: null,
        idle_outcome: null,
        time_archived: null,
        summary_additions: null,
        summary_deletions: null,
        summary_files: null,
        summary_diffs: null,
        ...s,
      };
      db.prepare(
        `insert into session_v2 (id, parent_id, project_id, directory, title, agent, model, cost,
          time_created, time_updated, time_busy, time_idle, idle_outcome, time_archived,
          summary_additions, summary_deletions, summary_files, summary_diffs)
         values (:id, :parent_id, :project_id, :directory, :title, :agent, :model, :cost,
          :time_created, :time_updated, :time_busy, :time_idle, :idle_outcome, :time_archived,
          :summary_additions, :summary_deletions, :summary_files, :summary_diffs)`,
      ).run(row);
      return row;
    },
    message(m) {
      const row = {
        id: `msg_${++out.seq}`,
        seq: out.seq,
        type: "assistant",
        time_created: m.time ?? Date.now(),
        time_updated: m.time ?? Date.now(),
        ...m,
      };
      db.prepare(
        "insert into session_message (id, session_id, type, seq, time_created, time_updated, data) values (?, ?, ?, ?, ?, ?, ?)",
      ).run(row.id, row.session_id, row.type, row.seq, row.time_created, row.time_updated, typeof row.data === "string" ? row.data : JSON.stringify(row.data));
      return row;
    },
    part(p) {
      const row = { message_id: "msg_1", ordinal: ++out.seq, type: "tool", call_id: null, time_created: p.time ?? Date.now(), ...p };
      db.prepare(
        "insert into session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) values (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(row.message_id, row.session_id, row.ordinal, row.type, row.call_id, row.time_created, row.time_created, typeof row.data === "string" ? row.data : JSON.stringify(row.data));
      return row;
    },
    close() {
      db.close();
    },
  };
  return out;
}

// A completed assistant step as OpenCode stores it.
export function step(providerID, id, tokens, extra = {}) {
  const t = tokens || {};
  return {
    agent: "deepseek",
    model: { id, providerID },
    time: { created: Date.now() },
    cost: 0,
    tokens: {
      input: t.input || 0,
      output: t.output || 0,
      reasoning: t.reasoning || 0,
      cache: { read: t.read || 0, write: t.write || 0 },
    },
    ...extra,
  };
}
