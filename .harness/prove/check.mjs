// Checks a report against reality without a model: do the files, lines, quotes and names exist, was the work
// checked after the last change, and are guesses marked as guesses? It proves nothing right. It catches what is
// plainly wrong, which costs nothing and stops an invented path or name before anyone builds on it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { isText, openIndex } from '../know/index.mjs';
import { known, pathHint } from '../know/search.mjs';
import { abs, read, rel } from '../core/util.mjs';
import { checkPath } from './guard.mjs';

const BINARY = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.dds', '.tga', '.psd', '.wav', '.ogg', '.mp3', '.dll', '.exe', '.pdb', '.zip', '.pdf', '.ttf', '.db', '.bin', '.rws', '.asset', '.unity', '.prefab', '.mat', '.fbx', '.obj', '.blend']);
const isPathExt = (e) => isText(e) || BINARY.has(e);
// Words that say a thing is not there, is planned, or is being removed, so that its absence is no mistake.
const ABSENT = /\b(?:creat\w*|add(?:ed|s|ing)?|new|will|would|could|missing|absent|not exist|no longer|nonexistent|delet\w*|remov\w*|renam\w*|mov\w*|not found|no such|never|nowhere|nothing|without|lacks?|instead of|e\.g\.|example|template)\b|n't exist|\bno\b/i;
const HEDGE = /\b(?:should (?:now )?(?:work|fix|be|solve|resolve|pass)|probably|presumably|most likely|I (?:assume|believe|think|expect|suspect)|in theory|seems to|appears to|supposedly|as far as I (?:know|can tell))\b/i;
const MARKED = /\b(?:guess|hypothesis|unverified|not (?:verified|checked|tested|proven)|assumption|unproven|G-[0-9a-z]{4})\b/i;
const CLAIM = /\b(?:tests? (?:all )?pass(?:es|ed)?|all (?:tests|checks) (?:pass|are green)|build (?:succeed(?:s|ed)|passes|is green)|compiles|verified|confirmed|works (?:now|correctly|as expected))\b/i;

