// The harness inside the app. This is the window half: it wires the feed to the places in which it
// is seen. Every place draws the same crew with the same form (coil.js) from the same numbers
// (feed.js); none of them holds a number of its own.

const plugin = require("@opencode/plugin");

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const feed = require("./feed.js").create(ctx);
    const acts = require("./acts.js").create(ctx, feed);
    const views = require("./views.js").create(ctx, feed, acts);
    const list = require("./list.js").create(ctx, feed, acts, views);
    const trouble = require("./trouble.js").create(ctx, feed, acts, views);
    const pill = require("./pill.js").create(ctx, feed, acts, list, trouble);

    ctx.AddSlot({ id: "line", at: "composer.before", order: 0, render: pill });

    // Draws nothing: only the window's own layer is told how high the window is.
    ctx.AddSlot({
        id: "measure",
        at: "window.overlay",
        render: (_view, props) => {
            views.measure(props.height);
            return null;
        },
    });

    ctx.AddCommand({
        id: "crew",
        title: I18n.T("command.open"),
        description: I18n.T("command.openWhat"),
        keywords: "harness crew helpers subagents workers cost money who",
        section: "session",
        bind: "mod+shift+h",
        slash: { name: "crew" },
        requiresSession: true,
        featured: true,
        run: () => list.toggle("harness-pill"),
    });
    ctx.AddCommand({
        id: "trouble",
        title: I18n.T("command.trouble"),
        description: I18n.T("command.troubleWhat"),
        keywords: "harness warning wrong failed stop pause all",
        section: "session",
        slash: { name: "trouble" },
        requiresSession: true,
        run: () => trouble.toggle("harness-end"),
    });
    ctx.AddCommand({
        id: "home",
        title: I18n.T("command.home"),
        description: I18n.T("command.homeWhat"),
        keywords: "harness tier 1 back lead",
        section: "session",
        bind: "mod+shift+1",
        run: () => acts.back(),
    });
});