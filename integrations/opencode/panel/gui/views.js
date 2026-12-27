// The picture of the crew: rows in the app's own measure, each with its coil on the thread of the
// one it works for. The list above the message box and the side area draw the same rows.

const ui = require("@opencode/ui");
const coil = require("./coil.js");
const crew = require("./crew.js");
const words = require("./words.js");

const ROW = 42;
const SLIM = 28;
const place = (lane, wide) => (wide ? 18 + lane * 20 : 16 + lane * 13);
const TEXT = Object.freeze({ size: 13, lineHeight: 16, tracking: -0.04 });
const SMALL = Object.freeze({ size: 12, lineHeight: 16 });
const ROOM = [11.5, 10.5, 9.5, 7.5];

/** The provider as a tile and never by colour alone: Claude a rounded square with C, DeepSeek a disc with D, ChatGPT a sharp square with G, Grok a dark one with X. */
function tile(provider, size, quiet) {
    if (!provider) return null;
    const [letter, ink, radius] = { claude: ["C", "avatar-orange", 3.5], deepseek: ["D", "avatar-blue", size / 2], chatgpt: ["G", "avatar-green", 0], grok: ["X", "icon-strong", 0] }[provider];
    return ui.box({ w: size, h: size, radius, center: true, fill: quiet ? "icon-weaker" : ink }, [
        ui.text(letter, { size: size - 5, weight: "bold", lineHeight: size, color: provider === "grok" && !quiet ? "bg-base" : "avatar-text" }),
    ]);
}

exports.tile = tile;
exports.TEXT = TEXT;
exports.SMALL = SMALL;

