// Named minds. Whoever does a kind of work more than once gets a name and a full character and keeps everything it knows:
// awake it is working or primed, put away it lies in the bank, whole, until somebody arms it again. Nothing here ends a
// mind that is at work, because no code path for that exists.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { agentFile, agentMeta, follow } from '../core/transcript.mjs';
import { appendLine, cost, escapeRe, HOME, now, plural, Problem, read, readJson, readLines, short, STATE, withLock, words, write, writeJson } from '../core/util.mjs';
import { need, value } from '../core/values.mjs';

export const TIERS = { manager: 2, worker: 3, artist: 3, dreamer: 3 };
const DIR = path.join(process.env.HARNESS_LEDGER || path.join(HOME, 'ledger'), 'minds'), LOG = path.join(DIR, 'minds.jsonl');
const VAULT = path.join(STATE, 'bank'), ALIVE = path.join(STATE, 'agents.jsonl'), RESTING = path.join(STATE, 'resting.json');
const slug = (n) => String(n).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const soulFile = (n) => path.join(DIR, `${slug(n)}.md`);
export const soul = (n) => read(soulFile(n)) || '';
const note = (name, what, extra = {}) => appendLine(LOG, { at: now(), t: Date.now(), name, what, ...extra });

// Everybody who has a name, with the state the record gives them.
export function named() {
  const all = new Map();
  for (const e of readLines(LOG)) {
    const m = all.get(slug(e.name)) || { name: e.name, uses: 0, reports: [], since: e.at };
    if (e.what === 'summon') Object.assign(m, { tier: e.tier, field: e.field, state: 'summoned' });
    else if (e.what === 'born' || e.what === 'arm') Object.assign(m, { id: e.id, session: e.session, transcript: e.transcript, state: 'awake', uses: m.uses + (e.what === 'born' ? 1 : 0) });
    else if (e.what === 'wake') m.uses += 1;
    else if (e.what === 'report') { m.reports = [...m.reports, { at: e.at, status: e.status, text: e.text }]; m.last = e.t; m.size = e.size; }
    else if (e.what === 'bank') m.state = 'banked';
    else if (e.what === 'merged') Object.assign(m, { state: 'merged', into: e.into });
    else if (e.what === 'delete') m.state = 'deleted';
    all.set(slug(e.name), m);
  }
  return all;
}
export function mind(name) {
  const m = named().get(slug(name));
  if (!m || ['deleted', 'merged'].includes(m.state)) throw new Problem(m?.into ? `${m.name} went into ${m.into}: ask ${m.into}.` : `Nobody is called "${name}". h minds shows who there is, h summon calls somebody new.`);
  return m;
}
export const byId = (id) => [...named().values()].find((m) => m.id === id && m.state === 'awake') || null;
// Who works right now, from what the harness noted at each start and report. id -> { role, parent, session, transcript }
export function working(session) {
  const all = new Map();
  for (const e of readLines(ALIVE)) { if (session && e.session !== session) continue; if (e.what === 'start') all.set(e.id, e); else if (e.what === 'stop' || e.what === 'cut') all.delete(e.id); }
  return all;
}
export const stateOf = (m, busy = working()) => (m.state === 'awake' ? (busy.has(m.id) ? 'working' : 'primed') : m.state);