// References to files in a text: { raw, file, line, to, quote, context }.
export function references(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  let fence = false;
  for (const l of lines) {
    if (/^\s*(?:```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const spans = [];
    const clean = l.replace(/https?:\/\/[^\s)>\]]+/g, (u) => ' '.repeat(u.length));
    for (const m of clean.matchAll(/`([^`]+)`/g)) spans.push({ s: m[1], i: m.index, end: m.index + m[0].length, code: true });
    const bare = clean.replace(/`[^`]*`/g, (u) => ' '.repeat(u.length));
    for (const m of bare.matchAll(/(?<![\w.@+$\\/%~-])(?:%\w+%[\\/]|\$env:\w+[\\/]|[A-Za-z]:[\\/]|~[\\/]|\.{0,2}[\\/])?[\w.@+$~-]+(?:[\\/][\w.@+$()~-]+)*\.[A-Za-z][A-Za-z0-9]{0,7}(?::\d+(?:-\d+)?)?/g)) spans.push({ s: m[0], i: m.index, end: m.index + m[0].length });
    for (const sp of spans) {
      const m = /^(.*?\.([A-Za-z][A-Za-z0-9]{0,7}))(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$/.exec(sp.s.trim().replace(/[.,;]$/, ''));
      if (!m || !isPathExt(`.${m[2].toLowerCase()}`) || /[*?<>|{}"]|\$\{/.test(m[1])) continue;
      const hasSlash = /[\\/]/.test(m[1]);
      if (sp.code && /\s/.test(m[1]) && !hasSlash) continue; // a command, not a path
      if (/^(?:node|npm|python|bash|git|dotnet|powershell|cd|cat|rg|grep)\s/.test(m[1])) continue;
      if (!hasSlash && !m[3] && !sp.code) continue; // a bare word such as "Node.js"
      const next = spans.find((x) => x.code && x.i >= sp.end && /^[\s:,|()>=–—-]*$/.test(clean.slice(sp.end, x.i)));
      out.push({ raw: m[1], line: +m[3] || 0, to: +m[4] || +m[3] || 0, hasSlash, quote: m[3] && next && !/\.\w{1,7}(?::\d+)?$/.test(next.s) ? next.s : '', context: l });
    }
  }
  return out;
}

const WINDOWS = process.platform === 'win32', HOST = /^(?:[\w-]+\.)+(?:com|org|net|io|dev|ai|app|edu|gov|info|gg|co|me|tv|sh|xyz)$/i;
// A path the way this computer writes it: with the home folder and the shell's variables put in. null when nobody here can say
// whether it is there: a variable that isn't set, a web address, or a path of another kind of computer.
export function native(p) {
  if (/^~[\\/]/.test(p)) return path.join(os.homedir(), p.slice(2));
  const m = /^(?:%(\w+)%|\$env:(\w+)|\$(\w+))(?=[\\/])/i.exec(p);
  if (m) { const v = process.env[m[1] || m[2] || m[3]] || (m[3] === 'HOME' ? os.homedir() : ''); return v ? v + p.slice(m[0].length) : null; }
  const first = p.split(/[\\/]/)[0];
  if (HOST.test(first) && !fs.existsSync(abs(first))) return null;
  if (!WINDOWS) return /^[A-Za-z]:[\\/]/.test(p) ? null : p;
  return /^\/[a-z]\//i.test(p) ? `${p[1]}:${p.slice(2)}` : /^\/(?:home|Users|mnt|tmp|var|etc|usr|opt|root)\//.test(p) ? null : p;
}
// Finds the file a reference means: as written, or as the end of exactly the path somebody shortened. undefined: not to be known here.
function locate(db, ref, cwd) {
  const raw = native(ref.raw);
  if (raw === null) return undefined;
  for (const base of [cwd, null]) {
    const full = base ? path.resolve(base, raw) : abs(raw);
    if (fs.existsSync(full)) return full;
  }
  if (!db) return null;
  // A full path is that file or nothing: another file of the same name elsewhere is never put in its place.
  if (path.isAbsolute(raw) || /^[a-z]:/i.test(raw)) return null;
  const tail = raw.replaceAll('\\', '/').replace(/^\.{0,2}\//, '');
  const rows = db.prepare('SELECT path FROM files WHERE base=? LIMIT 200').all(path.posix.basename(tail).toLowerCase()).filter((f) => `/${f.path}`.toLowerCase().endsWith(`/${tail.toLowerCase()}`));
  // Several files with that name and no folder named: which one is meant is not known, so nothing is judged.
  if (rows.length > 1) return undefined;
  return rows.length ? abs(rows[0].path) : null;
}

export async function checkText(text, { cwd = '', calls = null, names = true, hedges = true, status = false } = {}) {
  const problems = [];
  if (status && !/\b(?:DONE|PARTIAL|BLOCKED|UNKNOWN)\b/.test(text)) problems.push('The report has no status. Start it with DONE, PARTIAL (say what is missing), BLOCKED (say by what) or UNKNOWN (say what would settle it). BLOCKED is a good answer; a guess handed over as done is not.');
  const cited = [];
  const db = await openIndex();
  try {
    const done = new Set();
    for (const ref of references(text)) {
      const key = `${ref.raw}:${ref.line}`;
      if (done.has(key)) continue;
      done.add(key);
      const file = locate(db, ref, cwd);
      if (file === undefined) continue;
      if (!file) {
        if (!ref.hasSlash && !ref.line) continue;
        if (ABSENT.test(ref.context.replace(ref.raw, ''))) continue;
        const near = db ? pathHint(db, ref.raw) : '';
        problems.push(`${ref.raw} does not exist.${near ? ` Did you mean ${near}?` : ''}`);
        continue;
      }
      if (!ref.line) continue;
      const guard = checkPath(file);
      if (guard?.deny || guard?.ask) continue; // a citation must not let a check read what the guard rules protect
      const src = read(file);
      if (src === null) continue;
      const lines = src.split(/\r?\n/);
      cited.push(...lines.slice(ref.line - 1, ref.to || ref.line));
      if (ref.line > lines.length || ref.to > lines.length) { problems.push(`${ref.raw}:${ref.to || ref.line} does not exist: the file has ${lines.length} lines.`); continue; }
      const squash = (s) => s.replace(/\s+/g, '');
      if (/\w\W+\w/.test(ref.quote) && /[\s(=.<]/.test(ref.quote) && !/\b(?:should|change|replace|instead|becomes|now|fix)\b/i.test(ref.context) && !squash(src).includes(squash(ref.quote.replace(/\.{3}|…/g, '')))) problems.push(`${ref.raw}:${ref.line} does not contain \`${ref.quote}\`. Line ${ref.line} reads: ${lines[ref.line - 1].trim() || '(empty)'}`);
    }
  } finally { db?.close(); }

  if (names) {
    const wanted = new Map();
    let fence = false;
    for (const l of text.split(/\r?\n/)) {
      if (/^\s*(?:```|~~~)/.test(l)) { fence = !fence; continue; }
      if (fence || ABSENT.test(l)) continue;
      for (const m of l.matchAll(/`([^`]+)`/g)) {
        const id = m[1].replace(/\(\)$/, '').trim();
        if (/^[A-Za-z_]\w*(?:(?:\.|::)[A-Za-z_]\w*)*$/.test(id) && (/[a-z][A-Z]|_|\.|::/.test(id)) && !isPathExt(path.extname(id).toLowerCase())) wanted.set(id, l);
      }
    }
    const found = wanted.size ? await known([...wanted.keys()]) : null;
    const holds = (id) => cited.some((l) => new RegExp(`(?<![\\w$])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`).test(l));
    if (found) for (const [id, ok] of found) if (!ok && !holds(id)) problems.push(`\`${id}\` appears nowhere in the indexed code. Check the name, or say that it is new or a guess.`);
  }

  if (calls) {
    const isDoc = (f) => /\.(?:md|txt|rst)$/i.test(f || '');
    const verify = config().verify.map((r) => new RegExp(r, 'i'));
    let edit = -1, check = -1, edited = '';
    calls.forEach((c, i) => {
      if (/^(?:Edit|Write|NotebookEdit|MultiEdit)$/.test(c.name) && c.ok !== false && !isDoc(c.input.file_path)) { edit = i; edited = c.input.file_path; }
      if (/^(?:Bash|PowerShell)$/.test(c.name) && c.ok && verify.some((r) => r.test(c.input.command || '')) && !/h\.mjs/.test(c.input.command || '')) check = i;
    });
    if (edit >= 0 && check < edit) problems.push(check < 0 ? `You changed ${rel(edited)} but ran no check (test, build or similar). Run one, or say plainly that the change is unchecked and why.` : `You changed ${rel(edited)} after your last check. Run the check again.`);
    else if (check < 0 && CLAIM.test(text) && !MARKED.test(text)) problems.push(`"${CLAIM.exec(text)[0]}" has no command behind it in your work. Run the check, or say that it is unchecked.`);
  }

  if (hedges) {
    let fence = false;
    const soft = [];
    for (const l of text.split(/\r?\n/)) { if (/^\s*(?:```|~~~)/.test(l)) { fence = !fence; continue; } if (!fence && HEDGE.test(l) && !MARKED.test(l)) soft.push(l.trim()); }
    if (soft.length) problems.push(`Unproven wording. Check it, or label it "guess": ${soft.map((s) => `"${s}"`).join('; ')}`);
  }
  return problems;
}
