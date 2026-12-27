// Who works for whom: from the flat list of minds to the rows of the picture. Pure.

const ACTIVE = { working: true, waiting: true, silent: true, human: true };
const HOUR = 3600000;
/** The tier, or what somebody is where that says more. */
const tierOf = (m) => (/^(artist|teacher)$/.test(m.role || "") ? m.role : String(m.tier));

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

const LANES = { 0.5: 0, 1: 0, 1.5: 1, 2: 2, teacher: 2, artist: 2 };
/** Where a tier stands: every tier has a lane of its own, so that the shape of the list says who is who. */
function lane(m) {
    const at = LANES[tierOf(m)];
    return at === undefined ? 3 : at;
}

/**
 * The rows of the picture, top to bottom: `{ kind: "mind", node, lane, from, trunks, more, line, slim }`.
 * `lane` is its own place, `from` that of its lead, `trunks` the lanes whose line goes on past it. Who is
 * finished stands in one place at the end (`kind: "fold"`); only a finished lead whose helpers still
 * work stays where it is, `slim`.
 */
function rows(built, now, open) {
    const { nodes, roots } = built;
    const out = [];
    const gone = [];
    const put = (id, from, trunks, more) => {
        const node = nodes[id];
        const at = Math.max(lane(node.mind), from === null ? 0 : from + 1);
        const here = node.kids.filter((k) => stands(nodes[k], now));
        out.push({ kind: "mind", key: id, node, lane: at, from, trunks, more, line: here.length > 0, slim: node.mind.state === "done" });
        const next = more ? trunks.concat([from]) : trunks;
        here.forEach((kid, i) => put(kid, at, next, i < here.length - 1));
    };
    const past = (id) => {
        if (!stands(nodes[id], now)) gone.push(id);
        nodes[id].kids.forEach(past);
    };
    roots.filter((r) => stands(nodes[r], now)).forEach((r) => put(r, null, [], false));
    roots.forEach(past);
    if (gone.length > 0) {
        gone.sort((a, b) => time(nodes[b].mind.lastAt) - time(nodes[a].mind.lastAt));
        const cost = gone.reduce((sum, id) => sum + (nodes[id].mind.cost || 0), 0);
        out.push({ kind: "fold", key: "fold", open: !!open, count: gone.length, cost, dots: gone.map((id) => ({ state: nodes[id].mind.state })) });
        if (open) for (const id of gone) out.push({ kind: "mind", key: id, node: nodes[id], lane: 0, from: null, trunks: [], more: false, line: false, slim: true, past: true });
    }
    return out;
}

/** Two shares of a plan's windows added up; null while neither is known. */
function share(sum, more) {
    if (!more || typeof more.fiveHourPercent !== "number") return sum;
    return { five: (sum ? sum.five : 0) + more.fiveHourPercent, week: (sum ? sum.week : 0) + (more.weekPercent || 0) };
}

/** Cost and people by tier, the tiers in their order, only those that are there. */
function tiers(minds) {
    const sums = {};
    for (const m of minds) {
        const k = tierOf(m);
        sums[k] = sums[k] || { mind: m, cost: 0, busy: 0, plan: null };
        sums[k].cost += m.cost || 0;
        sums[k].plan = share(sums[k].plan, m.plan);
        if (ACTIVE[m.state]) sums[k].busy++;
    }
    return ["0.5", "1", "1.5", "2", "3", "artist", "teacher"].filter((k) => sums[k]).map((k) => sums[k]);
}

/** A mind's cost and output with everybody's under it: the feed's own sum, else added up here. */
function team(built, id) {
    const node = built.nodes[id];
    if (node.kids.length === 0) return null;
    let cost = 0;
    let plan = null;
    const walk = (at) => {
        cost += built.nodes[at].mind.cost || 0;
        plan = share(plan, built.nodes[at].mind.plan);
        built.nodes[at].kids.forEach(walk);
    };
    walk(id);
    return Object.assign({ cost, output: null }, node.mind.rollup, { plan });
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

module.exports = { tree, rows, tiers, team, share, lane, counts, dots, home, time, tierOf, ACTIVE };