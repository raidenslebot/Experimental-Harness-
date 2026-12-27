// What can be done with a mind: open it, stop it, let it go on, ask tier 1 about it.

const words = require("./words.js");
const crew = require("./crew.js");

exports.create = function (ctx, feed) {
    const Server = ctx.GetService("Server");
    const Sessions = ctx.GetService("Sessions");
    const Tabs = ctx.GetService("Tabs");
    const Toast = ctx.GetService("Toast");
    const Composer = ctx.GetService("Composer");
    const Popover = ctx.GetService("Popover");
    const I18n = ctx.GetService("I18n");

    const who = (m) => m.name || m.task || I18n.T(words.role(m));
    const why = (res) => words.trim((res.json && (res.json.message || (res.json.error && res.json.error.message))) || res.error || res.status);

    /** The conversation the human leads everything from, seen from where they are. */
    function home() {
        const here = Sessions.Routed();
        const snap = feed.snap();
        const mind = here ? feed.mind(here.id) : null;
        const folder = here ? here.directory : "";
        const project = mind ? mind.project : snap && snap.project && (!folder || snap.project.folder.toLowerCase() === folder.replace(/\\/g, "/").toLowerCase()) ? snap.project.name : null;
        return crew.home(feed.built(), here ? here.id : null, project);
    }

    function open(id) {
        Popover.Close();
        Tabs.Open({ sessionId: id });
    }

    async function send(path, payload, good, bad, m) {
        const res = await Server.RequestAsync("POST", path, payload);
        if (res.ok) Toast.Info(I18n.T(good, { who: who(m) }));
        else Toast.Error(I18n.T(bad, { who: who(m), why: why(res) }));
    }

    /** Tells a lead what the human did, as a note beside its conversation; nothing is asked of it. */
    async function tell(id, text) {
        if (id) await Server.RequestAsync("POST", `/api/session/${id}/synthetic`, { text, description: "Harness", resume: false });
    }

    /** Lays a card into tier 1's message box, wherever the human is. */
    function card(title, text) {
        const mind = home();
        const here = Sessions.Routed();
        if (!mind) {
            Toast.Info(I18n.T("act.noHome"));
            return;
        }
        const lay = () => {
            Composer.AttachNote({ title, text });
            Composer.Focus();
        };
        Popover.Close();
        if (here && here.id === mind.id) lay();
        else {
            Tabs.Open({ sessionId: mind.id });
            task.delay(0.3, lay);
        }
    }

    // Those paused together, so that they can go on together.
    const resting = ctx.GetService("Store").Memory("paused", []);

    /** Everybody at work but the tier 1 the human talks to, leads before their helpers. */
    function others() {
        const { nodes, roots } = feed.built();
        const mine = home();
        const out = [];
        const walk = (id) => {
            const m = nodes[id].mind;
            if (!(mine && mine.id === id) && ["working", "waiting", "silent", "human"].includes(m.state)) out.push(m);
            nodes[id].kids.forEach(walk);
        };
        roots.forEach(walk);
        return out;
    }

    const halt = (id) => Server.RequestAsync("POST", `/api/session/${id}/interrupt`, {});

    /** Stops them all. A helper that ends wakes its lead, so whoever is awake again is stopped again. */
    async function pauseAll() {
        const all = others();
        const ids = all.map((m) => m.id);
        const mine = home();
        resting.Set(ids);
        let left = ids;
        for (const wait of [1.5, 2.5, 4]) {
            await Promise.all(left.map(halt));
            await task.wait(wait);
            left = ids.filter((id) => {
                const s = Sessions.Get(id);
                return s && s.busy;
            });
            if (left.length === 0) break;
        }
        if (mine) await tell(mine.id, I18n.T("trouble.told", { names: all.map(who).join(", ") }));
        if (left.length === 0) Toast.Info(I18n.T("trouble.pausedAll", { count: ids.length }));
        else Toast.Error(I18n.T("trouble.pausedNot", { count: left.length }));
    }

    async function resumeAll() {
        const ids = resting.Get();
        resting.Set([]);
        const got = await Promise.all(ids.map((id) => Server.RequestAsync("POST", `/api/session/${id}/prompt`, { text: I18n.T("act.continueText") })));
        const bad = got.filter((r) => !r.ok);
        if (bad.length === 0) Toast.Info(I18n.T("trouble.resumed", { count: ids.length }));
        else Toast.Error(I18n.T("trouble.resumedNot", { count: bad.length, why: why(bad[0]) }));
    }

    return {
        who,
        home,
        open,
        back() {
            const mind = home();
            if (mind) open(mind.id);
            else Toast.Info(I18n.T("act.noHome"));
        },
        /** Stops one mind and tells its lead, so that nobody waits for it or starts it again. */
        async stop(m) {
            await send(`/api/session/${m.id}/interrupt`, {}, "act.stopped", "act.stopFailed", m);
            await tell(m.parent || m.lead, I18n.T("act.told", { who: who(m) }));
        },
        goOn: (m) => send(`/api/session/${m.id}/prompt`, { text: I18n.T("act.continueText") }, "act.continued", "act.continueFailed", m),
        others,
        pauseAll,
        resumeAll,
        paused: () => resting.Get().length,
        /** Asks tier 1 about a mind: a card in the message box, so that the question needs no description. */
        hand(m, stateText, stepText) {
            let text = I18n.T("act.handText", { who: who(m), role: I18n.T(words.role(m)), id: m.id, state: stateText, step: stepText });
            if (m.said) text += ` ${I18n.T("act.handSaid", { said: m.said })}`;
            card(I18n.T("act.handTitle", { who: who(m) }), text);
        },
        /** Asks tier 1 about something that is wrong. */
        ask(what, cause, m) {
            const about = m ? ` ${I18n.T("act.handText", { who: who(m), role: I18n.T(words.role(m)), id: m.id, state: m.state, step: m.lastStep || "" })}` : "";
            card(what, I18n.T("trouble.askText", { what, cause }) + about);
        },
    };
};
