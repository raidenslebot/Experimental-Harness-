// FRAME OpenCode server plugin (slice 1): per-location instance, freeze (stable beginning), digest (B1),
// B6 small judge/artist start, B2/B3 fail-closed guards, own `h` tool. No live config is touched by tests.
import { Plugin } from "@opencode/plugin"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { pathsFor, initState, acquireTimerLock, heartbeatTimerLock, releaseTimerLock, sameLocation } from "../core/state.mjs"
import { appendLine, hash, short, estTokens, writeAtomic, within } from "../core/util.mjs"
import { beginKey, snapshot, restore, revalidate, deleteOwnTools, loadSession, saveSession } from "../core/beginning.mjs"
import { shouldDigest, digest, capSlice, isSlice, readKey, modelKind, DEFAULTS } from "../core/digest.mjs"
import { isB6Agent, smallStart } from "../core/context.mjs"
import { guardCall, rewriteSubagent, rewriteSessionCreate, freeRefusal } from "../core/policy.mjs"
import { secretRequest, redact, loadSecrets, denyPathMatches } from "../core/keys.mjs"
import { initDuties, addRawHumanDemand, extractLead, addReport, parseDispositions, openEntries, looseFor, takeOver, deskText, looseText, orderForDesk, signatureOf, deskSig, setDeskSig, isFrameText } from "../core/duties.mjs"

const FRAME_TOOL = "h"

