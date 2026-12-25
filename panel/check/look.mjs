// node look.mjs OUT columns light|dark [button,button,...]   draws the panel of a freshly made real project
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { app, html } from './stand.mjs'
const [,, out, cols = '64', theme = 'dark', presses = ''] = process.argv, P = JSON.parse(fs.readFileSync('/tmp/proj.json', 'utf8'))
const a = await app({ dir: '/home/user/panel/harness-panel', cwd: P.cwd, record: P.record, session: P.session, columns: +cols, env: { CLAUDE_CONFIG_DIR: P.app, HARNESS_SPACE_DIR: '/tmp/space-look' }, usage: [{ kind: 'five_hour', percentUsed: 65, resetsAt: new Date(Date.now() + 3e6 * 3).toISOString() }] })
try { await a.begin(); await a.type(); await a.until((t) => /found it working|Not fully|not connected/.test(t)); for (const k of presses.split(',').filter(Boolean)) { await a.press(k); await new Promise((r) => setTimeout(r, 400)) }
  const w = Math.round(+cols * 7.4); fs.writeFileSync(out + '.html', html(await a.pane(), w, theme !== 'light')); fs.writeFileSync(out + '.txt', await a.text()); console.log(execFileSync('node', ['/home/user/tools/shot.mjs', out + '.html', out + '.png', String(w), '40', '1.4'], { encoding: 'utf8', cwd: '/home/user/tools' })) } finally { a.end() } process.exit(0)
