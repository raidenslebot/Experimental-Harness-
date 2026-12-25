import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, project, refusal, step, VALUES } from './helper.mjs';
import { learn, WINDOW, weekPlan, worked } from '../lead/week.mjs';
import { windowOver } from '../lead/usage.mjs';

const MIN = 6e4, H = 36e5, DAY = 864e5, GOAL = { full: 95, target: 95, lead: 120 };
const row = (at, f, fr, w, wr) => ({ at, five: { used: f, resets: fr }, week: { used: w, resets: wr } });

test('four readings over two windows narrow down what a window costs', () => {
  // Whole percents, as the app shows them, with the end of a window between the first two.
  const at = (h, m) => Date.UTC(2030, 0, 10, h, m), mon = Date.UTC(2030, 0, 14, 14), a = at(17, 50), b = at(22, 50);
  const rows = [row(at(16, 45), 8, a, 25, mon), row(at(18, 37), 55, b, 40, mon), row(at(18, 44), 61, b, 40, mon), row(at(18, 49), 64, b, 41, mon)];
  const c = learn(rows);
  assert.ok(c.low > 0.09 && c.low < 0.1 && c.high === 0.25, JSON.stringify(c));
  const p = weekPlan({ now: at(18, 49), week: rows[3].week, five: rows[3].five, cost: c, ...GOAL });
  assert.ok(p.range[0] > 15 && p.range[1] < 35 && p.over > 0, JSON.stringify(p));
  assert.ok(p.windows.left > 17 && p.windows.left < 18 && p.dry < p.end);
});
test('one reading, or readings too close together, say nothing instead of something guessed', () => {
  const r = 1e12 + 4 * H, w = 1e12 + 3 * DAY;
  assert.equal(learn([]), null); assert.equal(learn([row(1e12, 50, r, 30, w)]), null);
  assert.equal(learn([row(1e12, 50, r, 30, w), row(1e12 + MIN, 51, r, 30, w)]), null);
  const p = weekPlan({ now: 1e12, week: { used: 30, resets: w }, five: { used: 50, resets: r }, cost: null, ...GOAL });
  assert.equal(p.goal, 95); assert.equal(p.open, true);
});
test('limits that were changed or cleared in between are noticed, and what was measured before no longer counts', () => {
  const w = 1e12 + 3 * DAY, r = 1e12 + 4 * H, r2 = r + WINDOW;
  const before = [row(1e12, 10, r, 10, w), row(1e12 + H, 90, r, 18, w)], after = [row(r + H, 10, r2, 20, w), row(r + 2 * H, 90, r2, 36, w)];
  const c = learn([...before, ...after]);
  assert.ok(c.changed && c.low > 0.17 && c.high < 0.23, JSON.stringify(c)); assert.ok(c.since >= 1e12 + H);
  // A free reset clears both while the reset times stay.
  const d = learn([...before, row(1e12 + 2 * H, 0, r, 0, w), row(1e12 + 3 * H, 50, r, 5, w)]);
  assert.ok(!d.changed && d.low > 0.08 && d.high < 0.12, JSON.stringify(d));
});

