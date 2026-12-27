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

    return {
        who,
        home,
        open,
        back() {
            const mind = home();
            if (mind) open(mind.id);
            else Toast.Info(I18n.T("act.noHome"));
        },
        stop: (m) => send(`/api/session/${m.id}/interrupt`, {}, "act.stopped", "act.stopFailed", m),
        goOn: (m) => send(`/api/session/${m.id}/prompt`, { text: I18n.T("act.continueText") }, "act.continued", "act.continueFailed", m),
        /** Lays the mind into tier 1's message box as a card, so that a question about it needs no description. */
        hand(m, stateText, stepText) {
            const mind = home();
            const here = Sessions.Routed();
            if (!mind) {
                Toast.Info(I18n.T("act.noHome"));
                return;
            }
            const lay = () => {
                let text = I18n.T("act.handText", { who: who(m), role: I18n.T(words.role(m)), id: m.id, state: stateText, step: stepText });
                if (m.said) text += ` ${I18n.T("act.handSaid", { said: m.said })}`;
                Composer.AttachNote({ title: I18n.T("act.handTitle", { who: who(m) }), text });
                Composer.Focus();
            };
            Popover.Close();
            if (here && here.id === mind.id) lay();
            else {
                Tabs.Open({ sessionId: mind.id });
                task.delay(0.3, lay);
            }
        },
    };
};