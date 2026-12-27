// Where every number comes from. The harness's server part answers one question ("snapshot") and
// says when something changed; without it, names, states and costs come from the app's own
// conversations, and what only the server part knows is shown as not known. Nothing here asks on a
// timer while nobody looks, and a change that alters nothing on screen draws nothing.

const crew = require("./crew.js");

const RPC = "harness-panel";
const DAY = 86400000;
// Changes are sent by the server part; asking again only keeps it listening.
const BEAT = 60;
const RETRY = [3, 10, 30, 120, 600];
/** How long a dot stays lit after its mind really did something, in seconds. */
const FRESH = 4;
/** How long after its last draw a view still keeps the one-second clock running. */
const LOOKING = 2500;

exports.create = function (ctx) {
    const Server = ctx.GetService("Server");
    const Sessions = ctx.GetService("Sessions");
    const App = ctx.GetService("App");
    const changed = ctx.CreateSignal();
    const clock = ctx.CreateSignal();

    let snap = null;
    let built = crew.tree([]);
    let from = "loading";
    let steps = {};
    let fresh = {};
    let fails = 0;
    let asking = false;
    let gone = false;
    let hidden = false;
    let ticking = null;
    let timer = null;
    let seenAt = 0;

    function take(next, source) {
        const before = steps;
        const now = {};
        let lit = false;
        for (const m of next.minds) {
            now[m.id] = m.steps;
            if (source === "feed" && before[m.id] !== undefined && m.steps > before[m.id]) {
                const mark = {};
                fresh = Object.assign({}, fresh, { [m.id]: mark });
                lit = true;
                task.delay(FRESH, () => {
                    if (fresh[m.id] !== mark) return;
                    const rest = Object.assign({}, fresh);
                    delete rest[m.id];
                    fresh = rest;
                    changed.Fire();
                });
            }
        }
        steps = now;
        const same = snap !== null && from === source && !lit && JSON.stringify(Object.assign({}, snap, { at: 0 })) === JSON.stringify(Object.assign({}, next, { at: 0 }));
        snap = next;
        from = source;
        if (same) return;
        built = crew.tree(next.minds);
        changed.Fire();
    }

    /** What the app itself knows, in the shape of the feed. */
    function own() {
        const now = Date.now();
        const all = Sessions.List({ server: "*" }).filter((s) => (s.updated || 0) > now - DAY);
        const spent = {};
        for (const s of all) if (s.parentId) spent[s.parentId] = (spent[s.parentId] || 0) + (s.cost || 0);
        const states = { busy: "working", "waiting-permission": "human", "waiting-question": "human", error: "failed", idle: "done" };
        const minds = all.map((s) => {
            const cut = /^([^:/]{1,40}):\s+(.+)$/.exec(s.title || "");
            const agent = s.agent || "";
            const tier = agent === "artist" ? "artist" : agent === "judge" ? "teacher" : agent === "manager" ? 2 : agent === "fixme" ? 0.5 : s.parentId ? 3 : 1;
            return {
                id: s.id, name: cut ? cut[1] : null, task: cut ? cut[2] : s.title, tier, agent, parent: s.parentId || null, lead: null,
                project: (s.directory || "").split(/[\\/]/).filter(Boolean).pop() || "", model: s.modelId || null, effort: s.variant || null,
                state: states[s.status] || (s.busy ? "working" : "done"), waitingFor: [], startedAt: s.created, lastAt: s.updated,
                lastStep: null, steps: s.messages || 0, cost: Math.max(0, (s.cost || 0) - (spent[s.id] || 0)), context: null, said: null,
            };
        });
        for (const m of minds) {
            const busy = minds.filter((k) => k.parent === m.id && k.state === "working").map((k) => k.id);
            if (m.state === "done" && busy.length > 0) Object.assign(m, { state: "waiting", waitingFor: busy });
        }
        return { at: now, project: null, minds, money: null, results: [], attention: [], unknown: [] };
    }

    /** The snapshot itself: an answer carries it as `output`, an event as `data`. */
    const body = function (v) {
        if (!v) return null;
        return v.minds ? v : body(v.output) || body(v.data);
    };

    function again(seconds) {
        if (timer !== null) task.cancel(timer);
        timer = null;
        if (hidden || gone) return;
        timer = task.delay(seconds, () => {
            timer = null;
            if (!hidden) ask();
        });
    }

    async function ask() {
        if (asking || gone || hidden) return;
        asking = true;
        const res = Server.IsLive() ? await Server.RpcAsync(RPC, "snapshot", {}, { timeout: 20 }) : { ok: false };
        asking = false;
        if (gone) return;
        const got = res.ok ? body(res.json) : null;
        if (got) {
            fails = 0;
            take(got, "feed");
            again(BEAT);
        } else {
            if (from !== "feed") take(own(), "own");
            again(RETRY[Math.min(fails++, RETRY.length - 1)]);
        }
    }

    Server.OnEvent(`rpc.${RPC}.changed`).Connect((event) => {
        const got = body(event.data);
        // Each project's server part tells of all minds; one of them is enough.
        const mine = from === "feed" && snap.project ? snap.project.folder : null;
        if (got && (mine === null || !got.project || got.project.folder === mine)) take(got, "feed");
    });
    Sessions.RoutedChanged.Connect((session) => {
        if (session && from === "feed" && snap.project && snap.project.folder !== session.directory.replace(/\\/g, "/")) ask();
    });
    Server.Connected.Connect((up) => {
        fails = 0;
        if (up) ask();
    });
    Sessions.Changed.Connect(() => {
        if (from === "own") take(own(), "own");
    });
    App.VisibilityChanged.Connect((shown) => {
        hidden = !shown;
        if (!shown) {
            if (timer !== null) {
                task.cancel(timer);
                timer = null;
            }
            if (ticking !== null) {
                task.cancel(ticking);
                ticking = null;
            }
        } else {
            ask();
        }
    });
    ctx.Disposing.Connect(() => {
        gone = true;
        if (timer !== null) {
            task.cancel(timer);
            timer = null;
        }
        if (ticking !== null) {
            task.cancel(ticking);
            ticking = null;
        }
    });
    task.spawn(ask);

    return {
        changed,
        clock,
        snap: () => snap,
        minds: () => (snap ? snap.minds : []),
        built: () => built,
        from: () => from,
        fresh: () => fresh,
        mind: (id) => (built.nodes[id] ? built.nodes[id].mind : null),
        /** Called on each draw of the pill or the list: ages count on once a second while either is drawn. */
        tick() {
            seenAt = Date.now();
            if (ticking !== null || hidden || gone) return;
            const beat = () => {
                ticking = null;
                if (gone || hidden || Date.now() - seenAt > LOOKING) return;
                clock.Fire();
                ticking = task.delay(1, beat);
            };
            ticking = task.delay(1, beat);
        },
    };
};