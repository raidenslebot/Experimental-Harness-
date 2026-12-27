// What needs the human, the most urgent first, each with the mind it is about and how to solve it. Pure.

const words = require("./words.js");

const HOUR = 3600000;

/** The first sentence of what somebody said: the cause in their own words. */
function cause(said) {
    const s = words.trim(said);
    const end = /^.{12,150}?[.!?](\s|$)/.exec(s);
    return end ? end[0].trim() : s.length > 150 ? `${s.slice(0, 149)}\u2026` : s;
}

const providerOf = (m) => m.provider || (/claude/i.test(m.model || "") ? "claude" : /deepseek/i.test(m.model || "") ? "deepseek" : null);

/** Who spent most of one key in the last 5 minutes: up to `max` minds with a positive sum. */
exports.spenders = function (snap, key, max = 5) {
    if (!snap) return [];
    return snap.minds
        .filter((m) => providerOf(m) === key && typeof m.spent5 === "number" && m.spent5 > 0)
        .sort((a, b) => b.spent5 - a.spent5 || b.lastAt.localeCompare(a.lastAt))
        .slice(0, max);
};

/** The working helpers of one key (tier 1 and led tier 1 are never paused). */
exports.helpers = function (snap, key) {
    if (!snap) return [];
    return snap.minds.filter((m) => providerOf(m) === key && m.state === "working" && String(m.tier) !== "1" && String(m.tier) !== "1.5");
};

/** `{ key, kind, level, id, mind, keyName, text, why }`; `t` is the catalog, `who` names a mind. */
exports.list = function (snap, now, t, who) {
    if (!snap) return [];
    const out = [];
    const seenKey = {};
    const seenTold = {};
    for (const m of snap.minds) {
        const age = now - Date.parse(m.lastAt || 0) || 0;
        if (m.state === "human") {
            out.push({ key: `human-${m.id}`, kind: "human", level: 3, id: m.id, mind: m, text: `${who(m)}: ${t("state.human")}`, why: cause(m.said) });
        } else if (m.state === "failed" && age < HOUR) {
            out.push({ key: `failed-${m.id}`, kind: "failed", level: 2, id: m.id, mind: m, text: t("need.failed", { who: who(m) }), why: cause(m.error || m.said) });
        } else if (m.state === "silent") {
            out.push({ key: `silent-${m.id}`, kind: "silent", level: 1, id: m.id, mind: m, text: t("need.silent", { who: who(m), time: words.span(age) }), why: cause(m.said), at: age });
        }
    }
    const pay = snap.money;
    if (pay) {
        for (const name of ["claude", "deepseek"]) {
            const k = pay[name];
            const time = k ? words.lasts(k.left, k.hour) : null;
            if (time !== null && time < 2 * HOUR && !seenKey[name]) {
                seenKey[name] = true;
                out.push({
                    key: `key-${name}`,
                    kind: "key",
                    level: time < HOUR / 2 ? 3 : 2,
                    id: null,
                    mind: null,
                    keyName: name,
                    time,
                    text: t("need.key", { key: t(`money.${name}`), time: words.span(time) }),
                });
            }
        }
    }
    // What the server part found beyond this: a live version left behind, a claim without its proof.
    const told = {};
    for (const n of out) if (n.id) told[n.id] = true;
    for (const a of snap.attention || []) {
        if ((a.mind && told[a.mind]) || /balance|hours? left|\bleft\b|empty in/i.test(a.text)) continue;
        const text = words.trim(a.text);
        if (seenTold[text]) continue;
        seenTold[text] = true;
        out.push({ key: `told-${text}`, kind: "told", level: a.level === "high" ? 2 : 1, id: a.mind || null, mind: null, text: a.text, why: null });
    }
    return out.sort((a, b) => b.level - a.level || (b.at || 0) - (a.at || 0));
};