exports.create = function (ctx, feed, acts) {
    const I18n = ctx.GetService("I18n");
    const t = I18n.T;
    const { who } = acts;
    let open = false;
    let detail = null;
    let sure = null;
    let version = 0;
    let tall = 1000;
    const turned = ctx.CreateSignal();

    function touch() {
        version++;
        turned.Fire();
    }

    /** The helpers a mind waits for: named by the feed, or at work under it while its last step is the waiting itself. */
    function awaited(m, step) {
        if (m.state === "waiting") return (m.waitingFor || []).map((id) => feed.mind(id)).filter(Boolean);
        if (m.state !== "working" || !step || step.key !== "step.waits") return null;
        const nodes = feed.built().nodes;
        const on = nodes[m.id].kids.map((id) => nodes[id]).filter((k) => k.active || k.below > 0).map((k) => k.mind);
        return on.length > 0 ? on : null;
    }

    /** What it does right now, in words: `{ state, text, color, age }`. */
    function doing(m, now) {
        const step = words.step(m.lastStep);
        const on = awaited(m, step);
        const state = on ? "waiting" : m.state;
        return Object.assign({ state }, saying(m, state, step, on, Math.max(0, now - crew.time(m.lastAt))));
    }

    function saying(m, state, step, on, age) {
        // Where the step says only what kind it was, its last words say more.
        const said = step && step.plain ? words.sentence(m.said) : null;
        const last = said ? t("step.said", { said }) : step ? t(step.key, step.args) : t("step.none");
        if (state === "working") return { text: last, color: "text-muted", age };
        if (state === "human") return { text: t("state.human"), color: "status-warning", age };
        if (state === "silent") return { text: t("state.silent", { time: words.span(age) }), color: "status-warning", age: null };
        if (state === "failed") return { text: t("state.failed"), color: "status-danger", age };
        if (state === "waiting") {
            const text = on.length === 1 ? t("state.waiting", { count: 1, who: who(on[0]) }) : on.length > 1 ? t("state.waiting", { count: on.length }) : t("state.waiting.some");
            return { text, color: "text-faint", age: null };
        }
        return { text: t("state.done"), color: "text-faint", age };
    }

    const ago = (ms) => (ms == null ? "" : words.span(ms));

    /** Asks once more before it does something that can't be taken back. */
    function careful(key, label, ask, run, danger, size) {
        const asking = sure === key;
        return ui.button({
            key: `sure-${key}`,
            text: asking ? ask : label,
            size: size || "small",
            variant: asking && danger ? "danger" : "neutral",
            onPress: () => {
                if (sure === key) {
                    sure = null;
                    touch();
                    return run();
                }
                sure = key;
                touch();
                task.delay(4, () => {
                    if (sure !== key) return;
                    sure = null;
                    touch();
                });
            },
        });
    }

    const canStop = (m) => m.state === "working" || m.state === "silent" || m.state === "human";
    const canGoOn = (m) => m.state === "failed" || m.state === "silent";

    /** What somebody has brought, in two short lines, `{ top, low, why }`; null while nobody counts it. */
    function brought(o) {
        if (!o) return null;
        if (o.unknown) return { top: t("out.unknown"), low: "", why: o.unknown };
        const code = o.code || o;
        const top = code.added || code.removed ? { added: words.count(code.added), removed: words.count(code.removed) } : o.text && o.text.added ? t("out.text", { lines: words.count(o.text.added) }) : t("out.none");
        const low = [];
        if (o.files) low.push(t("out.files", { count: o.files }));
        const tests = o.tests || {};
        if (tests.failed) low.push(t("out.testsBad", { failed: words.count(tests.failed), all: words.count(tests.failed + tests.passed) }));
        else if (tests.passed) low.push(t("out.tests", { passed: words.count(tests.passed) }));
        return { top, low: low.join(", "), why: null };
    }

    /** What a mind or a team has used: dollars, or its share of a plan's two windows, or both. */
    const shared = (p) => t("plan.share", { five: words.percent(p.five), week: words.percent(p.week) });
    function spent(m) {
        if (!words.PLANS.includes(words.engine(m).provider)) return words.money(m.cost) || "\u2014";
        const p = crew.share(null, m.plan);
        return p ? shared(p) : t("plan.shareUnknown");
    }
    function together(team) {
        const parts = [];
        if (team.cost > 0 || !team.plan) parts.push(words.money(team.cost));
        if (team.plan) parts.push(shared(team.plan));
        return parts.join("  ");
    }

    const figure = (text, props) => ui.text(text, SMALL, Object.assign({ color: "text-faint", tabular: true, noWrap: true, textAlign: "end" }, props));
    function top(b) {
        if (typeof b.top === "string") return figure(b.top, { help: b.why || undefined });
        return ui.row({ gap: 5 }, [figure(`+${b.top.added}`, { color: "status-success" }), figure(`\u2212${b.top.removed}`, { color: "status-danger" })]);
    }

    function runs(m, quiet, short) {
        const e = words.engine(m);
        if (!e.name) return null;
        const name = short ? e.name.replace(/^Claude /, "") : e.name;
        return ui.row({ gap: 5, align: "center" }, [tile(e.provider, 13, quiet), ui.text(m.effort ? `${name}, ${m.effort}` : name, SMALL, { color: quiet ? "text-faint" : "text-chrome", noWrap: true })].filter(Boolean));
    }

    function mindRow(view, row, now, wide, props) {
        const { node, lane, from, trunks, more, line } = row;
        const m = node.mind;
        const does = doing(m, now);
        // In a crowd whoever leads nobody and has no trouble takes one line; what it does stands behind it.
        const brief = !row.slim && row.dense && wide && !line && does.state === "working" && lane > 1;
        const slim = row.slim || brief;
        const age = ago(does.age);
        const lit = !!feed.fresh()[m.id];
        const shown = detail === m.id;
        const here = props.sessionId === m.id;
        const team = row.past ? null : crew.team(feed.built(), m.id);
        const got = brought(m.output);
        const key = `row-${row.key}`;
        const v = [m.steps, does.state, does.text, age, m.cost, JSON.stringify(m.plan || 0), team && team.plan ? team.plan.five : "", m.name, m.task, m.tier, m.model, m.effort, team ? team.cost : "", got ? JSON.stringify(got) : "", here, lane, from, trunks.join("."), more, line, slim, brief, shown, lit, sure === `stop-${m.id}`, sure === `go-${m.id}`, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo(key, v, () => {
            const h = slim ? SLIM : ROW;
            const cx = place(lane, wide);
            const soft = slim && !brief;
            const cy = slim ? h / 2 : wide ? 15 : 14;
            const max = brief ? 7.5 : slim ? 6.5 : wide ? ROOM[Math.min(3, lane)] : Math.min(8.5, ROOM[Math.min(3, lane)]);
            const body = coil.mind(cx, cy, max, m.steps, does.state, "surface-1");
            const shapes = coil.threads(h, trunks.map((l) => place(l, wide)), from === null ? null : place(from, wide), body.at, more, crew.ACTIVE[m.state]);
            if (line) shapes.push({ kind: "line", from: [cx, cy + body.radius + 1.5], to: [cx, h], color: coil.THREAD, width: 1 });
            if (lit) shapes.push({ kind: "circle", center: body.at, radius: 5, fill: "accent-subtle" });
            const gutter = cx + max + (wide ? 7 : 5);
            const leads = lane < 3 && !slim;
            const [first, second] = words.title(m);
            const title = second && (wide || !slim)
                ? ui.rich([{ text: first, color: soft ? "text-muted" : "text-chrome", weight: leads ? "semibold" : "medium" }, { text: `  ${second}`, color: soft ? "text-faint" : "text-muted" }], TEXT, { truncate: true, shrink: true, minW: 0 })
                : ui.text(first, TEXT, { color: soft ? "text-faint" : "text-chrome", weight: leads ? "semibold" : "regular", truncate: true, shrink: true, minW: 0 });
            const tag = ui.row({ shrink: false }, [ui.badge({ text: t(words.role(m)), highContrast: leads && lane < 2 })]);
            const cost = figure(spent(m), { color: soft ? "text-faint" : "text-chrome" });
            const label = `${t(words.role(m))} ${who(m)}. ${words.engine(m).name || ""} ${m.effort || ""}. ${does.text} ${age}. ${spent(m)}`;
            const left = slim
                ? ui.row({ grow: 1, shrink: true, minW: 0, gap: 6, align: "center" }, [tag, title, ui.spacer({ minW: 4 }), wide ? runs(m, soft, true) : null].filter(Boolean))
                : ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
                    ui.row({ w: "full", gap: 6, align: "center", h: 18 }, [tag, title]),
                    ui.row({ w: "full", gap: 8, align: "center", h: 16 }, [
                        runs(m, false, !wide),
                        ui.text(does.text, SMALL, { color: does.color === "text-muted" ? "text-faint" : does.color, truncate: true, shrink: true, minW: 0 }),
                        age ? figure(age) : null,
                    ].filter(Boolean)),
                ]);
            const right = [];
            const money = wide ? 116 : words.PLANS.includes(words.engine(m).provider) ? 112 : 66;
            const teamed = team && wide && !slim ? figure(t("out.team", { money: together(team) })) : null;
            if (teamed) {
                // A lead's second line belongs to its team, across both columns.
                right.push(ui.col({ align: "end", gap: 2 }, [
                    ui.row({ gap: 8 }, [got && got.low ? figure(got.low.split(",")[0]) : null, got ? top(got) : null, ui.row({ w: money, justify: "end" }, [cost])].filter(Boolean)),
                    teamed,
                ]));
            } else {
                if (got && (wide || slim)) right.push(ui.col({ w: slim ? 78 : 128, align: "end", gap: 2 }, [top(got), slim || !got.low ? null : figure(got.low)].filter(Boolean)));
                right.push(ui.col({ w: money, align: "end", gap: 2 }, [cost, !slim && !wide && got ? top(got) : null].filter(Boolean)));
            }
            return ui.row(
                { key, role: "button", label, help: brief ? `${does.text}  ${age}` : undefined, w: "full", h, pr: 8, gap: 8, align: "center", radius: 6, selected: here, hover: "surface-hover", press: "surface-press", hoverGroup: true, focusable: true, onPress: () => acts.open(m.id) },
                [
                    ui.canvas({ key: "coil", w: gutter, h, viewBox: [gutter, h], shapes: shapes.concat(body.shapes), mr: -8 }),
                    ui.box({ w: 0 }),
                    left,
                    ...right,
                    ui.row({ key: "acts", pin: { right: 3, top: 2, bottom: 2 }, align: "center", gap: 3, pl: 6, fill: "surface-2", radius: 4, revealOnHover: true }, [
                        canStop(m) ? careful(`stop-${m.id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : null,
                        canGoOn(m) ? careful(`go-${m.id}`, t("act.continue"), t("act.continueSure"), () => acts.goOn(m), false) : null,
                        ui.iconButton({ key: `more-${m.id}`, icon: "chevron-down", pressed: shown, label: shown ? t("act.less") : t("act.more"), size: "small", expanded: shown, onPress: () => {
                            detail = shown ? null : m.id;
                            touch();
                        } }),
                    ].filter(Boolean)),
                ]
            );
        });
    }

    /** What came out, in words: what it was and how it went. */
    function made(r) {
        const plain = words.outcome(r);
        if (r.kind !== "test") return plain && /^(committed|wrote|drew|made)\b/i.test(plain) ? plain : t(`made.${r.kind}`, { what: plain || words.base(r.title) });
        if (plain && /\btest/i.test(plain) && !/\.m?js|\.py/.test(plain)) return plain;
        const of = words.tested(r.title);
        const what = !of ? t("made.test") : of.more > 0 ? t("made.testMore", { what: of.what, count: of.more }) : t("made.testOf", { what: of.what });
        return `${what}: ${t(r.ok === true ? "made.passed" : r.ok === false ? "made.failed" : "made.open")}`;
    }
    const mark = (r) => ui.box({ w: 5, h: 5, radius: 2.5, fill: r.ok === false ? "status-danger" : r.ok ? "status-success" : "icon-weaker" });

    /** What stands behind a row: its last words, the facts, what came out of it, and what can be done. */
    function detailRow(view, row, now, wide) {
        const m = row.node.mind;
        const snap = feed.snap();
        const does = doing(m, now);
        const start = crew.time(m.startedAt);
        const end = crew.ACTIVE[m.state] ? now : crew.time(m.lastAt);
        const list = (snap.results || []).filter((r) => r.by === m.id || (m.name && r.by === m.name) || (!m.name && r.by === m.task)).slice(0, 4);
        const team = crew.team(feed.built(), m.id);
        const v = [m.steps, m.state, does.text, Math.floor((end - start) / 60000), m.said, m.cost, list.length, team ? team.cost : "", row.trunks.join("."), row.more, sure, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo(`detail-${m.id}`, v, () => {
            const facts = [crew.ACTIVE[m.state] ? t("more.since", { time: words.span(end - start) }) : t("more.took", { time: words.span(end - start) }), t("more.steps", { count: m.steps })];
            const c = m.context;
            if (c && c.used && c.window) facts.push(t("more.context", { percent: Math.max(1, Math.round((c.used / c.window) * 100)) }));
            if (typeof m.perDollar === "number") facts.push(t("out.per", { count: words.count(Math.round(m.perDollar)) }));
            const all = team ? brought(team.output) : null;
            const lines = row.trunks.concat(row.from !== null && row.more ? [row.from] : [], row.line ? [row.lane] : []);
            return ui.box({ key: `detail-${m.id}`, w: "full" }, [
                ...lines.map((l, i) => ui.box({ key: `l${i}`, pin: { left: place(l, wide) - 0.5, top: 0, bottom: 0 }, w: 1, fill: coil.THREAD })),
                ui.col({ w: "full", pl: place(row.lane, wide) + 18, pr: 10, pt: 2, pb: 10, gap: 6 }, [
                    ui.text(m.said || t("more.nothingSaid"), { size: 13, lineHeight: 19, color: m.said ? "text-chrome" : "text-faint", maxLines: 4, selectable: true, dir: "auto" }),
                    ui.text(facts.join("  \u00b7  "), SMALL, { color: "text-faint", tabular: true, wrap: true, w: "full" }),
                    team ? ui.row({ gap: 8 }, [ui.text(t("out.teamAll", { money: together(team) }), SMALL, { color: "text-muted", tabular: true }), all ? top(all) : null, all && all.low ? figure(all.low) : null].filter(Boolean)) : null,
                    m.output && m.output.unknown ? ui.text(t("out.why", { why: m.output.unknown }), SMALL, { color: "text-faint", wrap: true, w: "full" }) : null,
                    ...list.map((r, i) => ui.row({ key: `made-${i}`, gap: 6, align: "center", w: "full" }, [mark(r), ui.text(made(r), SMALL, { color: "text-muted", truncate: true, shrink: true, minW: 0 })])),
                    ui.row({ gap: 6, pt: 2, wrap: true }, [
                        ui.button({ key: "d-open", text: t("act.open"), size: "small", onPress: () => acts.open(m.id) }),
                        ui.button({ key: "d-hand", text: t("act.hand"), size: "small", onPress: () => acts.hand(m, does.text, m.lastStep || "") }),
                        canStop(m) ? careful(`stop-${m.id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : null,
                        !crew.ACTIVE[m.state] || canGoOn(m) ? careful(`go-${m.id}`, t("act.continue"), t("act.continueSure"), () => acts.goOn(m), false) : null,
                    ].filter(Boolean)),
                ].filter(Boolean)),
            ]);
        });
    }

    function foldRow(view, row) {
        const v = [row.count, row.cost, row.open, view.dark, I18n.Locale().id].join("|");
        return view.Memo("fold", v, () => {
            const said = t("fold.finished", { count: row.count });
            return ui.col({ w: "full", pt: 6 }, [
                ui.box({ w: "full", h: 1, fill: "border-weak", mb: 2 }),
                ui.row({ key: "fold-all", role: "button", label: said, w: "full", h: 30, pl: 8, pr: 8, gap: 8, align: "center", radius: 6, hover: "surface-hover", press: "surface-press", focusable: true, onPress: () => {
                    open = !row.open;
                    touch();
                } }, [
                    ui.canvas({ w: 18, h: 18, viewBox: [18, 18], shapes: coil.crew(18, row.dots.slice(0, 22)) }),
                    ui.text(said, TEXT, { color: "text-muted" }),
                    ui.box({ rotate: row.open ? 180 : 0 }, [ui.icon("chevron-down", { size: 14, color: "icon-weak" })]),
                    ui.spacer(),
                    figure(words.money(row.cost)),
                ]),
            ]);
        });
    }

    return {
        turned,
        doing,
        careful,
        /** The room above the message box for something that needs `rest` beside its rows. */
        room: (rest, most) => Math.max(140, Math.min(most, tall - 155 - rest)),
        /** Told by the window itself as it changes its height. */
        measure(height) {
            if (height) tall = height;
        },
        made,
        mark,
        spent,
        /** The key of the button that asks once more, if one does. */
        sure: () => sure,
        /** Every row of the picture, ready to be put into a list. */
        rows(view, wide, props) {
            const now = Date.now();
            const out = [];
            const all = crew.rows(feed.built(), now, open);
            const dense = all.filter((r) => r.kind === "mind" && !r.past).length > 12;
            for (const row of all) {
                row.dense = dense;
                if (row.kind === "fold") out.push(foldRow(view, row));
                else {
                    out.push(mindRow(view, row, now, wide, props));
                    if (detail === row.node.mind.id) out.push(detailRow(view, row, now, wide));
                }
            }
            return out;
        },
        show(id) {
            detail = id;
            touch();
        },
        reset() {
            detail = null;
            sure = null;
        },
    };
};