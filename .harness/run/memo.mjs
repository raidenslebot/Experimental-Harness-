// What a mind or a conversation has met before. One small file per fact, so that many at once don't overwrite each other.
import fs from 'node:fs';
import path from 'node:path';
import { appendLine, now, readLines, sha, STATE, withLock } from '../core/util.mjs';

export const seen = (who, key) => path.join(STATE, 'seen', String(who).replace(/[^\w-]/g, '_'), sha(key));
// or: the answer where it can't be noted that this was said. On a full disk the empty file is note enough.
export const once = (who, key, or = false) => { const f = seen(who, key); try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, key, { flag: 'wx' }); return true; } catch (e) { return e.code !== 'EEXIST' && (or || fs.existsSync(f)); } };
export const times = (who, key) => { const f = seen(who, `count ${key}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, '.'); return fs.statSync(f).size; };
export const forget = (who, key) => fs.rmSync(seen(who, key), { force: true });
// Notes for tier 1 that arise while others work, handed over with the next event of the main conversation.
const MAIL = path.join(STATE, 'mail.jsonl');
export const post = (text) => withLock('mail', () => appendLine(MAIL, { at: now(), text }));
// Handing over and writing down take turns, or a note that comes in between would be gone.
export const mail = () => (fs.existsSync(MAIL) ? withLock('mail', () => { const all = readLines(MAIL); fs.rmSync(MAIL, { force: true }); return all.map((m) => m.text).join('\n'); }) : '');
export const ERRORS = path.join(STATE, 'errors.log');
export const logError = (e, where) => { try { fs.mkdirSync(STATE, { recursive: true }); fs.appendFileSync(ERRORS, `${now()} ${where}: ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ')}\n`); } catch { /* nowhere to log */ } };
export const quiet = async (where, fn, fallback = '') => { try { return await fn(); } catch (e) { logError(e, where); return fallback; } };