// The eight things that make somebody a person and not a label.
const PARTS = ['who', 'drive', 'sees', 'decides', 'refuses', 'craft', 'speaks', 'stuck'];
const ASK = `who: who this is and what they are known for
drive: what they want more than anything
sees: how a problem looks to them, what they notice first
decides: how they choose between two ways
refuses: what they never accept, from others or from themselves
craft: how they lead or how they work, step by step
speaks: how they talk, in one sample sentence
stuck: what they do when nothing works`;
export function summon(name, { tier, field } = {}, text = '') {
  if (!name || !/^[\p{L}][\p{L}\d .'’-]*$/u.test(name)) throw new Problem('Write: h summon "<Name>" --tier manager|worker|artist|dreamer --field "<what they are for>", with the character as the text.');
  if (!TIERS[tier]) throw new Problem(`--tier is one of ${Object.keys(TIERS).join(', ')}.`);
  if (!field || field === true) throw new Problem('--field says what this mind is for, in the words a later task would use.');
  const there = named().get(slug(name));
  if (there && !['deleted', 'merged'].includes(there.state)) throw new Problem(`${there.name} exists already (${there.field}).`);
  if (!text.trim()) return `${suggest(field)}\nGive the character as the text, one line each:\n${ASK}`;
  const missing = PARTS.filter((p) => !new RegExp(`^\\s*${p}\\s*:\\s*\\S`, 'mi').test(text)), least = value('persona.size');
  if (missing.length) throw new Problem(`The character lacks: ${missing.join(', ')}. The eight lines:\n${ASK}`);
  if (least !== null && cost(text) < least) throw new Problem(`${cost(text)} tokens of character is a sketch, not a person (persona.size is ${least}). Say what only ${name} would say.`);
  write(soulFile(name), `${text.trim()}\n`);
  note(name, 'summon', { tier, field });
  return `${name} can be called now: start a ${tier} with the description "${name}: <task>".`;
}
// Gods and people without limits, by the kind of work they stand for: seeds, to be written out in full.
export function suggest(task) {
  const seeds = readJson(path.join(import.meta.dirname, 'natures.json'), []), w = new Set(words(task));
  const rows = seeds.map((s) => ({ s, n: words(`${s.for} ${s.drive}`).filter((x) => w.has(x)).length })).sort((a, b) => b.n - a.n);
  const taken = new Set([...named().keys()]);
  return `Who would do this without knowing a limit? ${rows.filter((r) => !taken.has(slug(r.s.name))).slice(0, 5).map((r) => `${r.s.name} (${r.s.for}: ${r.s.drive})`).join('; ')}. Or anyone else who fits better.`;
}
// What a named mind is given when it is born, and again after its memory was condensed.
export const nature = (name) => (soul(name) ? `You are ${named().get(slug(name)).name}.\n${soul(name).trim()}` : '');

// Slots: only those who are awake take one, working or primed. Nameless ones give theirs back with their report.
export function slots(session) {
  const busy = working(session), people = [...named().values()].filter((m) => m.state === 'awake'), out = {};
  for (const [tier, roles] of [['manager', ['manager']], ['worker', ['worker', 'artist', 'dreamer']]]) {
    const primed = people.filter((m) => roles.includes(m.tier) && !busy.has(m.id)), active = [...busy.values()].filter((a) => roles.includes(a.role));
    out[tier] = { most: value(`slots.${tier}`), working: active, primed, used: primed.length + active.length };
  }
  return out;
}
export function room(role, parent = '', session = '') {
  const tier = role === 'manager' ? 'manager' : TIERS[role] ? 'worker' : '';
  if (!tier) return '';
  const s = slots(session)[tier];
  if (s.most !== null && s.used >= s.most) return `All ${s.most} ${tier === 'manager' ? 'tier 2' : 'tier 3'} slots are taken: ${s.working.length} working, ${s.primed.length} primed${s.primed.length ? ` (${s.primed.map((m) => `${m.name}, ${m.field}`).join('; ')})` : ''}. ${s.primed.length ? 'Give the task to one of the primed with SendMessage, or put the one who is needed least into the bank: h bank <Name>.' : 'Wait for a report, or decide on more slots: h values set, slots.' + tier + ' = <n> | <why>.'}`;
  const own = value('slots.own');
  if (tier === 'worker' && parent && own !== null && s.most !== null) {
    const by = new Map(); for (const a of s.working) by.set(a.parent || '', (by.get(a.parent || '') || 0) + 1);
    const mine = by.get(parent) || 0, leads = Math.max(slots(session).manager.working.length, 1), shared = Math.max(0, s.most - own * Math.max(leads, value('slots.manager') || 0));
    const drawn = [...by.values()].reduce((n, x) => n + Math.max(0, x - own), 0);
    if (mine >= own && drawn >= shared) return `Your ${own} workers are at work and the shared ${shared} are taken too. Check the reports that come in, then hand out the next task.`;
  }
  return '';
}

// The archive: the app's own record of a mind, copied whole, and what a reader needs to find it again.
const vault = (name) => path.join(VAULT, slug(name));
export function keep(name, transcript, id) {
  const from = agentFile(transcript, id), to = path.join(vault(name), 'record.jsonl');
  if (!fs.existsSync(from)) return 0;
  const size = fs.statSync(from).size;
  if (!fs.existsSync(to) || fs.statSync(to).size !== size) { fs.mkdirSync(vault(name), { recursive: true }); fs.copyFileSync(from, `${to}.new`); fs.renameSync(`${to}.new`, to); }
  writeJson(path.join(vault(name), 'meta.json'), { ...agentMeta(transcript, id), id });
  return size;
}
// Puts a record into the current conversation's folder, so that a message to the id goes on where it left off. The app's
// own note comes along unchanged: a stop by the human's own hand stays marked as one.
function plant(recordFile, meta, transcript, id) {
  const to = agentFile(transcript, id), old = meta.id, text = fs.readFileSync(recordFile, 'utf8'), { id: _, ...rest } = meta;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, old && old !== id ? text.replaceAll(`"agentId":"${old}"`, `"agentId":"${id}"`) : text);
  fs.writeFileSync(to.replace(/\.jsonl$/, '.meta.json'), JSON.stringify(rest));
  return id;
}
const freshId = () => `a${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
export function born(name, who) { note(name, 'born', { id: who.id, session: who.session, transcript: who.transcript }); }
export function reported(m, who, status, text) {
  const size = keep(m.name, who.transcript, who.id), line = String(text || '').split('\n').find((l) => l.trim()) || '';
  note(m.name, 'report', { status, text: line, size: follow(agentFile(who.transcript, who.id)).last ? weightOf(follow(agentFile(who.transcript, who.id)).last) : Math.round(size / 4) });
}
const weightOf = (s) => (s ? s.input + s.read + s.write + s.output : 0);

export function arm(name, { light } = {}, who) {
  const m = mind(name), busy = working();
  if (m.state === 'awake' && m.session === who.session) return `${m.name} is awake already (${stateOf(m, busy)}). SendMessage to "${m.name}" reaches them.`;
  const full = room(m.tier, '', who.session);
  if (full) throw new Problem(full);
  if (m.state === 'summoned') return `${m.name} was never started. Start a ${m.tier} with the description "${m.name}: <task>".`;
  if (light) return `Start a new ${m.tier} with the description "${m.name}: <task>". The character comes by itself, and ${m.name} finds what they knew with: h recall ${m.name} "<words>"`;
  const file = path.join(vault(m.name), 'record.jsonl'), meta = readJson(path.join(vault(m.name), 'meta.json'), null);
  if (!meta || !fs.existsSync(file)) throw new Problem(`The record of ${m.name} is missing in ${vault(m.name)}. Go on light: h arm ${m.name} --light`);
  if (meta.stoppedByUser) return `The human stopped ${m.name} by their own hand, so nobody just wakes them. If the human has asked to go on since: start a ${m.tier} with the description "${m.name}: <task>"; the character comes along, and h recall ${m.name} "<words>" finds everything they knew.`;
  if (!who.transcript) throw new Problem('Arming puts the record into the conversation that asks, and this call came from outside of one.');
  const id = plant(file, meta, who.transcript, fs.existsSync(agentFile(who.transcript, meta.id)) ? freshId() : meta.id);
  note(m.name, 'arm', { id, session: who.session, transcript: who.transcript });
  return `${m.name} is awake with everything they knew (${short(m.size || 0)} tokens to take in once, because it went cold). Go on with SendMessage to "${m.name}". For a small question a light start is cheaper: h arm ${m.name} --light`;
}
export function bank(name, why = '') {
  const m = mind(name);
  if (m.state === 'banked') return `${m.name} is in the bank already.`;
  if (m.state === 'summoned') throw new Problem(`${m.name} has not learned anything yet. h delete ${m.name} "<why>" forgets the character.`);
  if (stateOf(m) === 'working') throw new Problem(`${m.name} is at work. They go into the bank after their report. To hold them after this step: h rest ${m.name} "<why>"`);
  const most = value(`bank.${m.tier === 'manager' ? 'manager' : 'worker'}`), there = [...named().values()].filter((x) => x.state === 'banked' && (x.tier === 'manager') === (m.tier === 'manager'));
  if (most !== null && there.length >= most) throw new Problem(`The bank is full (${most}). Those who were used least and know least that others don't:\n${worth(there).slice(0, 5).join('\n')}\nMerge one into another, or delete one: h merge <Name> <into Name> | h delete <Name> "<why>"`);
  const saved = m.transcript ? keep(m.name, m.transcript, m.id) : 0, file = path.join(vault(m.name), 'record.jsonl');
  note(m.name, 'bank', { why });
  if (!saved && fs.existsSync(file)) return `${m.name} is in the bank with what was saved of them until ${fs.statSync(file).mtime.toISOString().slice(0, 16)}Z. Anything after that could not be saved, because the app's record of it is missing. h arm ${m.name} wakes them.`;
  if (!saved) return `${m.name} is in the bank with the character and ${plural(m.reports.length, 'report')} only. What they lived through could not be saved, because the app's record of it is missing. h arm ${m.name} --light starts them from there.`;
  return `${m.name} is in the bank with everything they know. h arm ${m.name} wakes them.`;
}
const worth = (list) => list.map((m) => ({ m, v: m.uses * 10 + m.reports.filter((r) => r.status === 'DONE').length * 5 - (Date.now() - (m.last || 0)) / 864e5 })).sort((a, b) => a.v - b.v).map(({ m }) => `${m.name} (${m.tier}, ${m.field}): ${plural(m.uses, 'use')}, last ${m.last ? new Date(m.last).toISOString().slice(0, 10) : 'never'}, ${short(m.size || 0)}`);
export function merge(from, into, text = '') {
  const a = mind(from), b = mind(into);
  if (a === b || slug(a.name) === slug(b.name)) throw new Problem('Two different names are needed.');
  if (stateOf(a) === 'working') throw new Problem(`${a.name} is at work. Merge them after their report.`);
  if (a.transcript && a.state === 'awake') keep(a.name, a.transcript, a.id);
  // Nothing is lost: the record moves along and recall finds it under the new name.
  fs.mkdirSync(path.join(vault(b.name), 'merged'), { recursive: true });
  if (fs.existsSync(vault(a.name))) fs.renameSync(vault(a.name), path.join(vault(b.name), 'merged', slug(a.name)));
  write(soulFile(b.name), `${soul(b.name).trim()}\nalso carries ${a.name} (${a.field}): ${text.trim() || soul(a.name).trim().split('\n').slice(0, 3).join(' ')}\n`);
  note(a.name, 'merged', { into: b.name });
  return `${a.name} lives on in ${b.name}. What ${a.name} knew is found with: h recall ${b.name} "<words>"`;
}
export function remove(name, why) {
  const m = mind(name);
  if (!why) throw new Problem(`Say why ${m.name} is worth less than the place: h delete ${m.name} "<why>". Merging loses nothing: h merge ${m.name} <into Name>`);
  if (stateOf(m) !== 'banked' && m.state !== 'summoned') throw new Problem(`Only somebody in the bank can be deleted. ${m.name} is ${stateOf(m)}.`);
  note(m.name, 'delete', { why });
  return `${m.name} is off the list. The record stays in ${path.relative(HOME, vault(m.name)).replaceAll('\\', '/')} until somebody clears it by hand.`;
}
// Word for word out of everything a mind ever read, did and said, without waking it.
export function recall(name, query, { budget } = {}) {
  const m = mind(name), most = need('answer.size', budget), dirs = [vault(m.name)];
  if (m.state === 'awake' && m.transcript) keep(m.name, m.transcript, m.id);
  const under = path.join(vault(m.name), 'merged'); if (fs.existsSync(under)) for (const d of fs.readdirSync(under)) dirs.push(path.join(under, d));
  const want = words(query), out = []; let hits = 0, used = 0;
  if (!want.length) return `${m.name}, ${m.tier}, ${m.field}. ${plural(m.reports.length, 'report')}:\n${m.reports.map((r) => `${r.at} ${r.status || ''} ${r.text}`).join('\n')}`;
  const rows = [];
  for (const d of dirs) for (const e of readLines(path.join(d, 'record.jsonl'))) {
    for (const b of Array.isArray(e.message?.content) ? e.message.content : [{ type: 'text', text: e.message?.content }]) {
      const text = b.type === 'text' ? b.text : b.type === 'tool_use' ? JSON.stringify(b.input) : b.type === 'tool_result' ? (typeof b.content === 'string' ? b.content : (b.content || []).map((c) => c.text || '').join('\n')) : '';
      for (const line of String(text || '').split('\n')) { const n = want.filter((w) => new RegExp(`(?<![\\p{L}\\d])${escapeRe(w)}`, 'iu').test(line)).length; if (n) rows.push({ n, line: line.trim(), at: (e.timestamp || '').slice(0, 16) }); }
    }
  }
  rows.sort((a, b) => b.n - a.n || b.at.localeCompare(a.at));
  const seen = new Set();
  for (const r of rows) { if (seen.has(r.line)) continue; seen.add(r.line); hits += 1; const t = `${r.at} ${r.line.slice(0, value('answer.line') || 300)}`; used += cost(t); if (used > most) break; out.push(t); }
  return out.length ? `${out.join('\n')}${hits > out.length ? `\nINCOMPLETE: ${out.length} shown, more match. Add a word, or raise --budget.` : ''}` : `${m.name} never came across that.`;
}

