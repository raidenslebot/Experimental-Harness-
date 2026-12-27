// Plain words and figures. Pure; every sentence itself stands in locales/en.json.

const trim = (s) => String(s || "").replace(/\s+/g, " ").trim();
const base = (p) => {
    const parts = trim(p).replace(/^["']|["']$/g, "").split(/[\\/]/).filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : "";
};

// What a command is for, from the command itself. The first match counts, the most telling first.
const COMMANDS = [
    [/wait\.mjs|^\s*(start-sleep|sleep)\b/i, "waits"],
    [/--test\b|\b(npm|pnpm|bun|yarn)\s+(run\s+)?test|\bpytest\b|\b(cargo|go|dotnet)\s+test\b|\.test\.[cm]?js|run_sandbox/i, "tests"],
    [/\bgit\b[^|;]*\bpush\b/i, "pushes"],
    [/\bgit\b[^|;]*\bcommit\b/i, "commits"],
    [/\b(cargo|dotnet|go|npm run|pnpm|bun run)\s+build\b|\bmsbuild\b|\btsc\b|\besbuild\b/i, "builds"],
    [/invoke-(webrequest|restmethod)|\bcurl\b|\bwget\b/i, "asks"],
    [/\bgit\b/i, "history"],
    [/\b(python|node|deno|bun|pwsh|powershell)\b/i, "script"],
    [/get-content|select-string|get-childitem|\b(ls|dir|cat|type|rg|grep|findstr|head|tail)\b|test-path|get-item/i, "reads"],
];

/**
 * The last real step as `{ key, args }` for the catalog. The feed writes it as "<verb phrase>: <detail>";
 * a command is named by what it is for, not by its text.
 */
function step(text) {
    const s = trim(text);
    if (s === "") return null;
    let m = /^runs? (?:a command|code)\b:?\s*(.*)$/i.exec(s);
    if (m) {
        for (const [test, key] of COMMANDS) if (test.test(m[1])) return { key: `step.${key}`, args: {} };
        return { key: "step.command", args: {} };
    }
    m = /^reads?\s+(.+)$/i.exec(s);
    if (m) return { key: "step.read", args: { what: base(m[1]) } };
    m = /^(?:changes|writes|edits)\s+(.+)$/i.exec(s);
    if (m) return /^(a|the) file$/i.test(m[1]) ? { key: "step.changesFile", args: {} } : { key: "step.changes", args: { what: base(m[1]) } };
    m = /^searches the web:?\s*(.*)$/i.exec(s);
    if (m) return { key: "step.web", args: {} };
    if (/^searches\b/i.test(s)) return { key: "step.searches", args: {} };
    m = /^starts helper\s+([^:]+):?\s*(.*)$/i.exec(s);
    if (m) return { key: "step.starts", args: { what: trim(m[2]) || trim(m[1]) } };
    m = /^opens\s+(?:https?:\/\/)?([^/\s]+)/i.exec(s);
    if (m) return { key: "step.opens", args: { what: m[1] } };
    m = /^loads skill\s+(.+)$/i.exec(s);
    if (m) return { key: "step.skill", args: { what: trim(m[1]) } };
    if (/^asks the human/i.test(s)) return { key: "step.human", args: {} };
    return { key: "step.other", args: { what: s.length > 60 ? `${s.slice(0, 59)}\u2026` : s } };
}

/** "12s", "4m", "2h 05m", "3d": a length of time as the app writes it, one unit where one is enough. */
function span(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return h < 10 ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${h}h`;
    return `${Math.floor(h / 24)}d`;
}

/** Dollars: cents while cents matter. */
function money(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    const a = Math.abs(v);
    if (a > 0 && a < 0.01) return "<$0.01";
    return `${v < 0 ? "-" : ""}$${a >= 100 ? Math.round(a) : a.toFixed(2)}`;
}

/** How long `left` lasts at `rate` an hour, in milliseconds; null when it can't be said. */
const lasts = (left, rate) => (typeof left === "number" && typeof rate === "number" && rate > 0.005 ? (Math.max(0, left) / rate) * 3600000 : null);

const NAMES = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", deepseek: "DeepSeek", flash: "Flash", pro: "Pro", gpt: "GPT", grok: "Grok" };
/** "anthropic/claude-opus-5-6" reads "Opus 5.6". */
function model(id) {
    if (!id) return null;
    const parts = String(id).split("/").pop().split("-").filter((p) => p !== "claude");
    const out = [];
    for (const p of parts) {
        if (/^\d+$/.test(p) && out.length > 0 && /^[\d.]+$/.test(out[out.length - 1])) out[out.length - 1] += `.${p}`;
        else out.push(NAMES[p] || (/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)));
    }
    return out.join(" ");
}

/**
 * How a mind is called in a row, `[strong, quiet]`: who leads a project by name and project, everybody
 * else by name and task, a helper without a name by its task alone.
 */
function title(m) {
    const name = m.name ? trim(m.name).replace(/,?\s*tier\s*[\d.]+$/i, "") : "";
    const t = String(m.tier);
    if (t === "1" || t === "1.5") return name ? [name, m.project || m.task] : [m.project || m.task || "", m.project ? m.task : null];
    return name ? [name, m.task] : [m.task || "\u2026", null];
}

/** The tag before a name: what somebody is here. */
function role(m) {
    const t = String(m.tier);
    if (t === "1") return "role.tier1";
    if (t === "1.5") return "role.tier15";
    if (t === "0.5") return "role.caterer";
    if (t === "teacher") return "role.teacher";
    if (t === "artist") return "role.artist";
    if (t === "2") return "role.manager";
    return m.agent === "scout" ? "role.scout" : "role.worker";
}

module.exports = { step, span, money, lasts, model, role, title, trim, base };