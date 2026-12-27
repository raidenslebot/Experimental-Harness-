# The harness inside the app: the design of the whole

**One idea carries all of it: a dot is a coil seen from far away.**
Every mind is a line that winds. Each real step winds it on by a notch, from the bead at its outer end (now) to its middle (its beginning). Seen from far it is a dot, and many dots lie on a coil of their own: the crew. Seen from near, the line resolves into its steps, and each step opens into what was really done. A thread joins a coil to the one it works for and runs into it without a corner. Nothing moves by itself: what moves is a step that was made.

```
 step ─ line of steps ─ coil (a mind) ─ dot ─ coil of dots (a crew) ─ dot ─ coil of crews (all projects)
        near  <───────────────────────  the same law at every size  ───────────────────────>  far
 seen from above: the pill, the list, the side area      tilted: the spiral of its history, in the large space
```

**Bead:** blue works, hollow waits for helpers, amber needs you or is silent (hollow), red failed, green done. Colour is kept for what differs. Everything else is the app's own ink, type, 28-point rows and 32-point capsules.

| Place | What the harness is there | Way in | State |
|---|---|---|---|
| Pill above the message box | The crew as a coil of dots, how many work, this hour's cost, what is left. Beside it, in another voice, what needs you | slot `composer.before` | **built** |
| What it opens | Who works for whom; what each does now; cost; the finished folded into their lead; last words, facts, results; open, stop, continue, ask tier 1 | popover | **built** |
| Warning beside the pill | Is something wrong? Always there, quiet while all is well. Opens a view of its own at the other end of the message box: tinted head, blocks instead of rows. Each problem with its cause, ask tier 1, open, stop, continue; the five most expensive at work with Stop; pause all except tier 1, let them go on. While it is open nothing changes its place, what is settled says so | popover | **built** |
| Side area | The same picture with more room, wide: branches to both sides. Money with its course over the day as fine strokes, Claude up and DeepSeek down from one line. What came out, pictures as pictures. How good: accepted, returned, by whom | `AddPanel` | next |
| Header, ring and cost | A second ring: what is left of each key, beside how full the conversation is | slot `session.header` | after |
| Under each answer in the chat | What this request set in motion: who started, who came back, cost, proof | slot `session.message.footer` | after |
| "Started / Completed" rows in the chat | The coil instead of the bar, the result and its proof in the row | **native, closed to plugins** | needs our own build |
| Helper's own page | Pill, talking to the helper | **no message box there** (only "Main session ESC") | needs our own build |
| Tabs, list of conversations | Tier 1 always first, led projects beneath, a coil each | `sidebar.section`; tab marks are **native** | partly |
| Home | "Since you were last here": finished, failed, spent, decided; the picture, wide | slot `home.main` | after |
| Notices | Only when something they asked for is done or stands still, quiet while they look | `Notifications`, `App.SetBadge` | after |
| Settings | Models open or closed, balance entry, when to warn | `AddSettingsPage` | after |
| Large space | The coils tilt up into spirals of their history; one flies from crew to mind to step by the same law, going back in time along the line | `AddWindow` or full dialog, with `ui.canvas` or a shader | last, on the same feed |

**The rows of the list:** every tier has its own lane (0.5 and 1, 1.5, 2 with artist and teacher, 3) and its tag, so the shape says the tier before a word is read. Under the name stand provider, model and effort: Claude a rounded square with C, DeepSeek a disc with D, ChatGPT a sharp square with G, always with the name, never by colour alone. At the right what was brought (code lines, files, tests) beside what it cost, leads also with their team. Who works has two lines, who is finished stands in one place at the end. On top each key with the speed money leaves at now, on which the forecast rests, and the sums by tier. What isn't known says so, with its reason behind the row.

**Plans:** ChatGPT and Grok are paid as plans. A mind, a team and a tier show their share of the 5 hours and of the week, never dollars; on top stand both windows with what is used, the speed now and when they start anew, or the reason why nobody knows.

**Still to do in the polish pass:** look at the list with the keyboard alone and with reduced motion; the row under the pointer covers its cost with the buttons, so give them their own room; pictures in the bottom line as pictures; ask tier 1 about a result; in a crowd say what a one-line worker does without hovering. **Then the side area,** in this order: since you were last here; what came out, each on its request and with its proof; quality (accepted at once, after how many rounds, returned) by person and model; money and plans over the day as fine strokes from one line.

**Rules for whoever goes on:** numbers only from `feed.js`; the form only from `coil.js`; who stands where only from `crew.js`; all sentences in `locales/en.json`. What isn't known says so. No loops for show. The app's script engine refuses values that contain themselves, so trees go by ids.

**Wanted from the feed:** for each mind the kinds of its last 60 steps as a short string, so that a coil shows what the work was made of; the request a mind belongs to; accepted or returned; how much of ChatGPT's two windows is used and when they reset; for `changed` only the minds that changed.
