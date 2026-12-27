// What the warning beside the pill opens: only what is wrong, why, and what can be done about it.
// It is made of blocks, not of rows, and stands at the other end of the message box, so that nobody
// takes it for the list. While it is open nothing changes its place: what is new joins at the end,
// what is settled stays and says so.

const ui = require("@opencode/ui");
const crew = require("./crew.js");
const words = require("./words.js");
const needs = require("./needs.js");
const { TEXT, SMALL, tile } = require("./views.js");

const WIDE = 480;
const NARROW = 372;
const MOST = 5;

exports.create = function (ctx, feed, acts, views) {
    const I18n = ctx.GetService("I18n");
    const Popover = ctx.GetService("Popover");
    const Layout = ctx.GetService("Layout");
    const t = I18n.T;
    const shown = () => Popover.IsOpen("trouble") || Popover.IsOpen("trouble-narrow");
    let held = [];
    let most = [];
    const causes = {};

    const stoppable = (m) => m.state === "working" || m.state === "silent" || m.state === "human";

    /** Keeps the order one opened it with. */
    function hold(list) {
        const now = {};
        for (const n of list) now[n.key] = n;
        held = held.map((h) => (now[h.key] ? Object.assign({}, now[h.key], { over: false }) : Object.assign({}, h, { over: true })));
        const known = {};
        for (const h of held) known[h.key] = true;
        for (const n of list) if (!known[n.key]) held.push(Object.assign({}, n, { over: false }));
    }

    function dearest() {
        const mine = acts.home();
        return feed.minds().filter((m) => stoppable(m) && !(mine && m.id === mine.id)).sort((a, b) => (b.cost || 0) - (a.cost || 0)).slice(0, MOST).map((m) => m.id);
    }

    /** Why it is so, in plain words. */
    function why(n) {
        const m = n.id ? feed.mind(n.id) : null;
        if (n.key.startsWith("key-")) {
            const k = words.pay(feed.snap(), n.key.slice(4), Date.now());
            return t("why.key", { left: words.money(k.left), hour: words.money(k.rate) });
        }
        if (n.key.startsWith("silent-") && m) {
            const step = words.step(m.lastStep);
            return t("why.silent", { step: step ? t(step.key, step.args) : t("step.none") });
        }
        if (n.key.startsWith("failed-")) return n.why || t("why.failed");
        return n.why || (m && m.said) || "";
    }

    function block(view, n, i) {
        const m = n.id ? feed.mind(n.id) : null;
        if (!n.over) causes[n.key] = why(n);
        const cause = causes[n.key] || "";
        const ink = n.over ? "status-success" : n.level > 1 ? "status-danger" : "status-warning";
        const v = [n.text, cause, n.over, n.level, m ? m.state : "", views.sure(), view.dark, I18n.Locale().id].join("|");
        return view.Memo(`block-${n.key}`, v, () =>
            ui.col({ key: `block-${n.key}`, w: "full" }, [
                i > 0 ? ui.box({ w: "full", h: 1, fill: "border-weak" }) : null,
                ui.row({ w: "full", py: 12, px: 14, gap: 12, align: "stretch" }, [
                    ui.box({ w: 3, radius: 1.5, fill: ink }),
                    ui.col({ grow: 1, shrink: true, minW: 0, gap: 3 }, [
                        ui.text(n.text, { size: 14, weight: "semibold", lineHeight: 20, color: n.over ? "text-faint" : "text-chrome", tabular: true }),
                        cause ? ui.text(cause, { size: 13, lineHeight: 19, color: n.over ? "text-faint" : "text-muted", maxLines: 3, tabular: true, dir: "auto" }) : null,
                        n.over ? ui.row({ h: 30, pt: 6, align: "center" }, [ui.text(t("trouble.over"), TEXT, { color: "status-success", weight: "medium" })]) : ui.row({ gap: 6, h: 30, pt: 6, align: "center" }, [
                            ui.button({ key: `ask-${n.key}`, text: t("trouble.ask"), size: "small", variant: "contrast", onPress: () => acts.ask(n.text, cause, m) }),
                            m ? ui.button({ key: `see-${n.key}`, text: t("act.open"), size: "small", onPress: () => acts.open(m.id) }) : null,
                            m && stoppable(m) ? views.careful(`t-stop-${m.id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : null,
                            m && (m.state === "failed" || m.state === "silent") ? views.careful(`t-go-${m.id}`, t("act.continue"), t("act.continueSure"), () => acts.goOn(m), false) : null,
                        ].filter(Boolean)),
                    ].filter(Boolean)),
                ]),
            ].filter(Boolean))
        );
    }

    function spender(view, id, top, wide) {
        const m = feed.mind(id);
        if (!m) return null;
        const live = stoppable(m);
        const v = [m.cost, m.state, top, wide, views.sure() === `m-stop-${id}`, view.dark, I18n.Locale().id].join("|");
        return view.Memo(`most-${id}`, v, () => {
            const [first, second] = words.title(m);
            const share = top > 0 ? Math.max(0.03, (m.cost || 0) / top) : 0.03;
            return ui.row({ key: `most-${id}`, w: "full", h: 32, gap: 10, align: "center" }, [
                tile(words.engine(m).provider, 13, !live),
                ui.text(second ? `${first}: ${second}` : first, TEXT, { color: live ? "text-chrome" : "text-faint", truncate: true, shrink: true, minW: 0, grow: 1 }),
                wide ? ui.box({ w: 72, h: 4, radius: 2, fill: "surface-3" }, [ui.box({ w: Math.round(72 * share), h: 4, radius: 2, fill: live ? "icon-base" : "icon-weaker" })]) : null,
                ui.text(words.money(m.cost) || "\u2014", TEXT, { color: "text-muted", tabular: true, noWrap: true, w: 52, textAlign: "end" }),
                ui.row({ w: 68, justify: "end" }, [live ? views.careful(`m-stop-${id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : ui.text(t(m.state === "failed" ? "state.failed" : "trouble.quiet"), SMALL, { color: "text-faint", noWrap: true })]),
            ].filter(Boolean));
        });
    }

    function render(wide) {
        return (view) => {
            feed.tick(shown);
            feed.clock.Version();
            feed.changed.Version();
            views.turned.Version();
            hold(needs.list(words.paced(feed.snap(), Date.now()), Date.now(), t, acts.who));
            const open = held.filter((n) => !n.over);
            const bad = open.some((n) => n.level > 1);
            const calm = open.length === 0;
            const tint = calm ? "status-success-bg" : bad ? "status-danger-bg" : "status-warning-bg";
            const rows = most.map((id) => feed.mind(id)).filter(Boolean);
            const top = rows.reduce((a, m) => Math.max(a, m.cost || 0), 0);
            const paused = acts.paused();
            const crowd = acts.others().length;
            return ui.col({ key: "harness-trouble", w: wide ? WIDE : NARROW, radius: 12, fill: "bg-base", shadow: "floating" }, [
                ui.row({ w: "full", h: 48, px: 14, gap: 10, align: "center", fill: tint, corners: [12, 12, 0, 0] }, [
                    ui.icon(calm ? "circle-check" : "warning", { size: 18, color: calm ? "status-success" : bad ? "status-danger-strong" : "status-warning" }),
                    ui.text(calm ? t("trouble.none") : t("trouble.title", { count: open.length }), { size: 15, weight: "semibold", lineHeight: 20, color: "text-chrome" }),
                ]),
                held.length > 0
                    ? ui.col({ w: "full", maxH: views.room(340, 340), scrollY: true }, held.map((n, i) => block(view, n, i)))
                    : ui.text(t("trouble.calm"), { size: 13, lineHeight: 19, color: "text-muted", w: "full", wrap: true, px: 14, py: 12 }),
                rows.length > 0
                    ? ui.col({ w: "full", px: 14, pt: 12, pb: 8 }, [
                        ui.box({ w: "full", h: 1, fill: "border-weak", mb: 10 }),
                        ui.text(t("trouble.most"), SMALL, { color: "text-faint", pb: 2 }),
                        ...most.map((id) => spender(view, id, top, wide)).filter(Boolean),
                    ])
                    : null,
                crowd > 0 || paused > 0
                    ? ui.row({ w: "full", px: 14, py: 10, gap: 12, align: "center", fill: "surface-1", corners: [0, 0, 12, 12] }, [
                        ui.text(paused > 0 ? t("trouble.paused", { count: paused }) : t("trouble.pauseWhat"), SMALL, { color: "text-muted", grow: 1, shrink: true, minW: 0 }),
                        paused > 0
                            ? ui.button({ key: "trouble-resume", text: t("trouble.resume"), size: "normal", onPress: () => acts.resumeAll() })
                            : views.careful("pause", t("trouble.pause"), t("trouble.pauseSure", { count: crowd }), () => acts.pauseAll(), true, "normal"),
                    ])
                    : null,
            ].filter(Boolean));
        };
    }

    ctx.AddPopover({ id: "trouble", width: WIDE, render: render(true) });
    ctx.AddPopover({ id: "trouble-narrow", width: NARROW, render: render(false) });

    return {
        shown,
        toggle(anchor) {
            if (shown()) {
                Popover.Close();
                return;
            }
            views.reset();
            held = [];
            most = dearest();
            Popover.Open({ id: Layout.Narrow() ? "trouble-narrow" : "trouble", anchorKey: anchor, triggerKey: "harness-need", side: "top", align: "end", gap: 8 });
        },
    };
};