// Holding somebody without ending them: they finish the step they are in, report, and stay primed.
// If this file is damaged, what the human ended stays ended: the switch and their word that all is done are noted elsewhere.
const ended = () => fs.existsSync(path.join(STATE, 'off.json')) || !!readJson(path.join(STATE, 'done.json'), {}).ok;
export const resting = () => readJson(RESTING, {}, () => (ended() ? { all: { why: 'the human ended the work', t: Date.now() } } : {}));
export function rest(name, why, doneAllowed = false) {
  if (name === 'all') {
    if (!doneAllowed) throw new Problem(`Nobody ends everybody's work but the human, and they have to say it ${value('done.times')} times. Fewer tokens need fewer new tasks, not fewer minds.`);
    writeJson(RESTING, { all: { why: why || 'the human said that everybody is done', t: Date.now() } });
    return 'Everybody finishes the step they are in, reports and rests primed. Named minds: h bank <Name> puts them away whole.';
  }
  const m = named().get(slug(name)), id = m?.state === 'awake' ? m.id : name;
  if (!working().has(id)) throw new Problem(`${name} is not at work.`);
  if (!why) throw new Problem('Say why: the mind reads it, finishes its step and reports what is open.');
  writeJson(RESTING, { ...resting(), [id]: { why, t: Date.now() } });
  return `${m?.name || name} finishes the step they are in, reports and rests primed. Nothing they know is lost.`;
}
export const clearRest = (id) => { const r = resting(); if (r[id]) { delete r[id]; writeJson(RESTING, r); } };

