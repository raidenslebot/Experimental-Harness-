// The picture of the crew: rows in the app's own measure, each with its coil on the thread of the
// one it works for. The list above the message box and the side area draw the same rows.

const ui = require("@opencode/ui");
const coil = require("./coil.js");
const crew = require("./crew.js");
const words = require("./words.js");

const ROW = 28;
const INDENT = 22;
const EDGE = 17;
const TEXT = Object.freeze({ size: 13, lineHeight: 16, tracking: -0.04 });
const SMALL = Object.freeze({ size: 12, lineHeight: 16 });
const place = (depth) => EDGE + depth * INDENT;
const room = (m, depth) => {
    const t = crew.tierOf(m);
    return t === "1" || t === "1.5" ? 11.5 : t === "2" ? 9.5 : 8;
};

exports.TEXT = TEXT;
exports.SMALL = SMALL;

exports.create = function (ctx, feed, acts) {
    const I18n = ctx.GetService("I18n");
    const t = I18n.T;
    const { who } = acts;
    const open = {};
    let detail = null;
    let sure = null;
    let version = 0;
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
        const last = step ? t(step.key, step.args) : t("step.none");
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

    function lines(trunks) {
        return trunks.map((d, i) => ui.box({ key: `l${i}`, pin: { left: place(d) - 0.5, top: 0, bottom: 0 }, w: 1, fill: coil.THREAD }));
    }

    function mindRow(view, row, now, wide, props) {
        const { node, depth, trunks, more } = row;
        const m = node.mind;
        const does = doing(m, now);
        const age = ago(does.age);
        const has = row.line;
        const lit = !!feed.fresh()[m.id];
        const shown = detail === m.id;
        const key = `row-${row.key}`;
        const here = props.sessionId === m.id;
        const v = [m.steps, does.state, does.text, age, m.cost, m.name, m.task, here, depth, trunks.join("."), more, has, shown, lit, sure === `stop-${m.id}`, sure === `go-${m.id}`, wide, view.dark, I18n.Locale().id].join("|");
        return view.Memo(key, v, () => {
            const cx = place(depth);
            const max = room(m, depth);
            const cy = ROW / 2;
            const body = coil.mind(cx, cy, max, m.steps, does.state, "surface-1");
            const shapes = coil.threads(ROW, trunks.map(place), depth > 0 ? place(depth - 1) : null, body.at, more, crew.ACTIVE[m.state]);
            if (has) shapes.push({ kind: "line", from: [cx, cy + body.radius + 1.5], to: [cx, ROW], color: coil.THREAD, width: 1 });
            if (lit) shapes.push({ kind: "circle", center: body.at, radius: 5, fill: "accent-subtle" });
            const gutter = cx + max + 6;
            const quiet = !crew.ACTIVE[m.state] && m.state !== "failed";
            const [first, second] = words.title(m);
            const title = second
                ? ui.rich([{ text: first, color: quiet ? "text-muted" : "text-chrome", weight: "medium" }, { text: `  ${second}`, color: quiet ? "text-faint" : "text-muted" }], TEXT, { truncate: true, shrink: true, minW: 0 })
                : ui.text(first, TEXT, { color: quiet ? "text-faint" : "text-chrome", truncate: true, shrink: true, minW: 0 });
            const cost = words.money(m.cost);
            return ui.row(
                { key, role: "button", label: `${t(words.role(m))} ${who(m)}. ${does.text} ${age}`, w: "full", h: ROW, align: "center", radius: 6, selected: here, hover: "surface-hover", press: "surface-press", hoverGroup: true, focusable: true, onPress: () => acts.open(m.id) },
                [
                    ui.canvas({ key: "coil", w: gutter, h: ROW, viewBox: [gutter, ROW], shapes: shapes.concat(body.shapes) }),
                    wide ? ui.badge({ text: t(words.role(m)) }) : null,
                    wide ? ui.box({ w: 6 }) : null,
                    title,
                    ui.spacer({ minW: 12 }),
                    // A narrow list keeps the names whole and speaks only of what is wrong.
                    wide || does.color.startsWith("status") ? ui.text(does.text, SMALL, { color: does.color, truncate: true, shrink: true, maxW: 260 }) : null,
                    ui.text(age, SMALL, { color: "text-faint", tabular: true, noWrap: true, w: 36, textAlign: "end" }),
                    ui.text(cost || "\u2014", SMALL, { color: "text-faint", tabular: true, noWrap: true, w: 60, textAlign: "end", pr: 8 }),
                    ui.row({ key: "acts", pin: { right: 3, top: 2, bottom: 2 }, align: "center", gap: 3, pl: 6, fill: "surface-2", radius: 4, revealOnHover: true }, [
                        canStop(m) ? careful(`stop-${m.id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : null,
                        canGoOn(m) ? careful(`go-${m.id}`, t("act.continue"), t("act.continueSure"), () => acts.goOn(m), false) : null,
                        ui.iconButton({ key: `more-${m.id}`, icon: shown ? "chevron-up" : "chevron-down", label: shown ? t("act.less") : t("act.more"), size: "small", expanded: shown, onPress: () => {
                            detail = shown ? null : m.id;
                            touch();
                        } }),
                    ].filter(Boolean)),
                ].filter(Boolean)
            );
        });
    }

    /** What stands behind a row: its last words, the facts, what came out of it, and what can be done. */
    function detailRow(view, row, now) {
        const m = row.node.mind;
        const snap = feed.snap();
        const does = doing(m, now);
        const start = crew.time(m.startedAt);
        const end = crew.ACTIVE[m.state] ? now : crew.time(m.lastAt);
        const made = (snap.results || []).filter((r) => r.by === m.id || (m.name && r.by === m.name) || (!m.name && r.by === m.task)).slice(0, 4);
        const v = [m.steps, m.state, does.text, Math.floor((end - start) / 60000), m.said, made.length, row.trunks.join("."), row.more, sure, view.dark, I18n.Locale().id].join("|");
        return view.Memo(`detail-${m.id}`, v, () => {
            const facts = [];
            const model = words.model(m.model);
            if (model) facts.push(m.effort ? `${model} ${m.effort}` : model);
            facts.push(crew.ACTIVE[m.state] ? t("more.since", { time: words.span(end - start) }) : t("more.took", { time: words.span(end - start) }));
            facts.push(t("more.steps", { count: m.steps }));
            const c = m.context;
            if (c && c.used && c.window) facts.push(t("more.context", { percent: Math.max(1, Math.round((c.used / c.window) * 100)) }));
            const trunk = row.trunks.concat(row.depth > 0 && row.more ? [row.depth - 1] : [], row.line ? [row.depth] : []);
            return ui.box({ key: `detail-${m.id}`, w: "full" }, [
                ...lines(trunk),
                ui.col({ w: "full", pl: place(row.depth) + room(m, row.depth) + 6, pr: 10, pt: 2, pb: 10, gap: 6 }, [
                    ui.text(m.said || t("more.nothingSaid"), { size: 13, lineHeight: 19, color: m.said ? "text-chrome" : "text-faint", maxLines: 4, selectable: true, dir: "auto" }),
                    ui.text(facts.join("  \u00b7  "), SMALL, { color: "text-faint", tabular: true }),
                    ...made.map((r, i) => ui.row({ key: `made-${i}`, gap: 6, align: "center", w: "full" }, [
                        ui.box({ w: 5, h: 5, radius: 2.5, fill: r.ok === false ? "status-danger" : r.ok ? "status-success" : "icon-weaker" }),
                        ui.text(r.title, SMALL, { color: "text-muted", truncate: true, shrink: true, minW: 0 }),
                        r.proof ? ui.text(r.proof, SMALL, { color: "text-faint", mono: true, truncate: true, shrink: true, minW: 0 }) : null,
                    ].filter(Boolean))),
                    ui.row({ gap: 6, pt: 2, wrap: true }, [
                        ui.button({ key: "d-open", text: t("act.open"), size: "small", onPress: () => acts.open(m.id) }),
                        ui.button({ key: "d-hand", text: t("act.hand"), size: "small", onPress: () => acts.hand(m, does.text, m.lastStep || "") }),
                        canStop(m) ? careful(`stop-${m.id}`, t("act.stop"), t("act.stopSure"), () => acts.stop(m), true) : null,
                        !crew.ACTIVE[m.state] || canGoOn(m) ? careful(`go-${m.id}`, t("act.continue"), t("act.continueSure"), () => acts.goOn(m), false) : null,
                    ].filter(Boolean)),
                ]),
            ]);
        });
    }

    function foldRow(view, row) {
        const { depth, trunks, count, dots } = row;
        const id = row.id;
        const words = t(id === "*" ? "fold.earlier" : "fold.finished", { count });
        const v = [count, row.open, dots.map((d) => d.state).join(""), depth, trunks.join("."), view.dark, I18n.Locale().id].join("|");
        return view.Memo(`fold-${id}`, v, () => {
            const cx = place(depth);
            const size = coil.handful(count);
            const shapes = coil.threads(ROW, trunks.map(place), depth > 0 ? place(depth - 1) : null, [cx - size / 2, ROW / 2], row.more, false);
            const gutter = cx + 8 + 6;
            return ui.row({ key: `fold-${id}`, role: "button", label: words, w: "full", h: ROW, align: "center", radius: 4, hover: "surface-hover", press: "surface-press", focusable: true, onPress: () => {
                open[id] = !row.open;
                touch();
            } }, [
                ui.box({ w: gutter, h: ROW }, [
                    ui.canvas({ w: gutter, h: ROW, viewBox: [gutter, ROW], shapes }),
                    ui.canvas({ pin: { left: cx - size / 2, top: (ROW - size) / 2 }, w: size, h: size, viewBox: [size, size], shapes: coil.crew(size, dots.slice(-24)) }),
                ]),
                ui.text(words, TEXT, { color: "text-faint" }),
                ui.box({ w: 4 }),
                ui.icon(row.open ? "chevron-up" : "chevron-down", { size: 14, color: "icon-weaker" }),
            ]);
        });
    }

    return {
        turned,
        doing,
        careful,
        /** The key of the button that asks once more, if one does. */
        sure: () => sure,
        /** Every row of the picture, ready to be put into a list. */
        rows(view, wide, props) {
            const now = Date.now();
            const out = [];
            for (const row of crew.rows(feed.built(), now, open)) {
                if (row.kind === "fold") out.push(foldRow(view, row));
                else {
                    out.push(mindRow(view, row, now, wide, props));
                    if (detail === row.node.mind.id) out.push(detailRow(view, row, now));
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