// A week as it happens: whole percents, every few minutes, seats that weigh a little differently, use from elsewhere that
// nobody announces, and a team that goes as fast as the plan says but never faster than it can.
function live({ seed = 1, cost = 0.15, fastest = 1, off = () => false, outside = () => 0, events = [], used = 0, start = 0, plan = true }) {
  let s = seed; const random = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const T0 = 1.8e12, week = T0 + 7 * DAY, rows = [], step = 5 * MIN; let f = 0, w = used, resets = 0, top = 0, end = null, share = cost, weight = 1, blocked = 0;
  for (let now = T0 + start; now < week; now += step) {
    for (const e of events) if (now >= T0 + e.at && now < T0 + e.at + step) { if (e.clear) { f = 0; w = 0; } if (e.weight) weight = e.weight; if (e.cost) share = e.cost; }
    if (end === null && now >= week - 2 * H) end = w;
    const away = off((now - T0) / H), other = outside((now - T0) / H, random);
    if (now >= resets) { f = 0; if (away && !other) continue; resets = now + WINDOW; }
    let speed = 0;
    if (!away) {
      rows.push(row(now, Math.floor(f), resets, Math.floor(w), week));
      const cost_ = learn(rows), p = weekPlan({ now, week: rows.at(-1).week, five: rows.at(-1).five, cost: cost_, share: worked(rows, now).share, ...GOAL });
      const goal = plan ? (p.done ? 0 : p.goal) : 95, left = Math.max(1, (resets - 15 * MIN - now) / MIN);
      speed = Math.min(fastest, Math.max(0, goal - f) / left);
      if (!speed) blocked += 1;
    }
    const d = Math.min(100 - f, (speed * (0.8 + 0.4 * random()) + other) * 5 * weight), g = Math.min(d, (100 - w) / share);
    f += g; w += g * share * (0.97 + 0.06 * random()); top = Math.max(top, f);
  }
  return { end, top, rows, blocked };
}
const good = (r, name, low = 92) => assert.ok(r.end >= low && r.end <= 96.5 && r.top <= 97, `${name}: week ${r.end.toFixed(1)}%, fullest window ${r.top.toFixed(1)}%`);
test('a whole week reaches 95% two hours before its reset, whatever a window costs', () => {
  for (const cost of [0.06, 0.09, 0.15, 0.25, 0.4]) for (const seed of [1, 2, 3]) good(live({ cost, seed }), `cost ${cost}, seed ${seed}`);
});
test('it also does with nights off, use from elsewhere, a late start and a bad beginning', () => {
  good(live({ off: (h) => h % 24 > 15 }), 'nights off');
  good(live({ outside: (h, r) => (h % 24 < 6 && r() < 0.5 ? 0.15 : 0) }), 'use from elsewhere');
  good(live({ outside: (h) => (h > 60 && h < 64 ? 0.35 : 0), off: (h) => h > 60 && h < 70 }), 'a lot from elsewhere while everybody here is off');
  good(live({ start: 80 * H, used: 41 }), 'starts in the middle at 41%');
});
test('it finds back after a free reset, after a holiday offer ends, and after the limits change against each other', () => {
  good(live({ events: [{ at: 50 * H, clear: true }], cost: 0.12 }), 'free reset');
  good(live({ events: [{ at: 90 * H, weight: 2 }] }), 'everything weighs twice as much from then on');
  good(live({ events: [{ at: 70 * H, cost: 0.25 }] }), 'a window costs more of the week', 91);
});
test('without the plan the same week runs dry days before its end', () => {
  const r = live({ plan: false }), full = r.rows.find((x) => x.week.used >= 95);
  assert.ok(full && full.week.resets - full.at > 3 * DAY, 'the weeks above would prove nothing otherwise');
});
test('when even full windows can\'t use up the week, the windows are filled and it says so', () => {
  const r = live({ cost: 0.02, seed: 4 }); assert.ok(r.top > 90 && r.end < 70);
  const p = weekPlan({ now: 1e12, week: { used: 10, resets: 1e12 + 2 * DAY }, five: null, cost: { low: 0.02, high: 0.02, best: 0.02 }, ...GOAL });
  assert.equal(p.goal, 95); assert.ok(p.reach < 40); assert.equal(p.dry, null);
});

