// Reading only what matters, and never a path that somebody guessed.
import fs from 'node:fs';
import path from 'node:path';
import { cost, read, rel, ROOT, short } from '../../core/util.mjs';
import { value } from '../../core/values.mjs';
import { isText, openIndex } from '../../know/index.mjs';
import { likelyPaths, outlineOf, pathHint } from '../../know/search.mjs';
import { count } from '../../lead/meter.mjs';
import { once } from '../memo.mjs';

export async function before(e) {
  if (!['Read', 'Edit'].includes(e.tool)) return null;
  const f = e.args.file_path;
  if (!f) return null;
  if (!fs.existsSync(f)) {
    const db = await openIndex(); let hint = '', only = null;
    if (db) try { hint = pathHint(db, f); const all = likelyPaths(db, f), sure = value('match.sure'); if (sure !== null && all.length && all[0].s >= sure && !(all[1] && all[1].s === all[0].s && all[1].f === all[0].f)) only = path.resolve(ROOT, all[0].path); } finally { db.close(); }
    // Only one file can be meant: it is opened right away, and the mind hears where it really is.
    if (only && e.tool === 'Read' && fs.existsSync(only)) { count('path-fixed'); e.notes.push(`${rel(f)} does not exist. This is ${rel(only)}, the only file it can mean.`); return { input: { ...e.args, file_path: only } }; }
    if (e.tool === 'Edit') return hint ? { kind: 'path-hint', deny: `${rel(f)} does not exist. The closest real path: ${hint}` } : null;
    return { kind: 'path-hint', deny: `${rel(f)} does not exist. ${hint ? `The closest real path: ${hint}` : 'Nothing with a similar name is indexed.'} Look paths up instead of guessing them: h path "<part of the name>"` };
  }
  const most = value('read.outline');
  if (e.tool !== 'Read' || most === null || e.args.offset || e.args.limit || e.args.pages || !fs.statSync(f).isFile() || !isText(path.extname(f).toLowerCase())) return null;
  const size = cost(read(f) || '');
  if (size <= most || !once(e.who, `outline ${path.resolve(f)}`)) return null;
  const db = await openIndex();
  if (!db) return null;
  let text = null;
  try { text = outlineOf(db, rel(f), value('answer.size') ?? most); } finally { db.close(); }
  if (!text) return null;
  count('outline', { saved: size - cost(text) });
  return { kind: 'outline-shown', deny: `Not an error, an outline instead of ${short(size)} tokens:\n${text}\nRead the lines that matter (offset and limit), or print one declaration: h show "<Owner.Name>". The same call again reads the whole file.` };
}
