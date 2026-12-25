# Harness panel, version 3.0.0 (2026-12-25, 04:45 UTC)

A mod for Claude Code: `/harness` opens a pane beside the chat that shows, live and only from the chat's own records, what the harness of that chat does. The 3D space of the chat is drawn inside the pane.

## What is where
- `harness-panel/`: the mod. `hooks/register.js` glue and state, `hooks/view.js` everything in words, `hooks/stage.js` camera and state of the space for each chat, `hooks/space.js` world and picture (`gather`, `build`, `shapes`, `paint`), `hooks/turn.js` the moving half (a Client module, must stay without imports), `hooks/art.js`, `hooks/words.js`, `see.mjs` the reader (own process, only while the panel is open), `proof.mjs` the harness's own check with one correction (see Open).
- `space/`: the same drawing as a part of its own for any web page. `README.md` says which data it takes, `index.html` runs by itself, `node space/build.mjs` builds it again from the mod's `space.js` and `turn.js`. Neutral made-up sample.
- `check/`: `stand.mjs` stands in for the app, `serve.mjs`/`drive.mjs` show it in a real browser and press things, `live-project.mjs <harness checkout>` makes a real harness project, `large.mjs` makes a chat of 1,000 minds and 600 MB, `test.mjs` and `space.test.mjs` are the tests.
- `harness-panel.zip`, `paste.txt`, `undo.txt`: made by `bash pack.sh`. The paste carries size and SHA-256 of the zip, so a new zip always needs its new paste. `install.ps1` and `undo.ps1` are inside the zip. It installs to `%USERPROFILE%\.claude\skills\harness-panel`, then `/reload-plugins`, then `/harness`.

## How the space works
The picture at rest is one SVG. Exactly over it lies the moving half, which sees the pointer, shows what is pointed at, and draws the space as points while it turns or flies. When it stands still it reports its camera, the hook draws the SVG anew, and the moving half turns clear. If the moving half never answers (6 s) or breaks, buttons turn the picture instead. Height is time, newer is higher. Pick forms: `lead`, a mind's id, `b:` group, `k:a>b` link between two, `f:a~b` two that met in a file.

## How to test
`claude plugin validate harness-panel`
`node check/test.mjs <checkout of the harness, branch claude/stage1>`: 20 tests, about a minute.
`node check/space.test.mjs <checkout>`: 12 tests, about half a minute.
`node check/live-project.mjs <checkout> | tail -1 > proj.json`, `node check/large.mjs proj.json large.json 1000 600`, `node check/drive.mjs out/ large.json '{"columns":70,"height":1500,"theme":"dark","settle":2500}' shot:whole node:mind/5 shot:mind`: pictures. `check/` expects the app's published types at /home/user/ref/types.d.ts and Playwright's Chromium.
`node --check` misses doubled names in ES modules: import the file instead, or use `claude plugin validate`.

## What works, and where it was seen
All on Linux, in the stand-in, with real files and the real reader: 32 of 32 tests; 1,000 minds, 590 MB and three days show in under a second; dark and light at 520 px; the full window, dark. At rest reads as at rest; a real gap still warns; local commands are no steps.

Install: the paste put version 3 in place from its zip in PowerShell 7 on Linux with a made-up C: drive, and a second run changed nothing. `undo.ps1` is the same file that was tried with version 1; it was not run again with version 3.

## Never run
Windows, Windows PowerShell 5.1, Claude Desktop with this version. Round 1 did open in Claude Desktop. Watch first: does the moving half show and take the pointer, does the SVG lie exactly under it, does "Full window" fill the window.

## Open, each with its next step
1. No fresh eye has judged the look yet. Next: give the pictures and the user's own words to someone who has not seen the work, then mend.
2. The full window in light, and the list of older stretches ("The whole chat"), were built and pass the tests, but nobody looked at their newest pictures. Next: `drive.mjs` with `"placement":"full","columns":150,"theme":"light"` and `press:days`.
3. `proof.mjs` differs from the harness's own copy in one check: "it heard the newest step" warns only when steps came after the harness's last sign of life, because the app leaves a mark only where the harness had something to say. Next: bring that change into the harness itself.
4. The two public pages still show the old drawing. Next: feed them `space/harness-space.js` after its `README.md`.
5. Not in yet: effort controls, project share, a list of chats, moving between chats from the panel.
