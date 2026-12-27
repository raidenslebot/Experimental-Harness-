// The one form the harness is drawn with, at every size.
//
// A mind is a line that winds: every real step winds it on by a notch, from the bead at its outer
// end (now) to its middle (its beginning). Many minds are dots on the same coil: a dot is a coil
// seen from far away. A thread joins a coil to the one it works for and runs into it without a
// corner, so who works for whom is one line. Nothing here moves by itself: a coil changes only when
// a step was really made.
//
// Pure geometry, no host calls: every function returns shapes for `ui.canvas`.

const TAU = Math.PI * 2;
const LEFT = Math.PI;
/** The ink of a thread on which nothing moves. */
const THREAD = "surface-4";

/** The angle at which `length` of an Archimedean line r = a * angle has been wound. */
function wound(length, a) {
    let th = Math.sqrt((2 * length) / a);
    for (let k = 0; k < 4; k++) {
        const root = Math.sqrt(1 + th * th);
        th -= ((a / 2) * (th * root + Math.log(th + root)) - length) / (a * root);
    }
    return th;
}

/** `n` places on a coil, the first in the middle, the last at `entry`, `gap` apart, `pitch` between turns. */
function places(n, pitch, gap, entry) {
    const a = pitch / TAU;
    const angles = [];
    for (let i = 0; i < n; i++) angles.push(wound(gap * (i + 0.55), a));
    const turn = entry - (n > 0 ? angles[n - 1] : 0);
    return angles.map((th) => [a * th * Math.cos(th + turn), a * th * Math.sin(th + turn)]);
}

/** How far a coil with room for `max` has grown after `steps`: quickly at first, never quite full. */
function grown(steps, max) {
    const least = Math.min(2.6, max * 0.32);
    return least + (max - least) * (1 - Math.exp(-Math.max(0, steps) / 42));
}

const r2 = (v) => Math.round(v * 100) / 100;

/** The line of one mind: from its bead at the left, inwards. */
function line(cx, cy, radius, pitch) {
    const a = pitch / TAU;
    const end = radius / a;
    const count = Math.max(8, Math.ceil(end / 0.32));
    const points = [];
    for (let i = count; i >= 1; i--) {
        const th = (end * i) / count;
        const at = th - end + LEFT;
        points.push([r2(cx + a * th * Math.cos(at)), r2(cy + a * th * Math.sin(at))]);
    }
    return points;
}

// What a state looks like: the ink of its line and its bead. Colour is kept for what differs.
const LOOKS = {
    working: { ink: "icon-base", bead: "status-info", hollow: false },
    waiting: { ink: "icon-weak", bead: "icon-weak", hollow: true },
    human: { ink: "icon-weak", bead: "status-warning", hollow: false },
    silent: { ink: "icon-weaker", bead: "status-warning", hollow: true },
    failed: { ink: "icon-weaker", bead: "status-danger", hollow: false },
    done: { ink: "surface-4", bead: "status-success", hollow: false },
    unknown: { ink: "surface-4", bead: "icon-weaker", hollow: true },
};
const look = (state) => LOOKS[state] || LOOKS.unknown;

function bead(x, y, size, of, behind) {
    return of.hollow
        ? { kind: "circle", center: [r2(x), r2(y)], radius: size - 0.45, fill: behind, stroke: of.bead, strokeWidth: 1.2 }
        : { kind: "circle", center: [r2(x), r2(y)], radius: size, fill: of.bead };
}

