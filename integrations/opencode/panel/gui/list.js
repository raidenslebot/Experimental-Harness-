// What the line above the message box opens: the crew as it stands, over the chat, for as long as
// one looks: who works for whom, and what is finished. What is wrong has its own view (trouble.js).

const ui = require("@opencode/ui");
const coil = require("./coil.js");
const crew = require("./crew.js");
const words = require("./words.js");
const { TEXT, SMALL, tile } = require("./views.js");

const WIDE = 700;
const NARROW = 372;

exports.create = function (ctx, feed, acts, views) {
    const I18n = ctx.GetService("I18n");
    const Popover = ctx.GetService("Popover");
    const Layout = ctx.GetService("Layout");
    const Sessions = ctx.GetService("Sessions");
    const t = I18n.T;
    const id = () => (Layout.Narrow() ? "crew-narrow" : "crew");
    const shown = () => Popover.IsOpen("crew") || Popover.IsOpen("crew-narrow");

    /** One key: who runs on it, how fast money leaves now, what is left, how long that lasts at this speed. */
    function key(name, k, busy, wide) {
        const known = typeof k.left === "number";
        const time = words.lasts(k.left, k.rate);
        const cell = (text, props) => ui.text(text, SMALL, Object.assign({ tabular: true, noWrap: true, textAlign: "end", color: "text-faint" }, props));
        return ui.row({ key: name, w: "full", align: "center", gap: wide ? 12 : 8, h: 20 }, [
            tile(name, 15),
            ui.text(t(`money.${name}`), TEXT, { color: "text-chrome", weight: "medium", w: 64 }),
            wide ? ui.text(t("head.busy", { count: busy }), SMALL, { color: "text-muted", w: 84, tabular: true }) : null,
            ui.spacer(),
            cell(k.rate > 0.005 ? t(wide ? "head.now" : "head.nowShort", { money: words.money(k.rate) }) : t("head.rest"), { help: t("pill.hour", { money: words.money(k.spent) || "\u2014" }) }),
            known ? cell(t("head.left", { money: words.money(k.left) }), { w: 76, color: "text-chrome" }) : cell(t("head.unknown"), { help: k.note || undefined }),
            known ? cell(time !== null ? t("head.lasts", { time: words.span(time) }) : "", { w: wide ? 84 : 76, color: time !== null && time < 7200000 ? "status-danger" : "text-faint" }) : null,
        ].filter(Boolean));
    }

    function head(view, wide) {
        const snap = feed.snap();
        const minds = feed.minds();
        const now = Date.now();
        const c = crew.counts(minds);
        const busy = { claude: 0, deepseek: 0 };
        for (const m of minds) if (crew.ACTIVE[m.state]) busy[words.engine(m).provider]++;
        const keys = { claude: words.pay(snap, "claude", now), deepseek: words.pay(snap, "deepseek", now) };
        const sums = crew.tiers(minds);
        const dots = crew.dots(minds.filter((m) => m.state !== "done"), 40, feed.fresh());
        const counted = minds.some((m) => m.output);
        const shown = (k) => (k ? [words.money(k.rate), words.money(k.left), Math.floor((words.lasts(k.left, k.rate) || 0) / 60000)].join() : "");
        const v = [dots.map((d) => d.state.charAt(0) + (d.fresh ? "!" : "")).join(""), shown(keys.claude), shown(keys.deepseek), sums.map((s) => `${s.busy}:${words.money(s.cost)}`).join(), counted, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo("crew-head", v, () => {
            const size = 40;
            const people = ui.row({ align: "center", gap: 10 }, [
                ui.canvas({ w: size, h: size, viewBox: [size, size], shapes: coil.crew(size, dots) }),
                ui.text(c.busy > 0 ? t("pill.busy", { count: c.busy }) : t("pill.idle"), { size: 15, weight: "semibold", lineHeight: 20, color: "text-chrome", noWrap: true }),
            ]);
            const money = ui.col(wide ? { grow: 1, shrink: true, minW: 0, pl: 16 } : { w: "full" }, ["claude", "deepseek"].filter((k) => keys[k]).map((k) => key(k, keys[k], busy[k], wide)));
            const cells = sums.map((s) => ui.col({ key: `sum-${crew.tierOf(s.mind)}`, w: wide ? undefined : 82, grow: wide ? 1 : undefined, gap: 1 }, [
                ui.text(`${t(words.role(s.mind))}${s.busy > 0 ? ` \u00d7${s.busy}` : ""}`, SMALL, { color: s.busy > 0 ? "text-chrome" : "text-faint", noWrap: true }),
                ui.text(words.money(s.cost), SMALL, { color: "text-faint", tabular: true }),
            ]));
            return ui.col({ w: "full", pt: 8, px: 8, pb: 8, gap: 10 }, [
                wide ? ui.row({ w: "full", align: "center" }, [people, money]) : people,
                wide ? null : money,
                ui.col({ w: "full", gap: 4 }, [ui.text(t("head.tiers"), SMALL, { color: "text-faint" }), ui.row({ w: "full", wrap: !wide, gap: 8 }, cells)]),
                counted ? null : ui.text(t("head.uncounted"), SMALL, { color: "text-faint", wrap: true, w: "full" }),
                ui.box({ w: "full", h: 1, fill: "border-weak" }),
            ].filter(Boolean));
        });
    }

    /** The last thing that came out, and the way on to the whole picture. */
    function foot(view) {
        const last = ((feed.snap() || {}).results || [])[0];
        const age = last ? words.span(Date.now() - crew.time(last.at)) : "";
        return view.Memo("crew-foot", `${last ? last.title + last.at : ""}${age}${view.dark}${I18n.Locale().id}`, () =>
            ui.row({ w: "full", h: 32, px: 8, gap: 8, align: "center", mt: 4 }, [
                last ? views.mark(last) : null,
                last ? ui.text(views.made(last), SMALL, { color: "text-muted", truncate: true, shrink: true, minW: 0 }) : null,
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
                none ? empty(feed.from()) : ui.frame({ key: "harness-rows", direction: "col", role: "list", focusGroup: true, w: "full", maxH: views.room(wide ? 215 : 290, 500), scrollY: true, pb: 4 }, views.rows(view, wide, { sessionId: here ? here.id : "" })),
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