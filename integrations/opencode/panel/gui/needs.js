// What needs the human, the most urgent first, each with the mind it is about. Pure.

const crew = require("./crew.js");
const words = require("./words.js");

const HOUR = 3600000;

/** The first sentence of what somebody said: the cause in their own words. */
function cause(said) {
    const s = words.trim(said);
    const end = /^.{12,150}?[.!?](\s|$)/.exec(s);
    return end ? end[0].trim() : s.length > 150 ? `${s.slice(0, 149)}\u2026` : s;
}

/** `{ key, level, id, text, why }`; `t` is the catalog, `who` names a mind. */
exports.list = function (snap, now, t, who) {
    if (!snap) return [];
    const out = [];
    for (const m of snap.minds) {
        const age = now - crew.time(m.lastAt);
        if (m.state === "human") out.push({ key: `human-${m.id}`, level: 3, id: m.id, text: `${who(m)}: ${t("state.human")}`, at: age });
        else if (m.state === "failed" && age < HOUR) out.push({ key: `failed-${m.id}`, level: 2, id: m.id, text: t("need.failed", { who: who(m) }), why: cause(m.said), at: age });
        else if (m.state === "silent") out.push({ key: `silent-${m.id}`, level: 1, id: m.id, text: t("need.silent", { who: who(m), time: words.span(age) }), why: cause(m.said), at: age });
    }
    const pay = snap.money;
    if (pay) {
        for (const key of ["claude", "deepseek"]) {
            const k = pay[key];
            const time = k ? words.lasts(k.left, k.hour) : null;
            if (time !== null && time < 2 * HOUR) out.push({ key: `key-${key}`, level: time < HOUR / 2 ? 3 : 2, id: null, text: t("need.key", { key: t(`money.${key}`), time: words.span(time) }), at: 0 });
        }
    }
    // What the server part found beyond this: a live version left behind, a claim without its proof.
    const told = {};
    for (const n of out) if (n.id) told[n.id] = true;
    for (const a of snap.attention || []) {
        if ((a.mind && told[a.mind]) || /balance|hours? left|\bleft\b/i.test(a.text)) continue;
        out.push({ key: `told-${a.text}`, level: a.level === "high" ? 2 : 1, id: a.mind || null, text: a.text, at: 0 });
    }
    return out.sort((a, b) => b.level - a.level || b.at - a.at);
};