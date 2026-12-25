// The eyes gate: a picture reaches the human only after a fresh mind has ranked the new one above the best one the human marked.
// The judge sees neutral names; the map from name to picture lives in the ledger, and every record is append only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appendLine, LEDGER, now, readJson, readLines, rel, ROOT, sha, STATE } from '../core/util.mjs';
import { PROJECT_FILE } from '../core/config.mjs';

export const DIR = path.join(LEDGER, 'eyes'), SHOWN = path.join(STATE, 'eyes');
const PLACED = path.join(DIR, 'placed');
const RETURNED = path.join(DIR, 'returned.jsonl'), MARKS = path.join(DIR, 'marks.jsonl'), VERDICTS = path.join(DIR, 'verdicts.jsonl'), ASKS = path.join(DIR, 'asks');
const SAMPLES = path.join(DIR, 'samples.jsonl');
const PICTURE = /\.(png|jpe?g|gif|webp|svg|html?)$/i;
export const isPicture = (f) => PICTURE.test(String(f));
export const settings = () => readJson(PROJECT_FILE, {})?.eyes || {};
export const marks = () => readLines(MARKS);
// The gate is on as soon as the project declares states or records for what is shown, even before any mark. Nothing declared means silence.
export const gated = () => marks().length > 0 || (settings().states || []).length > 0 || (settings().records || []).length > 0;
// A verdict whose key has a valid no is left out: a no beats a yes.
export const passing = () => { const v = readLines(VERDICTS), noKeys = new Set(v.filter((x) => !x.pass).map((x) => x.key)); return new Set(v.filter((x) => x.pass && !noKeys.has(x.key)).flatMap((x) => x.shas)); };
export const markShas = () => new Set(marks().map((m) => m.sha));
export const fileSha = (f) => sha(fs.readFileSync(f));
const at = (f) => path.resolve(ROOT, String(f));
// A made-up or sample picture is known by its name, by a name the project declares, or by a record beside it that says so. It never counts.
const SAMPLE = /(^|[\\/_.\-])(sample|samples|example|mock|fake|dummy|placeholder|demo)([\\/_.\-]|$)/i;
// A sample is also known by its bytes: once one was refused, a renamed or moved copy of the same bytes is a sample too.
const sampleSha = (f) => { const p = at(f); return fs.existsSync(p) ? fileSha(p) : null; };
const knownSample = (f) => { const h = sampleSha(f); return !!h && readLines(SAMPLES).some((x) => x.sha === h); };
export const isSample = (f) => {
  const p = at(f), named = settings().sample ? new RegExp(settings().sample, 'i') : null;
  return SAMPLE.test(String(f)) || !!(named && named.test(String(f))) || !!readJson(`${p}.record.json`, null)?.sample || knownSample(f);
};
const noteSample = (f) => { const h = sampleSha(f); if (h && !knownSample(f)) { fs.mkdirSync(DIR, { recursive: true }); appendLine(SAMPLES, { sha: h, file: rel(at(f)), at: now() }); } };
// When the project declares records folders, a picture counts only from inside one of them. Nothing declared means silence.
export const outsideRecords = (f) => {
  const dirs = settings().records || [];
  return dirs.length > 0 && !dirs.some((d) => { const r = path.relative(path.resolve(ROOT, String(d)), at(f)); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); });
};
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// The human marks a picture: tier 1 only, append only.
export function mark(file, score, note = '') {
  const s = Number(score);
  if (!Number.isInteger(s) || s < 0 || s > 10) return 'The score is a whole number from 0 to 10.';
  const f = path.resolve(ROOT, file);
  if (!fs.existsSync(f)) return `${file} is not there.`;
  if (isSample(file)) { noteSample(file); return `${file} is made up or a sample, so it does not count as a mark.`; }
  const h = fileSha(f);
  fs.mkdirSync(DIR, { recursive: true });
  fs.copyFileSync(f, path.join(DIR, `${h}${path.extname(f)}`));
  appendLine(MARKS, { sha: h, file: rel(f), score: s, note, at: now() });
  return `Marked ${rel(f)} ${s} (${h}).`;
}

// The last placed version: the pictures of the latest passing verdict, kept by their bytes. A new one must not be ranked below it.
const placedStates = () => readLines(VERDICTS).filter((x) => x.pass).pop()?.states || {};
const placedFile = (h) => { const f = fs.existsSync(PLACED) && fs.readdirSync(PLACED).find((x) => x.startsWith(`${h}.`)); return f ? path.join(PLACED, f) : null; };