const five = (used, resets) => ({ used, resets }), say = (p) => context(p.hook('UserPromptSubmit', { prompt: 'Go on.' }));
const start = (p, role = 'worker') => refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: role, prompt: 'x' } }));
const work = (p) => refusal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_id: 'w1', agent_type: 'worker' }));
const readings = (p, list) => p.lines(p.at('.harness/state/usage.jsonl'), list.map(([at, f, fr, w, wr]) => ({ at, source: 'x', limits: { five_hour: five(f, fr), seven_day: five(w, wr) } })));
test('tier 1 hears the goal of this window, and nobody is held back unless it decided so', (t) => {
  const now = Date.now(), r = now + 4 * H, w = now + 3 * DAY, list = [[now - 50 * MIN, 0, r, 30, w], [now - MIN, 60, r, 42, w]];
  const p = project(t, {}, { values: { ...VALUES, 'week.ahead': 100 } }); readings(p, list);
  assert.equal(start(p), ''); assert.equal(work(p), '');
  const text = `${p.h(['usage'])}`;
  assert.match(text, /Goal: 2\d% \(not 95%, because of the week\)/); assert.match(text, /a whole 5-hour window costs 18 to 22% of the week/); assert.match(text, /the week is used up around/);
  assert.match(say(p), /5-hour limit 60% used, goal 2\d%.*Weekly limit 42% used, goal 95% at .*An even week lets this window go to 2\d%\. This window is at 60%, so the work is [67]\.?\d* points of the week ahead\. Go easy/);
  const q = project(t, {}, { values: { ...VALUES, 'week.ahead': 3 } }); readings(q, list);
  assert.match(start(q), /new work goes to the open outside providers first.*whoever is at work goes on.*decide week\.ahead anew/s); assert.equal(start(q, 'judge'), ''); assert.equal(work(q), '');
  assert.equal(p.errors() + q.errors(), '');
});
test('with the week ahead the output names the outside providers and larger steps, and holds no stop or wait', (t) => {
  const now = Date.now(), r = now + 4 * H, w = now + 6.5 * DAY, list = [[now - 50 * MIN, 0, r, 30, w], [now - MIN, 60, r, 42, w]];
  const forbidden = /\b(stop|stops|stopped|wait|waits|waiting|pause|pauses|rest|rests|resting|hold|holds|held|halt|halts|nobody|no more|start more|until it is back)\b/i;
  for (const ahead of [100, 3]) {
    const p = project(t, {}, { values: { ...VALUES, 'week.ahead': ahead } }); readings(p, list);
    const text = `${p.h(['usage'])}`, said = say(p);
    assert.match(text, /open outside providers first/, `week.ahead ${ahead}: the outside providers`);
    assert.match(text, /larger steps/, `week.ahead ${ahead}: the larger steps`);
    assert.doesNotMatch(text, forbidden, `week.ahead ${ahead}: no stop or wait in h usage`);
    assert.match(said, /open outside providers first/, `week.ahead ${ahead}: the line names the outside providers`);
    assert.equal(p.errors(), '');
  }
});
test('when the week has no room left for this pace, advice never tells the work to go down to 0%', (t) => {
  // Room left is so small that the even share of the current pace rounds to 0. That must not read as an order to stop.
  const now = Date.now(), rA = now - H, rB = now + 4 * H, w = now + 3 * DAY, p = project(t);
  readings(p, [[now - 6 * H, 0, rA, 20, w], [now - H - 5 * MIN, 50, rA, 30, w], [now - 3 * MIN, 90, rB, 30, w], [now - MIN, 94, rB, 31, w]]);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), null, 'tier 1 goes on');
  const text = `${p.h(['usage'])}`, said = say(p);
  assert.doesNotMatch(text, /(?:go down|Slow down) to 0%/, text);
  assert.doesNotMatch(said, /(?:go down|Slow down) to 0%/, said);
  assert.match(`${text}\n${said}`, /work goes on|larger steps|ahead of its even pace/, `${text}\n${said}`);
  assert.equal(work(p), '', 'pace advice never stops the work');
  assert.equal(p.errors(), '');
  // The week itself is nearly used up, while this window still has room: weekRoom used to answer with 0%.
  const q = project(t);
  readings(q, [[now - 6 * H, 0, rA, 80, w], [now - H - 5 * MIN, 60, rA, 92, w], [now - 20 * MIN, 0, rB, 92, w], [now - MIN, 2, rB, 94, w]]);
  const weekText = `${q.h(['usage'])}`, weekSaid = say(q);
  assert.doesNotMatch(weekText, /(?:go down|Slow down) to 0%/, weekText);
  assert.doesNotMatch(weekSaid, /(?:go down|Slow down) to 0%/, weekSaid);
  assert.equal(work(q), '', 'pace advice never stops the work');
  assert.equal(q.errors(), '');
});
test('a 5-hour window with room does not start anybody new while the week runs ahead of its even pace', (t) => {
  // The times are fixed from one moment, as the tests above do; a clock file would be refused at this offset.
  // Old code: the 5-hour room alone said "start more" here (2% used, pace under its goal), so this case fails on it.
  const FIXED = Date.now(), rA = FIXED - H, rB = FIXED + 4 * H, w = FIXED + 3 * DAY;
  const setup = (f2) => {
    const p = project(t);
    readings(p, [[FIXED - 6 * H, 0, rA, 8, w], [FIXED - H - 5 * MIN, 60, rA, 20, w], [FIXED - 20 * MIN, 0, rB, 20, w], [FIXED - MIN, f2, rB, 20, w]]);
    return p;
  };
  const ahead = setup(2), text = `${ahead.h(['usage'])}`;
  assert.doesNotMatch(text, /start more/); assert.doesNotMatch(say(ahead), /start more/);
  assert.match(text, /5-hour limit: 2% used/);
  assert.match(text, /The week runs ahead of its even pace: go down to \d+% of this pace/); assert.match(say(ahead), /runs ahead of its even pace/);
  assert.equal(ahead.errors(), '');
  // Control: the same window with less used, where the week is not ahead, still says there is room to start more.
  const room = setup(1), roomText = `${room.h(['usage'])}`;
  assert.match(roomText, /There is room for [\d.]+ times this pace: tell the managers to start more workers/);
  assert.match(say(room), /There is room for [\d.]+ times this pace/);
  assert.equal(room.errors(), '');
});
test('at the weekly goal only tier 1 works on, also when a new window has begun', (t) => {
  const now = Date.now(), w = now + DAY, p = project(t);
  readings(p, [[now - 6 * H, 20, now - H, 90, w], [now - 2 * H, 60, now - H, 95, w]]);
  assert.match(work(p), /95% of the weekly limit is used, so tier 1 carries on alone until the reset on \w+, /); assert.match(start(p), /95% of the week is reached/);
  assert.equal(p.hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), null, 'tier 1 goes on');
  assert.match(say(p), /Weekly limit 95% used, goal 95%: tier 1 works alone until/);
  assert.equal(p.errors(), '');
});
test('the weekly limit of one seat is not taken for the week', async (t) => {
  const p = project(t), now = Date.now(), at = (h) => new Date(now + h * H).toISOString();
  p.hook('PostToolUse', { tool_name: 'mcp__app__get_usage', tool_input: {}, tool_response: JSON.stringify({ windows: [{ label: 'Weekly · Fable', percentUsed: 0, resetsAt: at(70) }, { label: '5-hour limit', percentUsed: 64, resetsAt: at(4) }, { label: 'Weekly · all models', percentUsed: 41, resetsAt: at(70) }] }) });
  const l = JSON.parse(p.read('.harness/state/usage.jsonl').trim()).limits;
  assert.equal(l.seven_day.used, 41); assert.equal(l.seven_day_fable.used, 0); assert.match(`${p.h(['usage'])}`, /weekly limit for fable: 0% used/i);
  assert.match(`${p.h(['usage'])}`, /not measured yet/);
});
test('what is drawn holds the real limits, the clock, and who gave whom the work, and null where nothing is known', async (t) => {
  const now = Date.now(), p = project(t), file = () => JSON.parse(p.read('.harness/state/panel.json'));
  readings(p, [[now - 50 * MIN, 0, now + 4 * H, 30, now + 3 * DAY], [now - MIN, 60, now + 4 * H, 42, now + 3 * DAY]]);
  p.birth('m1', 'manager', 'Athena: lead'); p.birth('w1', 'worker', 'Work', { by: { agent_id: 'm1', agent_type: 'manager' } });
  p.lines(p.agentFile('w1'), [{ ...step('s', { output_tokens: 5 }, [{ type: 'text', text: 'Hm.' }]), effort: 'low' }]);
  const show = async () => { const { execFileSync } = await import('node:child_process'); execFileSync(process.execPath, ['--input-type=module', '-e', "const { refresh } = await import('./.harness/lead/panel.mjs'); refresh(true);"], { cwd: p.dir, env: { ...process.env, ...p.env } }); return file(); };
  const a = await show(), who = (id) => a.minds.find((m) => m.id === id);
  assert.equal(a.usage.percent, 60); assert.equal(a.usage.week, 42); assert.equal(a.usage.weekTarget, 95); assert.equal(a.usage.weekResets, now + 3 * DAY); assert.equal(a.usage.clockAhead, null); assert.equal(a.usage.projectShare, null);
  assert.equal(who('w1').parent, 'm1'); assert.equal(who('w1').effort, 'low'); assert.equal(who('m1').parent, null); assert.equal(who('m1').effort, null);
  p.put('.harness/state/clock.json', JSON.stringify({ at: 'x', host: 'x', offMs: -59 * MIN }));
  assert.equal((await show()).usage.clockAhead, 59 * MIN);
});
// The readings are placed by hand, relative to FAKE, the moment this case starts.
test('with the week ahead of its even pace nobody is told to start more, and no number is negative', (t) => {
  const FAKE = Date.now(), R = FAKE + 4 * DAY, F = FAKE + 2 * H;
  const cases = [
    ['five hours over the pace, week ahead', [[FAKE - 450 * MIN, 10, FAKE - 200 * MIN, 20, FAKE + 5591 * MIN], [FAKE - 300 * MIN, 40, FAKE - 200 * MIN, 24, FAKE + 5591 * MIN], [FAKE - 220 * MIN, 60, FAKE - 200 * MIN, 28, FAKE + 5591 * MIN], [FAKE - 5 * MIN, 2, FAKE + 295 * MIN, 43, FAKE + 5591 * MIN], [FAKE, 8, FAKE + 295 * MIN, 45, FAKE + 5591 * MIN]], null],
    ['five hours empty, week ahead', [[FAKE - 30 * MIN, 0, F, 60, R], [FAKE - MIN, 0, F, 62, R]], /Nothing is being used right now\./],
    ['both with room', [[FAKE - 148 * MIN, 8, FAKE - 175 * MIN, 25, FAKE + 5591 * MIN], [FAKE - 148 * MIN, 55, FAKE - 55 * MIN, 40, FAKE + 5591 * MIN], [FAKE - 141 * MIN, 61, FAKE - 55 * MIN, 40, FAKE + 5591 * MIN], [FAKE - 136 * MIN, 64, FAKE - 55 * MIN, 41, FAKE + 5591 * MIN], [FAKE - 30 * MIN, 1, FAKE + 270 * MIN, 41, FAKE + 5591 * MIN], [FAKE, 2, FAKE + 270 * MIN, 41, FAKE + 5591 * MIN]], /There is room for [\d.]+ times this pace: tell the managers to start more workers\./],
  ];
  for (const [name, list, want] of cases) {
    const p = project(t, {}, { values: { ...VALUES, 'week.ahead': 100 } });
    readings(p, list);
    const text = `${p.h(['usage'])}`, prompt = context(p.hook('UserPromptSubmit', { prompt: 'Go on.' }));
    assert.doesNotMatch(text, /(?:^|\s)-\d[\d.]*%|-\d[\d.]* more/, `${name}: no negative number in h usage`);
    assert.doesNotMatch(prompt, /(?:^|\s)-\d[\d.]*%|-\d[\d.]* more/, `${name}: no negative number in the prompt line`);
    if (name === 'both with room') { assert.match(prompt, want); assert.doesNotMatch(text, /ahead of its even pace/); continue; }
    assert.doesNotMatch(prompt, /start more|Start managers|room for|tell the managers/, `${name}: prompt must not tell to start more`);
    assert.doesNotMatch(text, /start more|Start managers|room for|tell the managers/, `${name}: h usage must not tell to start more`);
    if (want) {
      assert.match(text, /ahead of its even pace/, `${name}: h usage says why`);
      assert.match(prompt, /ahead of its even pace|Too fast|Nothing is being used/, `${name}: prompt says why`);
      assert.match(text, want, `${name}: the window line`);
    }
  }
});

// The window line is tested directly with a given goal: with the week ahead, the goal can stay at what is used already.
test('the window is over its even pace only while the use is above the line that the goal sets', () => {
  const now = Date.now(), at = (used, target, room = 1) => windowOver({ l: { used, resets: now + 295 * MIN }, target, lead: 120, minutes: 180, room });
  assert.equal(at(20, 60), 'The window is 18.33 points over its even pace, which is 1.67% now.');
  assert.equal(at(5, 3), 'The window is 4.92 points over its even pace, which is 0.08% now.');
  assert.equal(at(1, 60), '');
  assert.equal(at(20, 60, 0), '');
});
