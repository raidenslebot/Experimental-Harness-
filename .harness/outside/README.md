# Minds outside the conversation

`keeper.mjs` is one process that owns every mind as a process of its own. A stop, or the end of the leading conversation, reaches none of them. The off switch reaches all of them at once, also when the keeper hangs.

| | |
|---|---|
| `node keeper.mjs hand <folder> <name> "<work>" --role <role>` | gives work and starts whatever is not running yet |
| `node keeper.mjs list <folder>` | who there is, what they do, what waits and why |
| `node keeper.mjs look <folder>` | the same as JSON with each mind's task, last steps, context size and cost, for a display; it starts nothing and is right also when the keeper hangs |
| `node keeper.mjs news <folder> --wait <seconds>` | ends as soon as a report comes; run it in the background to be woken by it |
| `node keeper.mjs effort <folder> <name> <level>` | how hard one works from its next message on; the mind lives on and nothing is read again |
| `node keeper.mjs stop <folder> <name>` | ends one mind and keeps what it knows |
| `node keeper.mjs off <folder>`, or `off.cmd` | ends everything; nothing starts again until `on` |

- `<folder>/config.json` decides every number. A missing one is named, never guessed.
- A crashed mind comes back with all it knew and is told to look at what is already done. After the allowed tries it stays down and says so.
- A mind that starts helpers of its own reports only once they have all answered.
- Before anything is ended, its number and the moment it began must both match. On Windows that holds for every child too.
- A keeper that breaks starts itself again if `back` is true; otherwise the next command starts it. After the computer was off, nobody goes on alone: interrupted work is reported.
- `effort` in the config gives each role its level. `ceiling` names a file `{"effort": "medium"}` with the level of the leading conversation, and nobody works above it, helpers of a mind included. When it comes down, minds at work follow within about a second. If it can't be read, everybody works at the lowest level.
- `pace` in the config names a file `{"run": 3, "why": "...", "until": <milliseconds or null>}`. It limits new starts only. If it can't be read, nobody starts.
- Only the holder of the key in `door.json` gets in. Every program of the same user can read that file, minds included, so keep them away from it.
- No mind works without permission checks. `HARNESS_MIND` and `HARNESS_ROLE` mark each one.

`node --test keeper.test.mjs` runs the real program against a scripted model (Linux and macOS). `node live.mjs <program>` runs everything once against the real service, on any system.
