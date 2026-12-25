# Harness panel

`/harness` in a Claude Code chat opens a panel that shows, live, what the harness of that chat's project is doing: whether it is really working, who is at work and on what, both usage limits, the score, what it stopped, and the controls it has. "Open the space" shows the same chat in the 3D space in your browser. Typing `/harness` again closes it.

Everything shown is read from the chat's own record and from the harness's files on this computer. What can't be measured is said to be missing. Nothing is sent anywhere, and nothing is added to the conversation.

| File | What it does |
| --- | --- |
| `hooks/register.js` | Opens and closes the panel, follows the chat, runs what a button asks for |
| `hooks/view.js`, `art.js`, `words.js` | The drawing, the few pictures in it, the wording |
| `see.mjs` | Reads the chat's record and the harness's files, only while the panel is open |
| `proof.mjs` | The independent check behind "Is it working?". It shares no code with the harness |
| `space.json` | Where the 3D space lies on this computer. Written by the installer |

It lives once per computer in `~/.claude/skills/harness-panel` and needs Node.js. An open chat picks it up with `/reload-plugins`.
