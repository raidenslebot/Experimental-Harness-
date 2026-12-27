// The line above the message box: how many are at work, what this hour cost, what is left. Its mark
// is the crew itself, a dot for each mind, lit in the moment in which that mind really did
// something. Pressed, it opens the list. Beside it stands whether something is wrong, with a view of its own.

const ui = require("@opencode/ui");
const coil = require("./coil.js");
const crew = require("./crew.js");
const words = require("./words.js");
const needs = require("./needs.js");
const { TEXT } = require("./views.js");

const MARK = 18;

exports.create = function (ctx, feed, acts, list, trouble) {
    const I18n = ctx.GetService("I18n");
    const Layout = ctx.GetService("Layout");
    const t = I18n.T;

    // The app's own capsule: 32 high, 10 in, 6 between, corners of 8, filled as the message box.
    const chip = (view, props, children) =>
        ui.row(Object.assign({ role: "button", focusable: true, h: 32, pl: 8, pr: 10, gap: 6, align: "center", radius: 8, fill: view.dark ? "surface-1" : "bg-base", shadow: "raised", hover: "surface-hover", press: "surface-press" }, props), children);

    function money(snap, wide) {
        const pay = snap && snap.money;
        if (!pay) return [];
        const hour = ["claude", "deepseek"].reduce((sum, key) => sum + ((words.pay(snap, key, Date.now()) || {}).spent || 0), 0);
        const out = [ui.text(t("pill.hour", { money: words.money(hour) }), TEXT, { color: "text-faint", tabular: true, noWrap: true })];
        if (wide) {
            for (const key of ["claude", "deepseek"]) {
                const k = pay[key];
                if (k && typeof k.left === "number") out.push(ui.text(`${t(`money.${key}`)} ${t("pill.left", { money: words.money(k.left) })}`, TEXT, { color: "text-faint", tabular: true, noWrap: true }));
            }
        }
        const five = wide ? words.plan(snap, "chatgpt", Date.now()) : null;
        if (five && five.windows[0].used !== null) out.push(ui.text(t("pill.plan", { percent: words.percent(five.windows[0].used) }), TEXT, { color: "text-faint", tabular: true, noWrap: true }));
        return out;
    }

    return function (view, props) {
        if (!props.sessionId) return null;
        const snap = feed.snap();
        const minds = feed.minds();
        const c = crew.counts(minds);
        const now = Date.now();
        const urgent = needs.list(words.paced(snap, Date.now()), now, t, acts.who);
        const mine = acts.home();
        const away = mine !== null && mine.id !== props.sessionId;
        // What needs the human comes before the money when both want the room.
        const wide = urgent.length === 0 && !away && !Layout.Narrow();
        const dots = crew.dots(minds.filter((m) => m.state !== "done"), 30, feed.fresh());
        const shown = list.shown();
        const wrong = trouble.shown();
        const pay = snap && snap.money;
        const v = [dots.map((d) => d.state.charAt(0) + (d.fresh ? "!" : "")).join(""), c.busy, feed.from(), pay ? JSON.stringify([pay.claude, pay.deepseek, pay.chatgpt]) : "", urgent.map((n) => n.text).slice(0, 1).join(), urgent.length, away, shown, wrong, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo(`pill-${props.sessionId}`, v, () => {
            const label = feed.from() === "loading" ? t("pill.loading") : c.busy > 0 ? null : t("pill.idle");
            const row = [
                chip(view, { key: "harness-pill", label: t("pill.label"), selected: shown, onPress: () => list.toggle("harness-pill") }, [
                    ui.canvas({ w: MARK, h: MARK, viewBox: [MARK, MARK], shapes: coil.crew(MARK, dots) }),
                    label
                        ? ui.text(label, TEXT, { color: "text-chrome", noWrap: true })
                        : ui.row({ align: "center", gap: 0 }, [ui.metric({ value: c.busy, text: String(c.busy), size: 13, lineHeight: 16, tracking: -0.04, color: "text-chrome" }), ui.text(t("pill.busy", { count: c.busy }).replace(String(c.busy), ""), TEXT, { color: "text-chrome", noWrap: true })]),
                    ...money(snap, wide).flatMap((node) => [ui.box({ w: 1, h: 12, mx: 3, fill: "border-base" }), node]),
                ]),
            ];
            const n = urgent[0];
            row.push(
                chip(view, { key: "harness-need", label: n ? n.text : t("trouble.none"), selected: wrong, shrink: true, minW: 0, onPress: () => trouble.toggle("harness-end") }, [
                    ui.icon(n ? "warning" : "circle-check", { size: 15, color: !n ? "icon-weaker" : n.level > 1 ? "status-danger" : "status-warning" }),
                    ui.text(n ? n.text : t("trouble.well"), TEXT, { color: n ? "text-chrome" : "text-faint", truncate: true, shrink: true, minW: 0, tabular: true }),
                    urgent.length > 1 ? ui.text(t("need.more", { count: urgent.length - 1 }), TEXT, { color: "text-faint", noWrap: true }) : null,
                ].filter(Boolean))
            );
            if (away) {
                row.unshift(
                    chip(view, { key: "harness-back", label: t("pill.back"), onPress: () => acts.back() }, [ui.icon("arrow-left", { size: 14, color: "icon-weak" }), ui.text(t("pill.back"), TEXT, { color: "text-chrome", noWrap: true })])
                );
            }
            // Where the warning opens: the end of the message box, which no figure in the pills can push.
            row.push(ui.spacer({ minW: 0 }), ui.box({ key: "harness-end", w: 1, h: 32 }));
            return ui.row({ key: "harness-line", w: "full", gap: 6, pb: 8, align: "center" }, row);
        });
    };
};