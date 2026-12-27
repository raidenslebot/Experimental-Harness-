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

const FILE = /[\w-][\w.-]*\.(?:md|mjs|cjs|js|ts|tsx|py|cs|xml|jsonc?|toml|txt|log|rs|ps1|html|css|wgsl|png)\b/i;

/**
 * The last real step as `{ key, args }` for the catalog. The feed writes it as "<verb phrase>: <detail>";
 * a command is named by what it is for, not by its text.
 */
function step(text) {
    const s = trim(text);
    if (s === "") return null;
    let m = /^runs? (?:a command|code)\b:?\s*(.*)$/i.exec(s);
    if (m) {
        const file = FILE.exec(m[1]);
        for (const [test, key] of COMMANDS) {
            if (!test.test(m[1])) continue;
            // The file it is about says more than the kind of command.
            return file && /^(tests|script|reads)$/.test(key) ? { key: `step.${key}What`, args: { what: file[0] } } : { key: `step.${key}`, args: {}, plain: key !== "waits" };
        }
        return file ? { key: "step.commandWhat", args: { what: file[0] } } : { key: "step.command", args: {}, plain: true };
    }
    m = /^reads?\s+(.+)$/i.exec(s);
    if (m) return { key: "step.read", args: { what: base(m[1]) } };
    m = /^(?:changes|writes|edits)\s+(.+)$/i.exec(s);
    if (m) return /^(a|the) file$/i.test(m[1]) ? { key: "step.changesFile", args: {}, plain: true } : { key: "step.changes", args: { what: base(m[1]) } };
    m = /^searches the web:?\s*(.*)$/i.exec(s);
    if (m) return { key: "step.web", args: {} };
    if (/^searches\b/i.test(s)) return { key: "step.searches", args: {}, plain: true };
    m = /^starts helper\s*([^:]*):?\s*(.*)$/i.exec(s);
    if (m && trim(m[1] + m[2]) === "") return { key: "step.startsOne", args: {} };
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

/** The last line says in plain words what came out; a raw command or an empty title has no line. */
function outcome(r) {
    if (!r || typeof r.title !== "string") return null;
    const s = trim(r.title);
    if (s === "") return null;
    if (/[A-Za-z]:[\\/]/.test(s) || /\$\s*env:/i.test(s)) return null;
    if (/^(?:cd|node|npm|pnpm|yarn|pytest|git|python|pwsh|powershell|bash|sh|echo|curl|wget|set-location|start-process|invoke-|run_sandbox)/i.test(s)) return null;
    return s;
}

/** The first sentence of what somebody said, without its marks; null when it says too little. */
function sentence(said) {
    const s = trim(said).replace(/[*`#>_]+/g, "").trim();
    const first = s.split(/(?<=[.!?:])\s/).find((p) => p.length >= 18);
    return first && !/[A-Za-z]:[\\/]/.test(first) ? first : null;
}

/** Who runs a mind: `{ provider: "claude" | "deepseek" | null, name: "Claude Opus 5.6" }`. */
function engine(m) {
    const id = String(m.model || "");
    const name = model(id);
    if (!name) return { provider: null, name: null };
    if (/claude|anthropic/i.test(id)) return { provider: "claude", name: `Claude ${name}` };
    if (/deepseek/i.test(id)) return { provider: "deepseek", name: /^deepseek/i.test(name) ? name : `DeepSeek ${name}` };
    if (/openai|gpt|codex/i.test(id)) return { provider: "chatgpt", name: /gpt/i.test(name) ? name : `GPT ${name}` };
    if (/grok|xai/i.test(id)) return { provider: "grok", name: /grok/i.test(name) ? name : `Grok ${name}` };
    return { provider: null, name };
}

/**
 * The money of each key with the speed it leaves at now, on which every forecast rests:
 * `{ spent, rate, left, note }`, dollars and dollars an hour.
 */
function pay(snap, key, now) {
    const k = snap && snap.money && snap.money[key];
    if (!k) return null;
    const real = (snap.money.byProvider || []).find((p) => p.provider === key);
    if (real) return { spent: real.hour, rate: k.hour, left: k.left, note: k.note };
    // An older feed knows only the last hour; its course tells the last half of it.
    const since = Math.floor((now - 1200000) / 600000) * 600000;
    const late = (snap.money.course || []).filter((c) => Date.parse(c.t) >= since);
    const sum = late.reduce((a, c) => a + (c[key] || 0), 0);
    return { spent: k.hour, rate: late.length > 0 ? (sum * 3600000) / (now - since) : k.hour, left: k.left, note: k.note };
}

/** The same snapshot with `hour` as the present speed, for whoever forecasts from it. */
function paced(snap, now) {
    if (!snap || !snap.money || snap.money.byProvider) return snap;
    const money = Object.assign({}, snap.money);
    for (const key of ["claude", "deepseek"]) if (money[key]) money[key] = Object.assign({}, money[key], { hour: pay(snap, key, now).rate });
    return Object.assign({}, snap, { money });
}

/** Providers paid as a plan: what is used is a share of its windows, never dollars. */
const PLANS = ["chatgpt", "grok"];

/**
 * A plan's two windows as `{ name, used, speed, resets }`: percent, percent an hour now, milliseconds
 * until it starts anew; `null` where nobody has read it, with the reason in `note`.
 */
function plan(snap, key, now) {
    const k = snap && snap.money && snap.money[key];
    const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);
    const one = (name) => {
        const w = (k && k[name]) || {};
        return { name, used: num(w.usedPercent), speed: num(w.perHour), resets: w.resetsAt ? Math.max(0, Date.parse(w.resetsAt) - now) : null };
    };
    const windows = [one("fiveHour"), one("week")];
    return { note: (k && k.note) || null, known: windows.some((w) => w.used !== null), windows };
}

/** A share of a plan, as fine as it has to be: "34%", "5.2%", "0.03%". */
function percent(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    if (v > 0 && v < 0.01) return "<0.01%";
    return `${v >= 10 ? Math.round(v) : v >= 1 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100}%`;
}

/** A test run in words: `{ what, more }` names what was tested, from the command. */
function tested(command) {
    const files = String(command || "").match(/[\w-][\w.-]*\.(?:test|spec)\.\w+|test_\w+\.py|[\w-]+\.(?:mjs|js|ts|py)\b/g) || [];
    const names = files.map((f) => f.replace(/\.(test|spec)?\.?(mjs|js|ts|py)$/, "").replace(/[-_.]+/g, " ").trim()).filter((f, i, all) => f && all.indexOf(f) === i);
    return names.length > 0 ? { what: names[0], more: names.length - 1 } : null;
}

/** The tag of a row: the tier itself; teacher, artist and caterer by what they are. */
function role(m) {
    const t = /^(artist|teacher)$/.test(m.role || "") ? m.role : String(m.tier);
    return { 1: "role.tier1", 1.5: "role.tier15", 0.5: "role.caterer", 2: "role.tier2", teacher: "role.teacher", artist: "role.artist" }[t] || "role.tier3";
}

const count = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : String(n));

module.exports = { step, span, money, lasts, model, engine, pay, plan, percent, PLANS, paced, tested, role, title, count, trim, base, outcome, sentence };
