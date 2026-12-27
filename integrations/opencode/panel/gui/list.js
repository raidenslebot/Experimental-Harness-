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
            wide ? ui.text(t("head.busy", { count: busy }), SMALL, { color: "text-muted", w: 66, tabular: true }) : null,
            ui.spacer(),
            cell(k.rate > 0.005 ? t(wide ? "head.now" : "head.nowShort", { money: words.money(k.rate) }) : t("head.rest"), { help: t("pill.hour", { money: words.money(k.spent) || "\u2014" }) }),
            known ? cell(t("head.left", { money: words.money(k.left) }), { w: 76, color: "text-chrome" }) : cell(t("head.unknown"), { help: k.note || undefined }),
            known ? cell(time !== null ? t("head.lasts", { time: words.span(time) }) : "", { w: wide ? 84 : 76, color: time !== null && time < 7200000 ? "status-danger" : "text-faint" }) : null,
        ].filter(Boolean));
    }

    /** A plan: how much of each window is used, how fast now, when it starts anew. Never dollars. */
    function planned(name, k, busy, wide) {
        const cell = (text, props) => ui.text(text, SMALL, Object.assign({ tabular: true, noWrap: true, textAlign: "end", color: "text-faint" }, props));
        const window = (w) => ui.row({ key: w.name, h: 20, gap: wide ? 12 : 8, align: "center" }, [
            wide && w.speed !== null ? cell(t("plan.speed", { percent: words.percent(w.speed) })) : null,
            ui.box({ w: 36, h: 4, radius: 2, fill: "surface-4" }, [ui.box({ w: Math.round(36 * Math.min(100, w.used || 0) / 100), h: 4, radius: 2, fill: w.used >= 95 ? "status-danger" : "icon-base" })]),
            cell(w.used === null ? t("head.unread") : t(`plan.${w.name}`, { percent: words.percent(w.used) }), { w: 100, color: "text-chrome" }),
            cell(w.resets === null ? "" : t("plan.resets", { time: words.span(w.resets) }), { w: wide ? 84 : 78 }),
        ].filter(Boolean));
        return ui.row({ key: name, w: "full", align: "start", gap: wide ? 12 : 8 }, [
            ui.row({ h: 20, align: "center" }, [tile(name, 15)]),
            ui.text(t(`money.${name}`), TEXT, { color: "text-chrome", weight: "medium", w: wide ? 64 : 54, pt: 2 }),
            wide ? ui.text(t("head.busy", { count: busy }), SMALL, { color: "text-muted", w: 66, tabular: true, pt: 2 }) : null,
            k.known ? ui.spacer() : null,
            k.known ? ui.col({ align: "end" }, k.windows.map(window)) : cell(t("plan.unknown", { why: k.note || t("plan.unread") }), { pt: 2, grow: 1, shrink: true, minW: 0, truncate: true, help: k.note || undefined }),
        ].filter(Boolean));
    }

    /** Who is at work and what they used, by tier: a head, and a line for each thing counted. */
    function table(sums, wide) {
        const first = wide ? 104 : 48;
        const cell = (text, on) => ui.text(text, SMALL, { color: on ? "text-chrome" : "text-faint", tabular: true, noWrap: true, textAlign: "end", grow: 1, w: 0, minW: 0 });
        const line = (name, cells, on) => ui.row({ key: name, w: "full", h: 18, gap: 4, align: "center" }, [ui.text(t(`by.${name}${wide ? "" : ".short"}`), SMALL, { color: "text-faint", noWrap: true, w: first }), ...cells.map((c, i) => cell(c, on(sums[i])))]);
        const live = (s) => s.busy > 0;
        const short = (s) => t(words.role(s.mind)).replace(wide ? "" : /^Tier /, "");
        const out = [line("tier", sums.map(short), live), line("busy", sums.map((s) => (s.busy > 0 ? String(s.busy) : "\u2013")), live), line("cost", sums.map((s) => (s.cost > 0 ? words.money(s.cost) : "\u2013")), live)];
        if (sums.some((s) => s.plan)) {
            out.push(line("five", sums.map((s) => (s.plan ? words.percent(s.plan.five) : "\u2013")), live));
            out.push(line("week", sums.map((s) => (s.plan ? words.percent(s.plan.week) : "\u2013")), live));
        }
        return ui.col({ w: "full" }, out);
    }

    function head(view, wide) {
        const snap = feed.snap();
        const minds = feed.minds();
        const now = Date.now();
        const c = crew.counts(minds);
        const busy = { claude: 0, deepseek: 0, chatgpt: 0, grok: 0 };
        for (const m of minds) if (crew.ACTIVE[m.state]) busy[words.engine(m).provider]++;
        const keys = { claude: words.pay(snap, "claude", now), deepseek: words.pay(snap, "deepseek", now) };
        const plans = snap && snap.money ? words.PLANS.map((k) => [k, words.plan(snap, k, now)]) : [];
        const sums = crew.tiers(minds);
        const dots = crew.dots(minds.filter((m) => m.state !== "done"), 40, feed.fresh());
        const counted = minds.some((m) => m.output);
        const shown = (k) => (k ? [words.money(k.rate), words.money(k.left), Math.floor((words.lasts(k.left, k.rate) || 0) / 60000)].join() : "");
        const v = [dots.map((d) => d.state.charAt(0) + (d.fresh ? "!" : "")).join(""), shown(keys.claude), shown(keys.deepseek), JSON.stringify(busy), plans.map(([, p]) => p.note + p.windows.map((w) => `${w.used}:${w.speed}:${w.resets === null ? "" : words.span(w.resets)}`).join()).join(), sums.map((s) => `${s.busy}:${words.money(s.cost)}:${s.plan ? s.plan.five : ""}`).join(), counted, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo("crew-head", v, () => {
            const size = 40;
            const people = ui.row({ align: "center", gap: 10 }, [
                ui.canvas({ w: size, h: size, viewBox: [size, size], shapes: coil.crew(size, dots) }),
                ui.text(c.busy > 0 ? t("pill.busy", { count: c.busy }) : t("pill.idle"), { size: 15, weight: "semibold", lineHeight: 20, color: "text-chrome", noWrap: true }),
            ]);
            const money = ui.col(wide ? { grow: 1, shrink: true, minW: 0, pl: 16 } : { w: "full" }, ["claude", "deepseek"].filter((k) => keys[k]).map((k) => key(k, keys[k], busy[k], wide)).concat(plans.map(([k, p]) => planned(k, p, busy[k], wide))));
            return ui.col({ w: "full", pt: 8, px: 8, pb: 8, gap: 10 }, [
                wide ? ui.row({ w: "full", align: "start" }, [people, money]) : people,
                wide ? null : money,
                table(sums, wide),
                counted ? null : ui.text(t("head.uncounted"), SMALL, { color: "text-faint", wrap: true, w: "full" }),
                ui.box({ w: "full", h: 1, fill: "border-weak" }),
            ].filter(Boolean));
        });
    }

    let more = false;

    /** What came out last; pressed, the ones before it, each leading to who made it. */
    function foot(view) {
        const all = (feed.snap() || {}).results || [];
        const now = Date.now();
        const list = all.slice(0, more ? 7 : 1);
        const age = (r) => words.span(now - crew.time(r.at));
        const maker = (r) => feed.minds().find((m) => m.id === r.by || (m.name || m.task) === r.by);
        return view.Memo("crew-foot", `${more}${list.map((r) => r.title + r.ok + age(r)).join("|")}${view.dark}${I18n.Locale().id}`, () =>
            ui.col({ w: "full", pt: 4 }, list.map((r, i) => ui.row({ key: `foot-${i}`, role: "button", label: views.made(r), focusable: true, w: "full", h: i === 0 ? 30 : 24, px: 8, gap: 8, align: "center", radius: 6, hover: "surface-hover", press: "surface-press", onPress: () => {
                const m = more && i > 0 ? maker(r) : null;
                if (m) return acts.open(m.id);
                more = !more;
                feed.clock.Fire();
            } }, [
                views.mark(r),
                ui.text(views.made(r), SMALL, { color: i === 0 ? "text-chrome" : "text-muted", truncate: true, shrink: true, minW: 0 }),
                ui.spacer({ minW: 4 }),
                ui.text(r.by || "", SMALL, { color: "text-faint", noWrap: true, truncate: true, maxW: 160 }),
                ui.text(age(r), SMALL, { color: "text-faint", noWrap: true, tabular: true, w: 34, textAlign: "end" }),
                ui.box({ w: 14, rotate: i === 0 && more ? 180 : 0 }, i === 0 && all.length > 1 ? [ui.icon("chevron-down", { size: 14, color: "icon-weak" })] : []),
            ])))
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
                    ? ui.col({ px: 8, pb: 8, gap: 2 }, [ui.text(t("off.title"), SMALL, { color: "status-warning" }), ui.text(t("off.text"), SMALL, { color: "text-faint", wrap: true, w: "full" })])
                    : null,
                none ? empty(feed.from()) : ui.frame({ key: "harness-rows", direction: "col", role: "list", focusGroup: true, w: "full", maxH: views.room((wide ? 215 : 290) + (feed.snap() && feed.snap().money ? 40 * words.PLANS.length + 10 : 0) + (more ? 168 : 0), 560), scrollY: true, pb: 4 }, views.rows(view, wide, { sessionId: here ? here.id : "" })),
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