/** One mind at `cx, cy` with room for `max`. Returns its shapes and where its line begins. */
function mind(cx, cy, max, steps, state, behind) {
    const of = look(state);
    const radius = grown(steps, max);
    const pitch = max < 10 ? 3.3 : max < 14 ? 3.7 : 4.6;
    const at = [cx - radius, cy];
    const shapes = [];
    if (max < 20) {
        shapes.push({ kind: "polyline", points: line(cx, cy, radius, pitch), color: of.ink, width: 1.05, cap: "round", join: "round" });
    } else {
        // Close enough to see that the line is made of steps.
        const p = 5.2;
        const count = Math.max(2, Math.min(steps, Math.floor(Math.PI * Math.pow(radius / p, 2))));
        const dots = places(count, p, p, LEFT);
        for (let i = 1; i < count; i++) {
            const [ax, ay] = dots[i - 1];
            const [bx, by] = dots[i];
            const age = count - 1 - i;
            shapes.push({
                kind: "line",
                from: [r2(cx + ax + (bx - ax) * 0.2), r2(cy + ay + (by - ay) * 0.2)],
                to: [r2(cx + bx - (bx - ax) * 0.2), r2(cy + by - (by - ay) * 0.2)],
                color: age < 3 ? "icon-strong" : age < 9 ? "icon-base" : age < 24 ? "icon-weak" : age < 60 ? "icon-weaker" : "surface-4",
                width: 1.5,
                cap: "round",
            });
        }
        if (count > 0) at[0] = cx + dots[count - 1][0];
    }
    shapes.push(bead(at[0], cy, max < 10 ? 2 : max < 20 ? 2.3 : 3.2, of, behind || "bg-base"));
    return { shapes, at, radius };
}

/** Many minds as dots on one coil, the first in the middle. `dots`: `{ state, fresh }`. */
function crew(size, dots) {
    const c = size / 2;
    const n = dots.length;
    if (n === 0) return [{ kind: "circle", center: [c, c], radius: size * 0.3, stroke: "icon-weaker", strokeWidth: 1.1 }];
    // The dots share the room: few are large and apart, many are small and close.
    const pitch = Math.min(size * 0.26, (c - 0.6) / Math.sqrt((n + 1.2) / Math.PI));
    const dot = pitch * (size < 24 ? 0.34 : 0.3);
    return places(n, pitch, pitch, -Math.PI * 0.75).map(([x, y], i) => {
        const { state, fresh } = dots[i];
        const at = [r2(c + x), r2(c + y)];
        if (state === "failed") return { kind: "circle", center: at, radius: dot * 1.15, fill: "status-danger" };
        if (state === "silent" || state === "human") return { kind: "circle", center: at, radius: dot * 1.15, fill: "status-warning" };
        if (state === "working") return { kind: "circle", center: at, radius: dot * (fresh ? 1.35 : 1.1), fill: fresh ? "status-info" : "icon-strong" };
        if (state === "waiting") return { kind: "circle", center: at, radius: dot, fill: "icon-weak" };
        return { kind: "circle", center: at, radius: dot * 0.86, fill: "surface-4" };
    });
}

/**
 * The threads of one row. `trunks` are the leads above whose line goes on past this row, `from` is
 * the lead's place, `to` where the row's own coil begins. The thread leaves the lead's line and
 * arrives at the coil from above, in the direction in which the coil winds on.
 */
function threads(h, trunks, from, to, more, live) {
    // Solid inks: where two pieces meet, a translucent one would show a speck.
    const shapes = [];
    for (const x of trunks) shapes.push({ kind: "line", from: [x, 0], to: [x, h], color: THREAD, width: 1 });
    if (from != null) {
        const [x, y] = to;
        if (more) shapes.push({ kind: "line", from: [from, 0], to: [from, h], color: THREAD, width: 1 });
        shapes.push({
            kind: "path",
            d: `M ${from} 0 C ${from} ${r2(y * 0.62)} ${r2(x)} ${r2(y * 0.3)} ${r2(x)} ${r2(y)}`,
            stroke: live ? "icon-weaker" : THREAD,
            strokeWidth: 1,
        });
    }
    return shapes;
}

/** The room a handful of dots needs, so that a thread ends where they begin. */
const handful = (n) => Math.min(15, Math.round(5 + 3.4 * Math.sqrt(n - 1)));

module.exports = { mind, crew, threads, handful, places, grown, look, THREAD };