// A new version for every state. Returns the judge's brief, or the reason it is refused.
export function ask(news, of) {
  const states = settings().states || [];
  if (!states.length) return { refuse: 'project.json has no eyes.states, so nothing can be asked.' };
  const given = Object.keys(news);
  const missing = states.filter((s) => !given.includes(s)), extra = given.filter((s) => !states.includes(s));
  if (missing.length) return { refuse: `Every state must be there: missing ${missing.join(', ')}. Ask again with --new for each.` };
  if (extra.length) return { refuse: `Not a state of this project: ${extra.join(', ')}.` };
  for (const s of states) if (!fs.existsSync(at(news[s])) || !isPicture(news[s])) return { refuse: `${news[s]} is not a picture of ${s}.` };
  for (const s of states) {
    const f = news[s];
    if (isSample(f)) { noteSample(f); return { refuse: `${f} is made up or a sample, so it does not count for ${s}. Ask with a picture taken from a real record.` }; }
    if (outsideRecords(f)) return { refuse: `${f} is not from a real record of ${s}: it lies outside the records folders of this project.` };
  }
  for (const f of of) if (!fs.existsSync(at(f))) return { refuse: `${f} is not there.` };
  const newest = Math.max(0, ...of.map((f) => fs.statSync(at(f)).mtimeMs));
  const stale = states.find((s) => fs.statSync(at(news[s])).mtimeMs < newest);
  if (stale) return { refuse: `The picture for ${stale} is older than ${of[0]}: it does not show this version. Make the picture again, then ask.` };
  const newShas = states.map((s) => fileSha(at(news[s]))), ofShas = of.map((f) => fileSha(at(f)));
  // A version whose set of --of files or whose set of pictures already has a no is not asked again.
  const no = readLines(VERDICTS).filter((v) => !v.pass);
  if (no.some((v) => (ofShas.length && sameSet(v.of, ofShas)) || sameSet(v.news, newShas))) return { refuse: 'This version already has a no from the judge. Change the version, not the asking.' };
  const id = sha(`${Date.now()}${Math.random()}${ofShas}${newShas}`, 8), folder = path.join(SHOWN, id), mine = {};
  fs.mkdirSync(folder, { recursive: true });
  const used = new Set(), name = () => { let n; do n = crypto.randomBytes(4).toString('hex'); while (used.has(n)); used.add(n); return n; };
  const copy = (src, role, extra = {}) => { const h = fileSha(src), f = `${name()}${path.extname(src).toLowerCase()}`; fs.copyFileSync(src, path.join(folder, f)); return { name: f, sha: h, role, ...extra }; };
  const lines = [], shownFiles = {};
  for (const s of states) {
    const last = placedFile(placedStates()[s]?.new);
    const files = [copy(at(news[s]), 'new'), ...marks().map((m) => copy(path.join(DIR, `${m.sha}${path.extname(m.file)}`), 'mark', { score: m.score })), ...(last ? [copy(last, 'placed')] : [])];
    shownFiles[s] = files.map(({ name: n, sha: h, role, score }) => ({ name: n, sha: h, role, score }));
    lines.push(`${s}: ${files.map((x) => x.name).join(', ')}`);
  }
  const brief = [`Folder: ${rel(folder)}`, 'Read only these pictures. For each state answer one line: `<state>: a > b = c > d`, best first, every file once. Nothing else.', ...lines].join('\n');
  fs.mkdirSync(ASKS, { recursive: true });
  fs.writeFileSync(path.join(ASKS, `${id}.json`), JSON.stringify({ id, key: sha(JSON.stringify([ofShas, newShas])), of: ofShas, news: newShas, states: shownFiles, brief, at: now() }, null, 1));
  return { id, brief };
}

// The judge's report: exactly one line per state, every file of the state once, marks in the order of their scores.
// A report not in the form is sent back once per ask; the second one for the same ask is void.
export const returned = (id) => readLines(RETURNED).some((x) => x.id === id);
export const markReturned = (id) => appendLine(RETURNED, { id, at: now() });
export function judge(report, first) {
  const want = (first || '').trim(), file = fs.existsSync(ASKS) ? fs.readdirSync(ASKS).map((f) => path.join(ASKS, f)) : [];
  const a = file.map((f) => readJson(f, null)).find((x) => x && x.brief.trim() === want);
  if (!a || readLines(VERDICTS).some((v) => v.id === a.id)) return null;
  const states = Object.keys(a.states), rows = String(report || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const problems = [];
  for (const s of states) {
    const hits = rows.filter((l) => l.startsWith(`${s}:`));
    if (hits.length !== 1) { problems.push(`${s} needs exactly one line`); continue; }
    const groups = hits[0].slice(s.length + 1).split('>').map((g) => g.split('=').map((x) => x.trim()));
    const listed = groups.flat(), names = a.states[s].map((x) => x.name);
    if (listed.length !== names.length || names.some((n) => listed.filter((x) => x === n).length !== 1)) problems.push(`${s} must list exactly its files, every one once`);
  }
  if (problems.length) return { problems, id: a.id };
  const pos = (s, n) => { const g = String(report).split('\n').find((l) => l.trim().startsWith(`${s}:`)).trim().slice(s.length + 1).split('>').findIndex((x) => x.split('=').map((y) => y.trim()).includes(n)); return g; };
  let void_ = false, pass = true;
  const info = {};
  for (const s of states) {
    const files = a.states[s];
    const marked = files.filter((x) => x.role === 'mark');
    for (const x of marked) for (const y of marked) if (x.score > y.score && pos(s, x.name) >= pos(s, y.name)) void_ = true;
    const best = Math.min(...marked.map((x) => pos(s, x.name))), fresh = files.find((x) => x.role === 'new');
    const above = pos(s, fresh.name) < best;
    info[s] = { above, new: fresh.sha, best: marked.length ? marked.find((x) => pos(s, x.name) === best)?.sha : null };
    const placed = files.find((x) => x.role === 'placed');
    if (!above || (placed && pos(s, fresh.name) > pos(s, placed.name))) pass = false;
  }
  if (void_) return { void: 'The marks stand in another order than their scores.' };
  if (pass) {
    const dir = path.resolve(ROOT, /^Folder: (.+)$/m.exec(a.brief)[1]);
    fs.mkdirSync(PLACED, { recursive: true });
    for (const s of states) { const f = a.states[s].find((x) => x.role === 'new'), dst = path.join(PLACED, `${f.sha}${path.extname(f.name)}`); if (!fs.existsSync(dst)) fs.copyFileSync(path.join(dir, f.name), dst); }
  }
  const shas = [...a.of, ...a.news];
  const rec = { id: a.id, key: a.key, of: a.of, news: a.news, shas, pass, states: info, at: now() };
  appendLine(VERDICTS, rec);
  return rec;
}

