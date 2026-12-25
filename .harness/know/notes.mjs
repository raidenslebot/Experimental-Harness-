// Digests of files. Whoever reads a large file leaves two lines about it, so the next one doesn't have to read it again.
// A digest is tied to the file's content and is withheld once the file changes.
import path from 'node:path';
import { abs, appendLine, cost, LEDGER, now, Problem, read, readLines, rel, sha, withLock } from '../core/util.mjs';

const FILE = path.join(LEDGER, 'notes.jsonl');
export function addNote(p, text) {
  const src = read(abs(p));
  if (src === null) throw new Problem(`${p} does not exist or can't be read as text.`);
  if (!text) throw new Problem('Give the digest: what the file is for and where the important parts are, with line numbers.');
  if (cost(text) >= cost(src)) throw new Problem('The digest is longer than the file.');
  withLock('notes', () => appendLine(FILE, { at: now(), path: rel(p), sha: sha(src), text }));
  return `Saved for ${rel(p)}. Whoever opens it next gets this first.`;
}
// The newest digest that still matches the file. One written for an older version is withheld: stale notes mislead more than none.
export function noteText(p) {
  const key = rel(p);
  const rows = readLines(FILE).filter((x) => x.path === key);
  if (!rows.length) return '';
  const src = read(abs(p));
  const h = src === null ? '' : sha(src);
  const fresh = rows.findLast((x) => x.sha === h);
  return fresh ? `Digest: ${fresh.text}` : '';
}
