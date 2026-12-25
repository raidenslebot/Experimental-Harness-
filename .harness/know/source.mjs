// The text of a file, however it is written. What a file holds is told by what is in it: a list of endings always lacks one,
// and a Makefile or a .gitignore has none.
import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';

const HEAD = 65536, wide = (b) => (b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : '');
function binary(b) {
  const h = b.subarray(0, 8192); let odd = 0;
  if (wide(h)) return false;
  if (h.includes(0)) return true;
  for (const c of h) if (c < 9 || (c > 13 && c < 27)) odd += 1;
  return odd > h.length / 50;
}
// Null for a file without text, or none at all; undefined for a text of more than so many bytes, which nobody reads.
export function source(file, most = Infinity) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try {
    const { size } = fs.fstatSync(fd), room = Buffer.allocUnsafe(Math.min(size, HEAD)), first = room.subarray(0, fs.readSync(fd, room, 0, room.length, 0));
    if (binary(first)) return null;
    if (size > most) return undefined;
    const all = size > first.length ? fs.readFileSync(file) : first, as = wide(all);
    // Older files are written in the alphabet of their time. Read as UTF-8, every ü in them would become a question mark.
    return (as ? new TextDecoder(as).decode(all) : isUtf8(all) ? all.toString('utf8') : new TextDecoder('windows-1252').decode(all)).replace(/^\uFEFF/, '');
  } catch { return null; } finally { fs.closeSync(fd); }
}