// After a new start of the app: everybody who was awake comes along, and tier 1 learns who was cut off in the middle.
export function rearm(who) {
  if (!who.transcript) return '';
  const back = [], cut = [];
  withLock('minds', () => {
    const busy = working();
    for (const m of named().values()) {
      if (m.state !== 'awake' || m.session === who.session) continue;
      const was = busy.has(m.id);
      if (m.transcript) keep(m.name, m.transcript, m.id);
      const file = path.join(vault(m.name), 'record.jsonl'), meta = readJson(path.join(vault(m.name), 'meta.json'), null);
      if (!meta || !fs.existsSync(file)) continue;
      if (meta.stoppedByUser) { note(m.name, 'bank', { why: 'stopped by the human' }); if (was) appendLine(ALIVE, { t: Date.now(), what: 'cut', id: m.id, session: m.session }); continue; }
      const id = plant(file, meta, who.transcript, meta.id);
      note(m.name, 'arm', { id, session: who.session, transcript: who.transcript });
      if (was) { appendLine(ALIVE, { t: Date.now(), what: 'cut', id: m.id, session: m.session }); cut.push(m); } else back.push(m);
    }
  });
  const line = (l) => l.map((m) => `${m.name} (${m.tier}, ${m.field})`).join('; ');
  return [back.length ? `Primed and waiting: ${line(back)}. SendMessage to the name goes on where they stopped.` : '', cut.length ? `Cut off in the middle of their work, and awake again with all they knew: ${line(cut)}. Send each one a message to go on.` : ''].filter(Boolean).join('\n');
}
// The human's stop ends everybody who works in this conversation. Who that was is noted, and tier 1 learns it with the next
// message: only what the human says there decides whether they go on.
export function stoppedByHand(who) {
  if (!who.transcript) return '';
  const out = [];
  for (const [id, a] of working(who.session)) {
    if (!agentMeta(a.transcript || who.transcript, id)?.stoppedByUser) continue;
    const m = byId(id);
    appendLine(ALIVE, { t: Date.now(), what: 'cut', id, session: who.session });
    if (m) keep(m.name, a.transcript || who.transcript, id);
    out.push(m?.name || `${a.role} ${id}${a.task ? ` ("${a.task}")` : ''}`);
  }
  return out.length ? `The human's stop also ended ${out.join(', ')} in the middle of their work. Nothing they knew is lost. If this message wants the work to go on, call each of them with SendMessage, one after the other; if it doesn't say, ask in one line. Never go on against a stop.` : '';
}
// A name in place of an id, wherever somebody is addressed.
export function address(to) {
  const m = named().get(slug(to || ''));
  if (!m) return { to };
  if (m.state === 'merged') return { to, deny: `${m.name} went into ${m.into}. Write to ${m.into}.` };
  if (m.state !== 'awake') return { to, deny: m.state === 'banked' ? `${m.name} is in the bank. Wake them first: h arm ${m.name}` : `${m.name} was not started yet: start a ${m.tier} with the description "${m.name}: <task>".` };
  return { to: m.id, mind: m };
}
// Somebody who knows this field already, awake or in the bank.
export function match(task, role) {
  const w = new Set(words(task)), least = value('match.lesson');
  if (least === null) return [];
  return [...named().values()].filter((m) => (!role || m.tier === role) && ['awake', 'banked'].includes(m.state)).map((m) => { const f = words(`${m.field} ${m.reports.map((r) => r.text).join(' ')}`), own = new Set(words(m.field)); return { m, s: [...own].filter((x) => w.has(x)).length / (own.size || 1), f }; }).filter((x) => x.s >= least).sort((a, b) => b.s - a.s).map((x) => x.m);
}
export function list() {
  const busy = working(), all = [...named().values()].filter((m) => !['deleted', 'merged'].includes(m.state)), s = slots();
  const every = value('bank.review'), reports = all.reduce((n, m) => n + m.reports.length, 0);
  return [`Tier 2: ${s.manager.used} of ${s.manager.most} slots (${s.manager.working.length} working, ${s.manager.primed.length} primed). Tier 3: ${s.worker.used} of ${s.worker.most} (${s.worker.working.length} working, ${s.worker.primed.length} primed). ${value('slots.own')} workers belong to each tier 2 mind, the rest is shared.`,
    ...all.map((m) => `${m.name}, ${m.tier}, ${stateOf(m, busy)}: ${m.field}. ${plural(m.uses, 'use')}, ${plural(m.reports.length, 'report')}${m.size ? `, knows ${short(m.size)}` : ''}`),
    every && reports && reports % every === 0 ? 'The bank is due for a review: who should be woken, merged or let go?' : ''].filter(Boolean).join('\n');
}
