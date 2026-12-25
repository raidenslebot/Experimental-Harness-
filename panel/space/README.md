# The harness space

One drawing for every place that shows it: the panel in the app, and any page. It knows nothing about the app, reads
nothing by itself and gets plain facts.

- `harness-space.js`: all of it in one file, `HarnessSpace`. Nothing else has to be loaded. Made by `node build.mjs`.
- `index.html`: runs it by itself with the made-up chat of `sample.json`.
- `src/`: the same code in parts. `turn.js` looks from the space to the screen, `space.js` says where everything stands and
  what the picture consists of, `words.js` writes times and amounts. The panel uses these same three files.
- `live.js`: draws it on a canvas for a page, with mouse, touch, wheel and keys.

## Use

```js
const space = HarnessSpace.mount(element, { data, onPick, onStretch })
space.set(data)            // new facts; what is picked and where one looks from stay
space.pick({ who, from })  // the same as a press, for a list beside it; null shows everything again
space.zoom(1.4); space.all(); space.end()
```

`onPick(p)` says what was pressed: `null` for everything, else `{ who, from }`.

| who | what it is | from |
|---|---|---|
| `lead` | tier 1 | a step or a message of yours, by its key |
| a mind's id | one mind | one of its steps |
| `k:a>b` | the link between two | one hand-off, message or answer |
| `f:a~b` | two who met in the same files | |
| `b:id` | a group of minds that began close together | |

For the lists beside it: `space.facts()` holds `links` (`{ a, b, list }`, `list` in order), `ties`, `by` and `lead`, and
`HarnessSpace.common(facts, a, b)` gives the files two have in common, those both changed first, with who did what when.

## The facts

```js
{
  now,        // the moment the facts are from, in ms. For a live page give clock: () => Date.now() as well
  zone,       // minutes from UTC, for the times that are written out
  state,      // tier 1: 'work', 'wait' (for the person) or 'rest'
  at,         // which stretch is shown, null for the newest
  stretches,  // [{ from, to, steps }] in order: the chat parted at its long pauses
  minds,      // [{ id, name: null where nobody gave one, tier: 2 | 3, parent: id | null, task, first, last, steps, failed,
              //    state: 'work' | 'done' | 'gone' | 'rest' | 'bank', now, trouble }]
  lead,       // steps of tier 1: [at, end | null, kind, words, failed 0 | 1, place, answer, key, outcome | null]
              //   kind: 'you' (a message of the person), 'read', 'search', 'write', 'run', 'hand', 'says'
  talks,      // [{ id, t, from, to, kind: 'task' | 'message' | 'answer', text }], 'lead' is tier 1.
              //   words: optional, the full text, for the list beside it
  files,      // [{ f, list: [[who, t, 'r' | 'w', key]] }] files that more than one opened, list in order
  steps,      // optional, Map of a mind's id to its steps in the form of lead: wound around it when it is picked
}
```

A step that is still running has no end. `place` and `answer` may be null; they only lead back to the record.

## What it draws

Higher is newer. In the middle the steps of tier 1, around it whoever was given something, at the height of the moment it
began. An arrow on a thread is one hand-off, message or answer and points to whom it went. A thin yellow line with a sheet of
paper is never a hand-off: two met in the same file. By itself it shows only where both changed the file while both were at
work; looking at one mind brings out all of its own. With many minds the finished ones gather in groups, and earlier stretches
lie below as plates.
