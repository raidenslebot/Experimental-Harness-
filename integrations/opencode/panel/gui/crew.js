// Who works for whom: from the flat list of minds to the rows of the picture. Pure.

const ACTIVE = { working: true, waiting: true, silent: true, human: true };
const HOUR = 3600000;
const tierOf = (m) => String(m.tier);

const time = (iso) => (typeof iso === "number" ? iso : iso ? Date.parse(iso) || 0 : 0);

/** The mind a mind works for: who started it, or who leads its project. */
const above = (m) => m.parent || (tierOf(m) === "1.5" ? m.lead : null);

/**
 * The tree as `{ nodes, roots }`, each node `{ mind, kids, up, active, below, finished }`. Kids, leads
 * and roots are ids: the app's script engine refuses values that contain themselves.
 */
function tree(minds) {
    const nodes = {};
    for (const m of minds) nodes[m.id] = { mind: m, kids: [], up: null, active: !!ACTIVE[m.state], below: 0, finished: 0 };
    const roots = [];
    for (const m of minds) {
        const up = above(m);
        // A mind that would be its own ancestor hangs the walk below: it stands alone.
        let turns = 0;
        for (let at = up; at && nodes[at] && turns < 64; at = above(nodes[at].mind)) turns = at === m.id ? 99 : turns + 1;
        if (up && nodes[up] && turns < 64) {
            nodes[m.id].up = up;
            nodes[up].kids.push(m.id);
        } else roots.push(m.id);
    }
    const born = (id) => time(nodes[id].mind.startedAt);
    const walk = (id) => {
        const node = nodes[id];
        node.kids.sort((a, b) => born(a) - born(b));
        for (const kid of node.kids) {
            walk(kid);
            const k = nodes[kid];
            node.below += k.below + (k.active ? 1 : 0);
            node.finished += k.finished + (k.active ? 0 : 1);
        }
    };
    roots.forEach(walk);
    roots.sort((a, b) => rank(nodes[a]) - rank(nodes[b]) || born(a) - born(b));
    return { nodes, roots };
}

function rank(node) {
    const t = tierOf(node.mind);
    return (node.active || node.below > 0 ? 0 : 10) + (t === "1" ? 0 : t === "1.5" ? 1 : 2);
}

/** Stays in the picture by itself; everything else folds into its lead. */
function stands(node, now) {
    if (node.active || node.below > 0) return true;
    return node.mind.state === "failed" && now - time(node.mind.lastAt) < HOUR;
}

/**
 * The rows of the picture, top to bottom. A row is `{ kind: "mind", node, depth, trunks, more }` or
 * `{ kind: "fold", node, depth, trunks, count, dots, open }` for the finished ones under a lead.
 * `open[id]` shows the finished under that lead.
 */
function rows(built, now, open) {
    const { nodes, roots } = built;
    const out = [];
    const states = (ids) => ids.map((id) => ({ state: nodes[id].mind.state }));
    const put = (id, depth, trunks, more) => {
        const node = nodes[id];
        const shown = !!open[id];
        out.push({ kind: "mind", key: id, node, depth, trunks, more, line: node.below > 0 || node.kids.length > 0 });
        const next = depth === 0 ? [] : trunks.concat(more ? [depth - 1] : []);
        const here = node.kids.filter((k) => stands(nodes[k], now));
        const gone = node.kids.filter((k) => !stands(nodes[k], now));
        here.forEach((kid, i) => put(kid, depth + 1, next, i < here.length - 1 || gone.length > 0));
        if (gone.length === 0) return;
        out.push({ kind: "fold", key: `fold-${id}`, id, depth: depth + 1, trunks: next, more: shown, open: shown, count: gone.length, dots: states(gone) });
        if (!shown) return;
        const late = gone.slice().sort((a, b) => time(nodes[b].mind.lastAt) - time(nodes[a].mind.lastAt));
        late.forEach((kid, i) => put(kid, depth + 1, next, i < late.length - 1));
    };
    const past = roots.filter((r) => !stands(nodes[r], now));
    roots.filter((r) => stands(nodes[r], now)).forEach((r) => put(r, 0, [], false));
    if (past.length > 0) {
        const shown = !!open["*"];
        out.push({ kind: "fold", key: "fold-*", id: "*", depth: 0, trunks: [], more: false, open: shown, count: past.length, dots: states(past) });
        if (shown) past.forEach((r) => put(r, 0, [], false));
    }
    return out;
}

/** The counts every place shows, always of the same minds. */
function counts(minds) {
    const c = { total: minds.length, working: 0, waiting: 0, silent: 0, human: 0, failed: 0, done: 0 };
    for (const m of minds) c[c[m.state] === undefined ? "done" : m.state]++;
    c.busy = c.working + c.waiting + c.silent + c.human;
    return c;
}

/** The dots of the crew's coil in the order in which they came, at most `cap`: the finished ones give way. */
function dots(minds, cap, fresh) {
    let list = minds.slice().sort((a, b) => time(a.startedAt) - time(b.startedAt));
    if (list.length > cap) {
        let drop = list.length - cap;
        list = list.filter((m) => ACTIVE[m.state] || m.state === "failed" || drop-- <= 0);
        if (list.length > cap) list = list.slice(list.length - cap);
    }
    return list.map((m) => ({ state: m.state, fresh: !!(fresh && fresh[m.id]) }));
}

/** The tier 1 the human talks to: at the top of the line above `id`, else the liveliest one of `project`. */
function home(built, id, project) {
    const { nodes, roots } = built;
    if (id && nodes[id]) {
        let at = id;
        while (nodes[at].up) at = nodes[at].up;
        return nodes[at].mind;
    }
    const tops = roots.map((r) => nodes[r]).filter((n) => tierOf(n.mind) === "1" && (!project || n.mind.project === project));
    tops.sort((a, b) => b.below - a.below || time(b.mind.lastAt) - time(a.mind.lastAt));
    return tops.length > 0 ? tops[0].mind : null;
}

module.exports = { tree, rows, counts, dots, home, time, tierOf, ACTIVE };