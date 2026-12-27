// What the line above the message box opens: the crew as it stands, over the chat, for as long as
// one looks: who works for whom, and what is finished. What is wrong has its own view (trouble.js).

const ui = require("@opencode/ui");
const coil = require("./coil.js");
const crew = require("./crew.js");
const words = require("./words.js");
const { TEXT, SMALL } = require("./views.js");

const WIDE = 640;
const NARROW = 372;

exports.create = function (ctx, feed, acts, views) {
    const I18n = ctx.GetService("I18n");
    const Popover = ctx.GetService("Popover");
    const Layout = ctx.GetService("Layout");
    const Sessions = ctx.GetService("Sessions");
    const t = I18n.T;
    const id = () => (Layout.Narrow() ? "crew-narrow" : "crew");
    const shown = () => Popover.IsOpen("crew") || Popover.IsOpen("crew-narrow");

    /** One key: what it cost this hour, what is left, how long that lasts. */
    function key(name, k) {
        const time = words.lasts(k.left, k.hour);
        const cell = (text, props) => ui.text(text, SMALL, Object.assign({ tabular: true, noWrap: true, textAlign: "end", color: "text-faint" }, props));
        const known = typeof k.left === "number";
        const soon = time !== null && time < 7200000;
        return ui.row({ key: name, align: "center", gap: 12 }, [
            ui.text(t(`money.${name}`), SMALL, { color: "text-chrome", w: 58 }),
            cell(t("pill.hour", { money: words.money(k.hour) || "\u2014" }), { w: 96 }),
            known ? cell(t("head.left", { money: words.money(k.left) }), { w: 78, color: "text-chrome" }) : cell(t("head.unknown"), { w: 172, help: k.note || undefined }),
            known ? cell(time !== null ? t("head.lasts", { time: words.span(time) }) : "", { w: 82, color: soon ? "status-danger" : "text-faint" }) : null,
        ].filter(Boolean));
    }

    function head(view, wide) {
        const snap = feed.snap();
        const minds = feed.minds();
        const c = crew.counts(minds);
        const size = 44;
        const pay = snap && snap.money;
        const dots = crew.dots(minds, 90, feed.fresh());
        const v = [dots.map((d) => d.state.charAt(0) + (d.fresh ? "!" : "")).join(""), pay ? JSON.stringify([pay.claude, pay.deepseek]) : "", wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo("crew-head", v, () =>
            ui.row({ w: "full", align: "center", gap: 12, pt: 8, pb: 12, pl: 8, pr: 8, wrap: !wide }, [
                ui.canvas({ w: size, h: size, viewBox: [size, size], shapes: coil.crew(size, dots) }),
                ui.col({ gap: 2, shrink: true, minW: 0 }, [
                    ui.text(c.busy > 0 ? t("pill.busy", { count: c.busy }) : t("pill.idle"), { size: 15, weight: "semibold", lineHeight: 20, color: "text-chrome", noWrap: true }),
                    ui.text(c.total > c.busy ? t("head.finished", { count: c.total - c.busy }) : t("head.none"), SMALL, { color: "text-faint", noWrap: true }),
                ]),
                ui.spacer(),
                pay ? ui.col({ gap: 4 }, [key("claude", pay.claude || {}), key("deepseek", pay.deepseek || {})]) : null,
            ].filter(Boolean))
        );
    }

    /** The last thing that came out, and the way on to the whole picture. */
    function foot(view) {
        const last = ((feed.snap() || {}).results || [])[0];
        const age = last ? words.span(Date.now() - crew.time(last.at)) : "";
        return view.Memo("crew-foot", `${last ? last.title + last.at : ""}${age}${view.dark}${I18n.Locale().id}`, () =>
            ui.row({ w: "full", h: 32, px: 8, gap: 8, align: "center", mt: 4 }, [
                last ? ui.box({ w: 5, h: 5, radius: 2.5, fill: last.ok === false ? "status-danger" : last.ok ? "status-success" : "icon-weaker" }) : null,
                last ? ui.text(t(`made.${last.kind}`, { what: last.title }), SMALL, { color: "text-muted", truncate: true, shrink: true, minW: 0 }) : null,
                last ? ui.text(`${last.by}  \u00b7  ${age}`, SMALL, { color: "text-faint", noWrap: true, tabular: true }) : null,
            ].filter(Boolean))
        );
    }

    function empty(from) {
        const words = from === "loading" ? [t("load.title"), null] : [t("none.title"), t("none.text")];
        return ui.col({ w: "full", py: 28, gap: 4, align: "center" }, [
            from === "loading" ? ui.shimmer(words[0], TEXT) : ui.text(words[0], TEXT, { color: "text-chrome" }),
            words[1] ? ui.text(words[1], SMALL, { color: "text-faint" }) : null,
        ].filter(Boolean));
    }

    function render(wide) {
        return (view) => {
            feed.tick(shown);
            feed.clock.Version();
            feed.changed.Version();
            views.turned.Version();
            const here = Sessions.Routed();
            const none = feed.minds().length === 0;
            return ui.col({ key: "harness-list", w: wide ? WIDE : NARROW, pad: 4, radius: 10, fill: "surface-1", shadow: "floating" }, [
                none ? null : head(view, wide),
                feed.from() === "own" && !none
                    ? ui.col({ px: 8, pb: 8, gap: 2 }, [ui.text(t("off.title"), SMALL, { color: "status-warning" }), ui.text(t("off.text"), SMALL, { color: "text-faint" })])
                    : null,
                none ? empty(feed.from()) : ui.frame({ key: "harness-rows", direction: "col", role: "list", focusGroup: true, w: "full", maxH: 420, scrollY: true, pb: 4 }, views.rows(view, wide, { sessionId: here ? here.id : "" })),
                none || !(feed.snap().results || []).length ? null : foot(view),
            ].filter(Boolean));
        };
    }

    ctx.AddPopover({ id: "crew", width: WIDE, render: render(true) });
    ctx.AddPopover({ id: "crew-narrow", width: NARROW, render: render(false) });

    return {
        shown,
        toggle(anchor, mind) {
            if (shown() && !mind) {
                Popover.Close();
                return;
            }
            views.reset();
            if (mind) views.show(mind);
            Popover.Open({ id: id(), anchorKey: anchor, triggerKey: anchor, side: "top", align: "start", gap: 8 });
        },
    };
};