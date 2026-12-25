// The way out. It needs nothing else of the harness, so it also works when the harness itself is broken.
//   node .harness/off.mjs            off: from the next step on the app asks the harness nothing, in open conversations too
//   node .harness/off.mjs on         on again
//   node .harness/off.mjs working    whether it really works, read from the app's own records
//   harness lead                     written in a chat: that chat leads the project, where only one does (lead/leader.mjs)
//   node .harness/off.mjs said       a hook: the human writes "harness off", "harness on" or "harness working" in the chat
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HOME = process.env.HARNESS_HOME || import.meta.dirname, ROOT = process.env.HARNESS_ROOT || path.dirname(HOME), STATE = process.env.HARNESS_STATE || path.join(HOME, 'state'), KEPT = path.join(STATE, 'silent'), SILENT = path.join(STATE, 'silent.json');
const APP = path.join(ROOT, '.claude'), SETTINGS = path.join(APP, 'settings.json'), SERVERS = path.join(ROOT, '.mcp.json'), MOD = path.join(APP, 'skills', 'harness-force');
const json = (f) => { const t = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '') : '{}'; try { return JSON.parse(t); } catch { throw new Error(`${path.relative(ROOT, f)} can't be read. Mend or remove it, then try again.`); } };
// Written beside it and then put in its place, so that nobody ever reads half a file.
const put = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); try { fs.writeFileSync(`${f}.new`, `${JSON.stringify(v, null, 2)}\n`); fs.renameSync(`${f}.new`, f); } catch (e) { fs.rmSync(`${f}.new`, { force: true }); throw e; } };
const ours = (h) => /\.harness[\\/]|"server":"h"/.test(JSON.stringify(h)), words = (h) => /off\.mjs/.test(JSON.stringify(h));
const move = (a, b) => { if (!fs.existsSync(a)) return; fs.rmSync(b, { recursive: true, force: true }); fs.mkdirSync(path.dirname(b), { recursive: true }); fs.renameSync(a, b); };

export const isOff = () => fs.existsSync(SILENT);
export function off() {
  const was = isOff(), left = []; let some = false;
  // The mark comes first. It counts by being there, so it needs no room even on a full disk, and from here on every event
  // passes, whatever becomes of the rest.
  try { put(SILENT, { at: new Date().toISOString() }); } catch { fs.closeSync(fs.openSync(SILENT, 'a')); }
  const take = (what, fn) => { try { some = fn() || some; } catch (e) { left.push(`${what} (${e.message})`); } };
  take('.claude/settings.json', () => {
    const s = json(SETTINGS), hooks = {}; if (was && !JSON.stringify(s.hooks || {}).includes('h.mjs') && s.outputStyle !== 'harness') return false;
    // Everybody else's hooks stay, and so does the one that listens for "harness on".
    for (const [event, groups] of Object.entries(s.hooks || {})) { const keep = groups.map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !ours(h) || words(h)) })).filter((g) => g.hooks.length); if (keep.length) hooks[event] = keep; }
    const { hooks: _, outputStyle, ...rest } = s; put(SETTINGS, { ...rest, ...(outputStyle && outputStyle !== 'harness' ? { outputStyle } : {}), hooks }); return true;
  });
  take('.mcp.json', () => { const m = json(SERVERS), { h, ...servers } = m.mcpServers || {}; if (h) put(SERVERS, { ...m, mcpServers: servers }); return !!h; });
  take('.claude/skills/harness-force', () => { const there = fs.existsSync(MOD); move(MOD, path.join(KEPT, 'harness-force')); return there; });
  if (left.length) return `The harness is off: from the next step on it lets everything pass. These parts of it could not be taken out yet: ${left.join('; ')}. Once that is mended, write again: harness off`;
  if (was && !some) return 'The harness is off already. To switch it on again, write in the chat: harness on';
  return 'The harness is off. From the next step on nothing of it runs here, also in chats that are open. Everything it learned stays where it is. To switch it on again, write in the chat: harness on';
}
export function on() {
  const was = isOff();
  fs.rmSync(SILENT, { force: true });
  move(path.join(KEPT, 'harness-force'), MOD);
  const r = spawnSync(process.execPath, [path.join(HOME, 'h.mjs'), 'repair'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) { if (was) off(); return `The harness could not be switched on, so it stays off: ${(r.stderr || r.stdout || r.error?.message || 'no answer').trim().split('\n').slice(0, 3).join(' ')}`; }
  return 'The harness is on. It leads from your next message on.';
}
const SIGN = { works: 'OK      ', quiet: 'quiet   ', look: 'LOOK    ', off: 'OFF     ', wrong: 'WRONG   ' }, VERDICT = { fine: 'The harness works.', partly: 'The harness works, with parts of it off or in need of a look.', wrong: 'Something is wrong.', deaf: 'The harness does not hear everything, so it cannot be trusted right now.', off: 'The harness is not connected: nothing it says is enforced here.' };
export function working() {
  if (isOff()) return 'The harness is switched off. To switch it on again, write in the chat: harness on';
  const r = spawnSync(process.execPath, [path.join(HOME, 'proof.mjs'), ROOT], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 2 ** 26 });
  let p; try { p = JSON.parse(r.stdout); } catch { return `The check itself failed: ${(r.stderr || r.error?.message || 'no answer').trim().split('\n').slice(0, 3).join(' ')}`; }
  const rank = Object.keys(SIGN).reverse();
  return [VERDICT[p.verdict] || p.verdict, '', ...[...p.checks].sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state)).map((c) => `${SIGN[c.state] || c.state} ${c.title}: ${c.line}`), '', 'Read from the app\'s own records, not from what the harness says about itself.'].join('\n');
}
const ASKED = /^\s*harness\s*[,:]?\s*(on|off|working|lead)\s*[?!.]*\s*$/i;
export const asked = (text) => ASKED.exec(text || '')?.[1].toLowerCase() || '';
// The conversation in which the human writes this leads from now on. The others keep working, behind the guards alone.
export function lead(session) {
  if (!session) return 'Write it in the chat that should lead.';
  const f = path.join(STATE, 'leader.json'), mark = path.join(STATE, 'conversations', `${session}.json`);
  if (json(f).session === session) return 'This chat leads already.';
  put(f, { session, at: new Date().toISOString() }); if (fs.existsSync(mark) && json(mark).how === 'guest') fs.rmSync(mark);
  return 'This chat leads the project from your next message on. Every other chat of this folder works as usual, behind the same guards.';
}
const DO = { off, on, working, lead };
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const what = process.argv[2] || 'off';
  // What tier 1 writes to a mind in a process of its own is not the human's word.
  if (what === 'said' && process.env.HARNESS_SEAT) process.exit(0);
  if (what === 'said') {
    let word = '', who = ''; try { const i = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}'); if (!i.agent_id) { word = asked(i.prompt); who = i.session_id; } } catch { /* not for us */ }
    let answer = ''; if (word) try { answer = DO[word](who); } catch (e) { answer = e.message; }
    // The message ends here: the answer costs nothing and nobody has to act on it.
    if (answer) process.stdout.write(JSON.stringify({ decision: 'block', reason: answer }));
  } else if (DO[what]) { try { console.log(DO[what]()); } catch (e) { console.log(e.message); process.exitCode = 1; } } else { console.log('node .harness/off.mjs [off | on | working]'); process.exitCode = 1; }
}