export default Plugin.define({
  id: "harness.frame",
  async setup(ctx: any) {
    const dir = ctx.location?.directory || process.cwd()
    const paths = pathsFor({ dir })
    initState(paths)
    initDuties(paths.frameDir)
    const log = (kind: string, data: any = {}) => {
      try { appendLine(paths.logFile, { t: Date.now(), pid: process.pid, location: dir, kind, ...data }) } catch {}
    }
    const conf = (() => { try { return JSON.parse(fs.readFileSync(path.join(paths.frameDir, "config.json"), "utf8")) } catch { return {} } })()
    const cfg = { ...DEFAULTS, ...(conf.digest || {}) }

    // One timer/owner per user across locations (worktrees share it).
    const lock = acquireTimerLock(paths.lockFile)
    let heartbeat: any = null
    if (lock.ok) {
      heartbeat = setInterval(() => { try { heartbeatTimerLock(paths.lockFile, lock.token) } catch {} }, 20000)
      try { heartbeat.unref?.() } catch {}
    }
    log("setup", { location: dir, mainRoot: paths.mainRoot, frameDir: paths.frameDir, userDir: paths.userDir, timerLock: lock.ok ? "owned" : "busy" })

    const lastModel = new Map<string, any>()
    const readPtrs = new Map<string, Map<string, { sha: string; at: number }>>()
    const sessionLoc = new Map<string, string>()
    // A session is served by the instance at its own location; unknown sessions are handled here.
    const ownsSession = (sessionID: string) => {
      const loc = sessionLoc.get(sessionID)
      return !loc || sameLocation(loc, dir)
    }

    // ---------------- duties helpers (book of duties, first form) ----------------
    const dbFile = (() => {
      const base = process.env.XDG_DATA_HOME ? path.join(process.env.XDG_DATA_HOME, "opencode", "opencode.db") : path.join(os.homedir(), ".local", "share", "opencode", "opencode.db")
      return base
    })()
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const pickSession = (r: any) => r?.data ?? r ?? null
    const sessionInfo = async (sessionID: string) => {
      try {
        const a = pickSession(await (ctx.session as any).get({ sessionID }))
        if (a && (a.id || a.sessionID || "parentID" in a)) return a
      } catch {}
      try {
        const b = pickSession(await (ctx.session as any).get(sessionID))
        if (b && (b.id || b.sessionID || "parentID" in b)) return b
      } catch {}
      return null
    }
    const parentFromDb = (sessionID: string): { known: boolean; parentID: string | null } => {
      try {
        if (!fs.existsSync(dbFile)) return { known: false, parentID: null }
        const db = new DatabaseSync(dbFile, { readOnly: true })
        try {
          db.exec("PRAGMA busy_timeout = 5000")
          const r: any = db.prepare("SELECT parent_id FROM session_v2 WHERE id = ?").get(sessionID)
          if (!r) return { known: false, parentID: null }
          return { known: true, parentID: r.parent_id || null }
        } finally { try { (db as any).close() } catch {} }
      } catch { return { known: false, parentID: null } }
    }
    const parentOf = async (sessionID: string): Promise<{ known: boolean; parentID: string | null }> => {
      const info = await sessionInfo(sessionID)
      if (info && (info.id || info.sessionID || "parentID" in info)) {
        return { known: true, parentID: info.parentID || info.parent_id || null }
      }
      return parentFromDb(sessionID)
    }
    const lastAssistantText = (sessionID: string): string => {
      try {
        if (!fs.existsSync(dbFile)) return ""
        const db = new DatabaseSync(dbFile, { readOnly: true })
        try {
          db.exec("PRAGMA busy_timeout = 5000")
          const rows: any[] = db.prepare("SELECT m.id AS mid, p.ordinal AS ord, p.data AS data FROM session_part p JOIN session_message m ON m.id = p.message_id WHERE p.session_id = ? AND m.session_id = ? AND p.type = 'text' AND m.type = 'assistant' ORDER BY m.seq DESC, p.ordinal ASC").all(sessionID, sessionID)
          if (!rows || !rows.length) return ""
          const mid = rows[0].mid
          const parts: string[] = []
          for (const r of rows) {
            if (r.mid !== mid) break
            try { const d = JSON.parse(String(r.data)); if (d && typeof d.text === "string") parts.push(d.text) } catch {}
          }
          return parts.join("\n").trim()
        } finally { try { (db as any).close() } catch {} }
      } catch (e: any) { log("duties.db.error", { sessionID, error: String(e?.message || e) }); return "" }
    }
    const lastAssistantId = (sessionID: string): string => {
      try {
        if (!fs.existsSync(dbFile)) return ""
        const db = new DatabaseSync(dbFile, { readOnly: true })
        try {
          db.exec("PRAGMA busy_timeout = 5000")
          const r: any = db.prepare("SELECT id FROM session_message WHERE session_id = ? AND type = 'assistant' ORDER BY seq DESC LIMIT 1").get(sessionID)
          return r?.id ? String(r.id) : ""
        } finally { try { (db as any).close() } catch {} }
      } catch { return "" }
    }
    // The text is read only after a NEW assistant message appeared since the prompt or the previous idle:
    // at idle the final message may still be one flush behind, and an older message must never be taken for it.
    const baselineMsg = new Map<string, string>()
    const lastAssistantTextSoon = async (sessionID: string) => {
      for (let i = 0; i < 18; i++) {
        const cur = lastAssistantId(sessionID)
        if (cur && cur !== baselineMsg.get(sessionID)) {
          const t = lastAssistantText(sessionID)
          if (t) { baselineMsg.set(sessionID, cur); return t }
        }
        await sleep(100)
      }
      return ""
    }
    const endSig = new Map<string, string>()

    // Own tool: the harness in OpenCode, direct (codemode: false). Minimal in slice 1.
    try {
      await ctx.tool.transform((editor: any) => {
        editor.add({
          name: FRAME_TOOL,
          description: "Run an Agnostic Harness command in this project (short answer). Example: now, pack \"task\", find name, show file:lines, help.",
          input: {
            type: "object",
            properties: { cmd: { type: "string" } },
            required: ["cmd"],
            additionalProperties: false,
          },
          options: { codemode: false },
          execute: async (input: any, context: any) => {
            if (!ownsSession(context.sessionID)) return { content: "h: this session belongs to another project location" }
            const h = path.join(paths.mainRoot, ".harness", "h.mjs")
            if (!fs.existsSync(h)) return { content: "h: no .harness in this project" }
            const argv = String(input?.cmd || "").trim().split(/\s+/).filter(Boolean).slice(0, 40)
            if (!argv.length) return { content: "h: give a command, e.g. help" }
            try {
              const r = spawnSync(process.execPath, [h, ...argv], { cwd: paths.mainRoot, encoding: "utf8", timeout: 20000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, HARNESS_QUIET: "1" } })
              const out = String(r.stdout || r.stderr || r.error?.message || "").trim()
              return { content: out.length > 6000 ? out.slice(0, 6000) + "\n[h truncated]" : (out || "(no output)") }
            } catch (e: any) { return { content: "h failed: " + String(e?.message || e) } }
          },
        })
      })
    } catch (e: any) { log("tool.register.error", { error: String(e?.message || e) }) }

    // ---------------- permission.evaluate: B3 deny (fail closed) ----------------
    try {
      await ctx.permission.hook("evaluate", (event: any) => {
        try {
          const rec = event.resources || []
          const hit = rec.some((r: any) => denyPathMatches(r)) || (event.action === "shell" && secretRequest("shell", { command: rec.join(" ") }).refuse)
          if (hit) { event.effect = "deny"; event.message = "FRAME keys-guard: keys and private ledgers are not readable by agents" }
        } catch (e: any) {
          event.effect = "deny"
          event.message = "FRAME keys-guard failed and refuses for safety: " + String(e?.message || e)
          log("guard.error", { guard: "keys-guard", place: "permission.evaluate", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "permission.evaluate", error: String(e?.message || e) }) }

    // ---------------- session.prompt: human demand intake (before the lead starts) ----------------
    try {
      await ctx.session.hook("prompt", async (event: any) => {
        try {
          const text = String(event?.prompt?.text ?? "")
          if (!text.trim()) return
          try { baselineMsg.set(String(event.sessionID), lastAssistantId(String(event.sessionID))) } catch {}
          const trimmed = text.trimStart()
          if (/^\[frame/i.test(trimmed) || trimmed.startsWith("FRAME DESK (replaces the earlier desk)")) return
          if (text.startsWith("You are a subagent spawned by another session.")) return
          const meta: any = event?.metadata || {}
          if (meta?.sessionOrigin || meta?.frame) return
          if (isFrameText(text)) return
          const par = await parentOf(event.sessionID)
          if (par.parentID) return
          const e = addRawHumanDemand(text, { sessionID: event.sessionID, messageID: event.messageID })
          if (e) log("duties.demand", { sessionID: event.sessionID, messageID: event.messageID || null, id: e.id })
        } catch (e: any) {
          log("guard.error", { guard: "duties.prompt", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "prompt", error: String(e?.message || e) }) }

    // ---------------- experimental.idle: reports, lead extraction/dispositions, end comparison ----------------
    try {
      await ctx.session.hook("experimental.idle", async (event: any) => {
        try {
          const sessionID = String(event?.sessionID || "")
          if (!sessionID) return
          const par = await parentOf(sessionID)
          const last = await lastAssistantTextSoon(sessionID)
          if (par.parentID) {
            if (last) {
              const r = addReport(sessionID, par.parentID, last)
              if (r) log("duties.report", { child: sessionID, parent: par.parentID, id: r.id })
            }
          } else if (last) {
            const added = extractLead(last, { sessionID })
            if (added.length) log("duties.lead", { sessionID, ids: added.map((e: any) => e.id), kinds: added.map((e: any) => e.kind) })
            const closed = parseDispositions(last)
            if (closed.length) log("duties.disposition", { sessionID, ids: closed.map((e: any) => e.id) })
          }
          const loose = looseFor(sessionID)
          if (!loose.length) return
          const signature = signatureOf(loose)
          if (endSig.get(sessionID) !== signature) {
            endSig.set(sessionID, signature)
            await ctx.session.synthetic({ sessionID, text: looseText(loose), metadata: { frame: { kind: "loose" } }, delivery: "steer" })
            log("duties.loose.inject", { sessionID, signature: short(signature, 16), ids: loose.map((e: any) => e.id), count: loose.length })
            return
          }
          const handed = takeOver(sessionID)
          endSig.delete(sessionID)
          log("duties.takeover", { sessionID, ids: handed.map((e: any) => e.id), count: handed.length })
        } catch (e: any) {
          log("guard.error", { guard: "duties.idle", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "experimental.idle", error: String(e?.message || e) }) }

    // ---------------- experimental.step: desk only when the top open entries changed ----------------
    try {
      await ctx.session.hook("experimental.step", (event: any) => {
        try {
          const sessionID = String(event?.sessionID || "")
          if (!sessionID) return
          const top = orderForDesk(openEntries(), 8)
          const sig = signatureOf(top)
          const prev = deskSig(sessionID)
          if (!top.length && prev == null) { setDeskSig(sessionID, sig); return }
          if (prev === sig) return
          const text = deskText(top)
          if (!Array.isArray(event.messages)) event.messages = []
          event.messages.push({ text, description: "frame desk" })
          setDeskSig(sessionID, sig)
          log("desk.push", { sessionID, sig: short(sig, 16), count: top.length, ids: top.map((e: any) => e.id), textChars: text.length })
        } catch (e: any) {
          log("guard.error", { guard: "duties.step", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "experimental.step", error: String(e?.message || e) }) }

    // ---------------- session.context: freeze + B6 ----------------
    try {
      await ctx.session.hook("context", async (event: any) => {
        // A free offer is refused for every conversation, a hand start included: the request never leaves.
        let freeMsg: string | null = null
        try { freeMsg = freeRefusal(event.model) } catch (e: any) { log("guard.error", { guard: "free-model", error: String(e?.message || e) }) }
        if (freeMsg) {
          log("b2.refuse", { sessionID: event.sessionID, guard: "free-model", model: String(event.model?.id ?? "") })
          throw new Error(`FRAME free-model: ${freeMsg}`)
        }
        try {
          sessionLoc.set(event.sessionID, dir)
          if (!ownsSession(event.sessionID)) return
          lastModel.set(event.sessionID, { model: event.model, agent: event.agent })
          const key = beginKey(event.sessionID, event.model)
          const store = loadSession(paths.beginningsDir, event.sessionID)
          const existing = store.models[key]
          const warm = Array.isArray(event.messages) && event.messages.some((m: any) => m?.role === "assistant")
          if (!existing) {
            let b6: any = null
            if (isB6Agent(event.agent) && !warm) {
              const r = smallStart({ agent: event.agent, system: event.system, tools: event.tools })
              event.system.splice(0, event.system.length, ...r.system)
              event.tools = r.tools
              b6 = r.measure
              try { appendLine(path.join(paths.frameDir, "measure.jsonl"), { t: Date.now(), kind: "b6", sessionID: event.sessionID, ...b6 }) } catch {}
              log("b6.trim", { sessionID: event.sessionID, ...b6 })
            }
            let removedOwn: string[] = []
            if (warm) removedOwn = deleteOwnTools(event.tools)
            const snap = snapshot({ system: event.system, tools: event.tools, flags: { warmLoad: warm, trimmed: !!b6 } })
            store.models[key] = snap
            saveSession(paths.beginningsDir, event.sessionID, store)
            log("freeze.snapshot", { sessionID: event.sessionID, key, warm, removedOwn, trimmed: !!b6, systemParts: snap.system.length, tools: Object.keys(snap.tools) })
            return
          }
          const rv = revalidate(existing, event.tools)
          if (!rv.ok) {
            log("freeze.unfreeze", { sessionID: event.sessionID, key, reason: rv.reason, missing: rv.missing, changed: rv.changed })
            const snap = snapshot({ system: event.system, tools: event.tools, flags: { unfrozen: true } })
            store.models[key] = snap
            saveSession(paths.beginningsDir, event.sessionID, store)
            return
          }
          const drift = restore(event, existing)
          if (drift.systemChanged || drift.toolsAdded.length || drift.toolsChanged.length) log("freeze.restore", { sessionID: event.sessionID, key, ...drift })
          else log("freeze.restore", { sessionID: event.sessionID, key, identical: true })
        } catch (e: any) {
          log("guard.error", { guard: "freeze", place: "context", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "context", error: String(e?.message || e) }) }

    // ---------------- http.request: keep the ttl the conversation began with ----------------
    try {
      await ctx.session.hook("http.request", async (event: any) => {
        try {
          const req = event.request
          if (!req || req.method !== "POST") return
          const text = await req.clone().text()
          if (!text || !text.includes("cache_control")) return
          let body: any
          try { body = JSON.parse(text) } catch { return }
          const key = beginKey(event.sessionID, event.model)
          const store = loadSession(paths.beginningsDir, event.sessionID)
          const snap = store.models[key]
          if (!snap) return
          const ccs: any[] = []
          for (const arr of [body.system, body.tools, body.messages]) {
            if (!Array.isArray(arr)) continue
            for (const item of arr) {
              if (item && typeof item === "object") {
                if (item.cache_control && typeof item.cache_control === "object") ccs.push(item.cache_control)
                if (Array.isArray(item.content)) for (const p of item.content) if (p && p.cache_control && typeof p.cache_control === "object") ccs.push(p.cache_control)
              }
            }
          }
          if (!ccs.length) return
          if (!snap.ttlSet) {
            const found = ccs.map((c) => c.ttl).find((t) => typeof t === "string")
            snap.ttl = found
            snap.ttlSet = true
            store.models[key] = snap
            saveSession(paths.beginningsDir, event.sessionID, store)
            log("ttl.frozen", { sessionID: event.sessionID, key, ttl: found ?? "default" })
            return
          }
          let changed = 0
          for (const cc of ccs) {
            if (snap.ttl === undefined) { if ("ttl" in cc) { delete cc.ttl; changed++ } }
            else if (cc.ttl !== snap.ttl) { cc.ttl = snap.ttl; changed++ }
          }
          if (changed) {
            const headers = new Headers(req.headers)
            headers.delete("content-length")
            const next = new Request(req.url, { method: req.method, headers, body: JSON.stringify(body) })
            event.request = next
            log("ttl.rewrite", { sessionID: event.sessionID, key, to: snap.ttl ?? "default", changed })
          }
        } catch (e: any) {
          log("ttl.failed", { sessionID: event.sessionID, error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "http.request", error: String(e?.message || e) }) }

    // ---------------- tool.execute.before: B2 + B3 (fail closed) ----------------
    try {
      await ctx.tool.hook("execute.before", (event: any) => {
        if (!ownsSession(event.sessionID)) return
        if (event.tool === "subagent") {
          const res: any = guardCall("claude-policy", rewriteSubagent, event.input)
          if (res.refuse) {
            log("b2.refuse", { sessionID: event.sessionID, reason: res.reason })
            throw new Error(`FRAME ${res.guard || "claude-policy"}: ${res.reason}`)
          }
          if (res.crashed) log("guard.error", { guard: "claude-policy", error: res.error })
          else if (res.changed) {
            event.input = res.input
            log("b2.rewrite", { sessionID: event.sessionID, agent: res.agent, from: res.from || "(inherited)", to: res.to })
          }
        } else if (String(event.tool).startsWith("opencode_session_create")) {
          const res: any = guardCall("claude-policy", rewriteSessionCreate, event.input)
          if (res.refuse) {
            log("b2.refuse", { sessionID: event.sessionID, tool: event.tool, guard: res.guard || "claude-policy" })
            throw new Error(`FRAME ${res.guard || "claude-policy"}: ${res.reason}`)
          }
          if (res.crashed) log("guard.error", { guard: "claude-policy", error: res.error })
          else if (res.changed) { event.input = res.input; log("b2.rewrite", { sessionID: event.sessionID, tool: event.tool, agent: res.agent, to: res.to }) }
        }
        const k: any = guardCall("keys-guard", secretRequest, event.tool, event.input)
        if (k.refuse) {
          log("b3.refuse", { sessionID: event.sessionID, tool: event.tool, guard: k.guard, crashed: !!k.crashed })
          throw new Error(`FRAME ${k.guard || "keys-guard"}: ${k.reason}`)
        }
        if (k.crashed) log("guard.error", { guard: "keys-guard", error: k.error })
      })
    } catch (e: any) { log("hook.register.error", { hook: "execute.before", error: String(e?.message || e) }) }

    // ---------------- tool.execute.after: B1 digest / slices / pointer (fail open) ----------------
    const contentToText = (content: any) => {
      if (typeof content === "string") return content
      if (Array.isArray(content)) {
        if (content.some((p: any) => p?.type !== "text")) return null
        return content.map((p: any) => String(p?.text ?? "")).join("\n")
      }
      return null
    }
    const setContent = (result: any, text: string) => {
      if (Array.isArray(result.content)) result.content = [{ type: "text", text }]
      else result.content = text
    }
    try {
      await ctx.tool.hook("execute.after", (event: any) => {
        try {
          if (!ownsSession(event.sessionID)) return
          if (event.codemode === true) return // nested Code Mode result: never touched
          if (event.status !== "completed" || !event.result) return
          const text = contentToText(event.result.content)
          if (text == null || !text.length) return
          const model = lastModel.get(event.sessionID)?.model
          // explicit requested slice: never re-digest; cap + name next range
          if (isSlice(event.tool, event.input)) {
            const cap = capSlice(event.tool, event.input, text, { max: cfg.sliceMaxTokens })
            if (cap.capped) {
              setContent(event.result, cap.text)
              event.result.metadata = { ...(event.result.metadata || {}), truncated: false, frameSliceCap: cap.next }
              log("digest.sliceCap", { sessionID: event.sessionID, tool: event.tool, origTokens: estTokens(text), keptTokens: estTokens(cap.text) })
            }
            return
          }
          if (event.tool === "read") {
            const ptrs = readPtrs.get(event.sessionID) || new Map()
            readPtrs.set(event.sessionID, ptrs)
            const rk = readKey(event.input)
            const sha = hash(text)
            const prev = ptrs.get(rk)
            if (prev && prev.sha === sha) {
              const pointer = `[frame pointer] unchanged since the earlier read in this conversation (sha256 ${short(sha, 16)}); same content is already above. Use an explicit offset/limit or: h more ${sha} 1-${text.split(/\r?\n/).length} for slices.`
              setContent(event.result, pointer)
              event.result.metadata = { ...(event.result.metadata || {}), truncated: false, framePointer: { sha } }
              log("digest.pointer", { sessionID: event.sessionID, path: event.input?.path, sha: short(sha, 16) })
              return
            }
            ptrs.set(rk, { sha, at: Date.now() })
          }
          const elig = shouldDigest({ model, tool: event.tool, codemode: false, input: event.input, text, config: cfg })
          if (!elig.digest) return
          const safeText = redact(text, loadSecrets())
          const sha = hash(safeText)
          const outPath = path.join(paths.outDir, `${sha}.txt`)
          writeAtomic(outPath, safeText)
          const dig = digest(safeText, { D: cfg.digestTokens, outPath, sha, tool: event.tool })
          setContent(event.result, dig)
          const origTokens = estTokens(text), digestTokens = estTokens(dig)
          event.result.metadata = {
            ...(event.result.metadata || {}),
            truncated: false,
            frameDigest: { sha, path: outPath, tool: event.tool, modelKind: elig.kind, origTokens, digestTokens, savedTokens: origTokens - digestTokens },
          }
          log("digest.applied", { sessionID: event.sessionID, tool: event.tool, modelKind: elig.kind, origTokens, digestTokens, savedTokens: origTokens - digestTokens, sha: short(sha, 16), path: outPath, redacted: safeText !== text })
        } catch (e: any) {
          log("guard.error", { guard: "digest", place: "execute.after", error: String(e?.message || e) })
        }
      })
    } catch (e: any) { log("hook.register.error", { hook: "execute.after", error: String(e?.message || e) }) }

    // ---------------- compaction: pointers are only valid while the first result stays in context ----------------
    try {
      await ctx.session.hook("compaction", (event: any) => {
        try { readPtrs.delete(event.sessionID); log("compaction", { sessionID: event.sessionID }) } catch {}
      })
    } catch (e: any) { log("hook.register.error", { hook: "compaction", error: String(e?.message || e) }) }

    return () => {
      log("cleanup", { location: dir })
      try { if (heartbeat) clearInterval(heartbeat) } catch {}
      try { if (lock.ok) releaseTimerLock(paths.lockFile, lock.token) } catch {}
    }
  },
})
