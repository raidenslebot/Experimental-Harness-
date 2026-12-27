// Named minds. Whoever does a kind of work more than once gets a name and a full character and keeps everything it knows:
// awake it is working or primed, put away it lies in the bank, whole, until somebody arms it again. Nothing here ends a
// mind that is at work, because no code path for that exists.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../core/config.mjs';
import { change, isSeat, seat, seatOfRecord } from '../core/seats.mjs';
import { caller } from '../core/call.mjs';
import { agentFile, agentMeta, follow } from '../core/transcript.mjs';
import { appendLine, cost, HOME, now, plural, Problem, read, readJson, readLines, short, sleep, STATE, withLock, words, write, writeJson } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { ALIVE, back as giveBack, everyone, give, given, settle, tierOf, working } from './places.mjs';
import { interruptedWork } from './handover.mjs';
import { look } from './recall.mjs';

export { working };
export const TIERS = { manager: 2, worker: 3, artist: 3, dreamer: 3 };
const DIR = path.join(process.env.HARNESS_LEDGER || path.join(HOME, 'ledger'), 'minds'), LOG = path.join(DIR, 'minds.jsonl');
const VAULT = path.join(STATE, 'bank'), RESTING = path.join(STATE, 'resting.json');
const slug = (n) => String(n).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const soulFile = (n) => path.join(DIR, `${slug(n)}.md`);
export const soul = (n) => read(soulFile(n)) || '';
const note = (name, what, extra = {}) => appendLine(LOG, { at: now(), t: Date.now(), name, what, ...extra });

// Everybody who has a name, with the state the record gives them. ids: every number they were reached by. before: the numbers
// of others who had this name earlier and are off the list.
export function named() {
  const all = new Map();
  for (const e of readLines(LOG)) {
    const was = all.get(slug(e.name)), m = was && e.what !== 'summon' ? was : { name: e.name, uses: 0, reports: [], since: e.at, ids: [], before: was ? [...was.before, ...was.ids] : [] };
    if (e.what === 'summon') Object.assign(m, { tier: e.tier, field: e.field, state: 'summoned' });
    else if (e.what === 'born' || e.what === 'arm') Object.assign(m, { id: e.id, session: e.session, transcript: e.transcript, state: 'awake', held: e.t || 0, uses: m.uses + (e.what === 'born' ? 1 : 0), ids: [...m.ids.filter((x) => x !== e.id), e.id], light: false });
    else if (e.what === 'light') m.light = true;
    else if (e.what === 'wake') m.uses += 1;
    else if (e.what === 'report') { m.reports = [...m.reports, { at: e.at, status: e.status, text: e.text }]; m.last = e.t; m.size = e.size; }
    else if (e.what === 'bank') Object.assign(m, { state: 'banked', light: false });
    else if (e.what === 'merged') Object.assign(m, { state: 'merged', into: e.into });
    else if (e.what === 'delete') m.state = 'deleted';
    all.set(slug(e.name), m);
  }
  return all;
}
// Who somebody is now, after everybody they went into went into others.
function now_(m, all = named()) { for (const seen = new Set(); m?.state === 'merged' && !seen.has(m);) { seen.add(m); m = all.get(slug(m.into)); } return m; }
export function mind(name) {
  const m = named().get(slug(name));
  if (!m || ['deleted', 'merged'].includes(m.state)) throw new Problem(m?.state === 'merged' ? `${m.name} went into ${now_(m).name}: ask ${now_(m).name}.` : `Nobody is called "${name}". h minds shows who there is, h summon calls somebody new.`);
  return m;
}
// One change of the bank at a time, across all processes: what is looked at still holds when it is noted.
const alone = (fn) => withLock('minds', fn);
export const byId = (id) => [...named().values()].find((m) => m.id === id && m.state === 'awake') || null;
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
  alone(() => {
    const now = named().get(slug(name)); if (now && !['deleted', 'merged'].includes(now.state)) throw new Problem(`${now.name} exists already (${now.field}).`);
    // Somebody else had this name once: what is left of them moves aside whole, so that the two are never taken for one.
    gather();
    if (fs.existsSync(vault(name)) || soul(name)) { const to = spare(path.join(VAULT, 'before', slug(name))); if (soul(name)) write(path.join(to, 'soul.md'), soul(name)); if (fs.existsSync(vault(name))) move(vault(name), path.join(to, 'record')); }
    write(soulFile(name), `${text.trim()}\n`);
    note(name, 'summon', { tier, field });
  });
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

// Slots: only those who are awake take one, working or primed, and whoever was let through and is about to begin. Nameless
// ones give theirs back with their report.
export function slots(session) {
  const busy = working(session), people = [...named().values()].filter((m) => m.state === 'awake'), soon = [...given(session).values()], out = {};
  for (const tier of ['manager', 'worker']) {
    const primed = people.filter((m) => tierOf(m.tier) === tier && !busy.has(m.id)), active = [...busy.values()].filter((a) => tierOf(a.role) === tier), coming = soon.filter((g) => tierOf(g.role) === tier);
    out[tier] = { most: value(`slots.${tier}`), working: active, coming, primed, used: primed.length + active.length + coming.length };
  }
  return out;
}
const told = (s) => [`${s.working.length} working`, s.coming.length ? `${s.coming.length} about to begin` : '', `${s.primed.length} primed`].filter(Boolean).join(', ');
// Whose people somebody belongs to: the halves of a worker belong to the lead of that worker.
function leadOf(a, busy) { let id = a.parent || ''; for (const seen = new Set(); busy.get(id) && tierOf(busy.get(id).role) !== 'manager' && !seen.has(id);) { seen.add(id); id = busy.get(id).parent || ''; } return id; }
// Why nobody of this role can begin right now, or nothing.
export function room(role, parent = '', session = '') {
  const tier = tierOf(role);
  if (!tier) return '';
  const all = slots(session), s = all[tier], half = role === 'fork' ? ' Do the parts yourself, one after the other: you know the ground already.' : '';
  if (s.most !== null && s.used >= s.most) return `All ${s.most} ${tier === 'manager' ? 'tier 2' : 'tier 3'} slots are taken: ${told(s)}${s.primed.length ? ` (${s.primed.map((m) => `${m.name}, ${m.field}`).join('; ')})` : ''}.${half || (s.primed.length ? ' Give the task to one of the primed with SendMessage, or put the one who is needed least into the bank: h bank <Name>.' : ` Wait for a report, or decide on more slots: h values set, slots.${tier} = <n> | <why>.`)}`;
  const own = value('slots.own');
  if (tier === 'worker' && parent && own !== null && s.most !== null) {
    const busy = working(session), by = new Map(), lead = leadOf({ parent }, busy); for (const a of [...s.working, ...s.coming]) { const l = leadOf(a, busy); by.set(l, (by.get(l) || 0) + 1); }
    const mine = by.get(lead) || 0, leads = Math.max(all.manager.working.length, 1), shared = Math.max(0, s.most - own * Math.max(leads, value('slots.manager') || 0));
    const drawn = [...by.values()].reduce((n, x) => n + Math.max(0, x - own), 0);
    if (mine >= own && drawn >= shared) return half ? `The ${own} places of your lead are taken, and the shared ${shared} too.${half}` : `Your ${own} workers are at work and the shared ${shared} are taken too. Check the reports that come in, then hand out the next task.`;
  }
  return '';
}
// Gives out a place, to one asker after the other across all processes: looking and noting are one step. who: { use: the number
// of the step that asks, parent, session, transcript, id: whom it wakes, name: who it is to be }. Returns why there is none, or nothing.
export const take = (role, who) => (tierOf(role) ? alone(() => {
  if (who.name && [...given(who.session).values()].some((g) => g.name === who.name)) return `${who.name} is about to begin already. SendMessage reaches them in a moment.`;
  let full = room(role, who.parent, who.session);
  if (full && settle(who.session)) full = room(role, who.parent, who.session);
  if (!full) give(who.use, role, who);
  return full;
}) : '');

// The archive: the app's own record of a mind, copied whole, and what a reader needs to find it again. Every step below can be
// cut off in the middle: what is written first holds nothing back, and the note that makes it count comes last.
const vault = (name) => path.join(VAULT, slug(name));
const spare = (dir) => { let to = dir; for (let n = 2; fs.existsSync(to); n += 1) to = `${dir}-${n}`; return to; };
function move(from, to) { fs.mkdirSync(path.dirname(to), { recursive: true }); for (let pause = 1; ; pause *= 2) try { fs.renameSync(from, to); return; } catch (e) { if (pause > 1024 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; sleep(pause); } }
// The beginning of a record tells whose it is. The number in it changes when a mind moves to another conversation.
const NUMBER = /"agentId":"([^"]*)"/;
function beginning(source) {
  let text;
  if (Buffer.isBuffer(source)) text = source.subarray(0, 4096).toString('utf8').split('\n')[0];
  else {
    const fd = fs.openSync(source, 'r');
    try { const b = Buffer.alloc(4096); text = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)).toString('utf8').split('\n')[0]; } finally { fs.closeSync(fd); }
  }
  return { id: NUMBER.exec(text)?.[1] || '', text: text.replace(NUMBER, '') };
}
const goesOn = (from, to) => { const a = beginning(from).text, b = beginning(to).text, n = Math.min(a.length, b.length) - 40; return n <= 0 ? a === b : a.slice(0, n) === b.slice(0, n); };
export function keep(name, transcript, id) {
  const from = agentFile(transcript, id), to = path.join(vault(name), 'record.jsonl');
  let content; try { content = fs.readFileSync(from); } catch { return 0; }
  const size = content.length;
  let there = false, previous = null;
  try { const s = fs.statSync(to); there = true; if (s.size === size) previous = fs.readFileSync(to); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const same = !!previous && previous.equals(content);
  // Whoever started anew with only the character has a new record. The one from before stays beside it, whole.
  if (size && there && !same && !goesOn(to, content)) move(to, path.join(spare(path.join(vault(name), 'earlier', 'life')), 'record.jsonl'));
  if (!same) write(to, content);
  writeJson(path.join(vault(name), 'meta.json'), { ...agentMeta(transcript, id), id });
  return size;
}
// What the bank holds of somebody: the record, and the app's note on them. A note that is missing is made from what is known.
function held(m) {
  const file = path.join(vault(m.name), 'record.jsonl'); if (!fs.existsSync(file)) return null;
  return { file, meta: { agentType: m.tier, description: m.name, ...readJson(path.join(vault(m.name), 'meta.json'), {}), id: beginning(file).id || m.id } };
}
// Puts a record into the current conversation's folder, so that a message to the id goes on where it left off. The app's
// own note comes along unchanged: a stop by the human's own hand stays marked as one.
function plant({ file, meta }, transcript, id, session = '') {
  // Whoever DeepSeek answers goes on in their own process: only the conversation they belong to changes.
  const own = seat(id); if (own) { if (!fs.existsSync(own.record)) write(own.record, fs.readFileSync(file)); change(id, (s) => ({ ...s, session: session || s.session, parent: '' })); return id; }
  const to = agentFile(transcript, id), { id: old, ...rest } = meta;
  writeJson(to.replace(/\.jsonl$/, '.meta.json'), rest);
  write(to, old && old !== id ? fs.readFileSync(file, 'utf8').replaceAll(`"agentId":"${old}"`, `"agentId":"${id}"`) : fs.readFileSync(file));
  return id;
}
const freshId = () => `a${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
export function born(name, who) { note(name, 'born', { id: who.id, session: who.session, transcript: who.transcript }); }
export const woken = (name) => note(name, 'wake');
export function reported(m, who, status, text) {
  const size = keep(m.name, who.transcript, who.id), last = follow(agentFile(who.transcript, who.id)).last, line = String(text || '').split('\n').find((l) => l.trim()) || '';
  // Last reported step usage, or a bytes/4 estimate. Neither is a measurement of what a cold rearm replays.
  note(m.name, 'report', { status, text: line, size: last ? weightOf(last) : Math.round(size / 4) });
}
const weightOf = (s) => (s ? s.input + s.read + s.write + s.output : 0);
const usageNote = (m) => `${m.size ? `last reported usage/estimate ${short(m.size)} tokens` : 'no reported usage estimate'}; actual cold replay cost is unmeasured`;
// A mind that worked without a name gets one, and keeps everything it learned.
export function adopt(id, name, options, text, who) {
  if (!id || !name) throw new Problem('Write: h adopt <id> "<Name>" --tier <tier> --field "<what they know>", with the character as the text.');
  const a = everyone().get(id), other = holder(new Map([...named()].filter(([, m]) => m.state !== 'deleted')), id) || [...named().values()].findLast((m) => m.ids.includes(id) && m.state !== 'deleted'), there = named().get(slug(name));
  if (other && other.name !== there?.name) throw new Problem(`${id} is ${other.name} already.`);
  if (a && TIERS[options.tier] && (a.role === 'fork' ? 'worker' : a.role) !== options.tier && TIERS[a.role === 'fork' ? 'worker' : a.role]) throw new Problem(`${id} works as a ${a.role}, so --tier is ${a.role === 'fork' ? 'worker' : a.role}.`);
  // If this was cut off between the character and the birth, it goes on from there.
  if (there?.state !== 'summoned') { const said = summon(name, options, text); if (!text.trim()) return said; }
  else if (options.tier !== there.tier || options.field !== there.field || (text.trim() && soul(there.name).trim() !== text.trim())) throw new Problem(`${there.name} was summoned as a ${there.tier} for ${there.field}: adopt goes on from there with the same --tier and --field, and the same character.`);
  return alone(() => {
    if (!a?.on) { const full = room(options.tier, '', who.session); if (full) throw new Problem(`${full} ${name} is on the list; once there is room: the same command again.`); }
    born(name, { id, session: who.session, transcript: who.transcript }); keep(name, who.transcript, id);
    return `${name} keeps everything ${id} learned.`;
  });
}

export const arm = (name, { light } = {}, who = {}) => alone(() => {
  const m = mind(name);
  if (m.state === 'awake' && m.session === who.session) return `${m.name} is awake already (${stateOf(m)}). SendMessage to "${m.name}" reaches them.`;
  if (m.state === 'awake' && stateOf(m) === 'working') throw new Problem(`${m.name} is at work in another conversation. They come along once they have reported there.`);
  if (m.state === 'summoned') return `${m.name} was never started. Start a ${m.tier} with the description "${m.name}: <task>".`;
  // Somebody new may have the name from now on; the record of the one in the bank stays beside theirs.
  if (light) note(m.name, 'light');
  if (light) return `Start a new ${m.tier} with the description "${m.name}: <task>". The character comes by itself, and ${m.name} finds what they knew with: h recall ${m.name} "<words>"`;
  let full = room(m.tier, '', who.session); if (full && settle(who.session)) full = room(m.tier, '', who.session);
  if (full) throw new Problem(full);
  const what = held(m);
  if (!what) throw new Problem(`The record of ${m.name} is missing in ${vault(m.name)}. Go on light: h arm ${m.name} --light`);
  if (what.meta.stoppedByUser) note(m.name, 'light');
  if (what.meta.stoppedByUser) return `The human stopped ${m.name} by their own hand, so nobody just wakes them. If the human has asked to go on since: start a ${m.tier} with the description "${m.name}: <task>"; the character comes along, and h recall ${m.name} "<words>" finds everything they knew.`;
  if (!who.transcript) throw new Problem(`Arming puts the record into the conversation that asks, and nobody can say which conversation this is. The same command in a shell of that conversation works: node .harness/h.mjs arm ${m.name}`);
  const own = seat(what.meta.id), id = plant(what, who.transcript, !own && fs.existsSync(agentFile(who.transcript, what.meta.id)) ? freshId() : what.meta.id, who.session);
  note(m.name, 'arm', { id, session: who.session, transcript: own?.record || who.transcript });
  return `${m.name} is awake with everything they knew (${usageNote(m)}). Go on with SendMessage to "${m.name}". For a small question a light start is cheaper: h arm ${m.name} --light`;
});
export const bank = (name, why = '') => alone(() => {
  const m = mind(name);
  if (m.state === 'banked') return `${m.name} is in the bank already.`;
  if (m.state === 'summoned') throw new Problem(`${m.name} has not learned anything yet. h delete ${m.name} "<why>" forgets the character.`);
  if (stateOf(m) === 'working') { settle(m.session); if (stateOf(m) === 'working') throw new Problem(`${m.name} is at work. They go into the bank after their report. To hold them after this step: h rest ${m.name} "<why>"`); }
  const most = value(`bank.${m.tier === 'manager' ? 'manager' : 'worker'}`), there = [...named().values()].filter((x) => x.state === 'banked' && (x.tier === 'manager') === (m.tier === 'manager'));
  if (most !== null && there.length >= most) throw new Problem(`The bank is full (${most}). Those who were used least and know least that others don't:\n${worth(there).slice(0, 5).join('\n')}\nMerge one into another, or delete one: h merge <Name> <into Name> | h delete <Name> "<why>"`);
  const saved = m.transcript ? keep(m.name, m.transcript, m.id) : 0, file = path.join(vault(m.name), 'record.jsonl');
  note(m.name, 'bank', { why });
  if (!saved && fs.existsSync(file)) return `${m.name} is in the bank with what was saved of them until ${fs.statSync(file).mtime.toISOString().slice(0, 16)}Z. Anything after that could not be saved, because the app's record of it is missing. h arm ${m.name} wakes them.`;
  if (!saved) return `${m.name} is in the bank with the character and ${plural(m.reports.length, 'report')} only. What they lived through could not be saved, because the app's record of it is missing. h arm ${m.name} --light starts them from there.`;
  return `${m.name} is in the bank with everything they know. h arm ${m.name} wakes them.`;
});
const worth = (list) => list.map((m) => ({ m, v: m.uses * 10 + m.reports.filter((r) => r.status === 'DONE').length * 5 - (Date.now() - (m.last || 0)) / 864e5 })).sort((a, b) => a.v - b.v).map(({ m }) => `${m.name} (${m.tier}, ${m.field}): ${plural(m.uses, 'use')}, last ${m.last ? new Date(m.last).toISOString().slice(0, 10) : 'never'}, ${usageNote(m)}`);
// What somebody left behind who went into another one belongs there, and moves there now or, if that was cut off, the next time.
function gather() {
  const all = named();
  for (const m of all.values()) if (m.state === 'merged' && fs.existsSync(vault(m.name))) {
    const to = spare(path.join(vault(now_(m, all).name), 'merged', slug(m.name)));
    if (soul(m.name)) write(path.join(vault(m.name), 'soul.md'), soul(m.name));
    move(vault(m.name), to);
  }
}
export const merge = (from, into, text = '') => alone(() => {
  const a = mind(from), b = mind(into);
  if (a === b || slug(a.name) === slug(b.name)) throw new Problem('Two different names are needed.');
  if (stateOf(a) === 'working') { settle(a.session); if (stateOf(a) === 'working') throw new Problem(`${a.name} is at work. Merge them after their report.`); }
  if (a.transcript && a.state === 'awake') keep(a.name, a.transcript, a.id);
  // Nothing is lost: the record moves along and recall finds it under the new name.
  const carries = `also carries ${a.name} (${a.field}):`;
  if (!soul(b.name).includes(carries)) write(soulFile(b.name), `${soul(b.name).trim()}\n${carries} ${text.trim() || soul(a.name).trim().split('\n').slice(0, 3).join(' ')}\n`);
  note(a.name, 'merged', { into: b.name });
  gather();
  return `${a.name} lives on in ${b.name}. What ${a.name} knew is found with: h recall ${b.name} "<words>"`;
});
export const remove = (name, why) => alone(() => {
  const m = mind(name);
  if (!why) throw new Problem(`Say why ${m.name} is worth less than the place: h delete ${m.name} "<why>". Merging loses nothing: h merge ${m.name} <into Name>`);
  if (stateOf(m) !== 'banked' && m.state !== 'summoned') throw new Problem(`Only somebody in the bank can be deleted. ${m.name} is ${stateOf(m)}.`);
  note(m.name, 'delete', { why });
  return `${m.name} is off the list. The record stays in ${path.relative(HOME, vault(m.name)).replaceAll('\\', '/')} until somebody clears it by hand.`;
});
// Word for word out of everything a mind ever read, did and said, without waking it.
export function recall(name, query, { budget } = {}) {
  const m = mind(name);
  alone(() => { gather(); if (m.state === 'awake' && m.transcript) keep(m.name, m.transcript, m.id); });
  const dirs = [vault(m.name)]; for (let i = 0; i < dirs.length; i += 1) if (fs.existsSync(dirs[i])) for (const d of fs.readdirSync(dirs[i], { withFileTypes: true })) if (d.isDirectory()) dirs.push(path.join(dirs[i], d.name));
  if (!words(query).length) return `${m.name}, ${m.tier}, ${m.field}. ${plural(m.reports.length, 'report')}:\n${m.reports.map((r) => `${r.at} ${r.status || ''} ${r.text}`).join('\n')}`;
  return look(dirs.map((d) => path.join(d, 'record.jsonl')), query, { budget, nothing: `${m.name} never came across that.` });
}

// Holding somebody without ending them: they finish the step they are in, report, and stay primed.
// If this file is damaged, what the human ended stays ended: the switch and their word that all is done are noted elsewhere.
const ended = () => fs.existsSync(path.join(STATE, 'off.json')) || !!readJson(path.join(STATE, 'done.json'), {}).ok;
export const resting = () => readJson(RESTING, {}, () => (ended() ? { all: { why: 'the human ended the work', t: Date.now() } } : {}));
const tier1 = (w) => !w?.id && !w?.role && !w?.unsure;
function leads(callerId, id) {
  for (const seen = new Set(); id && !seen.has(id);) {
    if (id === callerId) return true;
    seen.add(id); id = everyone().get(id)?.parent || '';
  }
  return false;
}
export function rest(name, why, doneAllowed = false) {
  const by = caller(), broad = tier1(by);
  if (name === 'all') {
    if (!broad) throw new Problem('Only tier 1 can hold everybody. A mind can rest itself or somebody it leads.');
    if (!doneAllowed) throw new Problem(`Nobody ends everybody's work but the human, and they have to say it ${value('done.times')} times. Fewer tokens need fewer new tasks, not fewer minds.`);
    writeJson(RESTING, { all: { why: why || 'the human said that everybody is done', t: Date.now() } });
    return 'Everybody finishes the step they are in, reports and rests primed. Named minds: h bank <Name> puts them away whole.';
  }
  const m = named().get(slug(name)), id = m?.state === 'awake' ? m.id : name;
  if (!working().has(id)) throw new Problem(`${name} is not at work.`);
  if (!broad && !leads(by.id, id)) throw new Problem(`Only tier 1, ${m?.name || name} itself, or a mind leading ${m?.name || name} can hold them. Nobody else is rested by this request.`);
  if (!why) throw new Problem('Say why: the mind reads it, finishes its step and reports what is open.');
  writeJson(RESTING, { ...resting(), [id]: { why, t: Date.now() } });
  return `${m?.name || name} finishes the step they are in, reports and rests primed. Nothing they know is lost.`;
}
export const clearRest = (id) => { const r = resting(); if (r[id]) { delete r[id]; writeJson(RESTING, r); } };

// After a new start of the app: everybody who was awake comes along, and tier 1 learns who was cut off in the middle.
export function rearm(who, fresh = false) {
  if (!who.transcript) return '';
  const back = [], cut = [], details = [], missing = [], end = (a) => appendLine(ALIVE, { t: Date.now(), what: 'cut', id: a.id, session: a.session });
  alone(() => {
    // This conversation begins anew, so nobody of it can still be at work, and nobody is about to begin.
    if (fresh) {
      for (const a of working(who.session).values()) {
        const m = byId(a.id), from = a.transcript || who.transcript, meta = agentMeta(from, a.id), humanStopped = !!meta?.stoppedByUser, detail = interruptedWork(a, from);
        end(a);
        if (m) {
          const saved = keep(m.name, from, a.id);
          if (humanStopped) { note(m.name, 'bank', { why: 'stopped by the human' }); note(m.name, 'light'); }
          if (!saved) {
            if (!humanStopped) note(m.name, 'bank', { why: 'live record missing at restart' });
            missing.push(m); continue;
          }
        }
        if (detail) details.push(detail);
        else if (!humanStopped) cut.push(m || { name: a.id, tier: a.role, field: a.task || 'no name' });
      }
      for (const g of given(who.session).values()) giveBack(g.use, who.session);
    }
    const all = everyone();
    for (const m of named().values()) {
      if (m.state !== 'awake' || m.session === who.session) continue;
      const a = all.get(m.id), was = !!a && (a.on || (a.how === 'cut' && !(m.last > a.t)));
      const meta = m.transcript ? agentMeta(m.transcript, m.id) : null, humanStopped = !!meta?.stoppedByUser;
      if (a?.on) end(a);
      if (m.transcript) {
        const saved = keep(m.name, m.transcript, m.id);
        if (!saved) {
          if (humanStopped) { note(m.name, 'bank', { why: 'stopped by the human' }); note(m.name, 'light'); }
          else note(m.name, 'bank', { why: 'live record missing at restart' });
          missing.push(m); continue;
        }
      }
      const what = held(m);
      if (!what) {
        if (humanStopped) { note(m.name, 'bank', { why: 'stopped by the human' }); note(m.name, 'light'); }
        else note(m.name, 'bank', { why: 'no saved record at restart' });
        missing.push(m); continue;
      }
      if (humanStopped || what.meta.stoppedByUser) { note(m.name, 'bank', { why: 'stopped by the human' }); note(m.name, 'light'); continue; }
      note(m.name, 'arm', { id: plant(what, who.transcript, what.meta.id, who.session), session: who.session, transcript: seat(what.meta.id)?.record || who.transcript });
      (was ? cut : back).push(m);
    }
  });
  const line = (l) => l.map((m) => `${m.name} (${m.tier}, ${m.field})`).join('; ');
  return [back.length ? `Primed and waiting: ${line(back)}. SendMessage to the name goes on where they stopped.` : '', cut.length ? `Cut off in the middle of their work, and awake again with all they knew: ${line(cut)}. Send each one a message to go on.` : '', details.length ? 'Cut off in the middle of their work when the app ended. SendMessage to the name or id to go on, or run h handover <name or id> for the task and work so far.\n' + details.join('\n') : '', missing.length ? `Not rearmed, because the live record could not be saved: ${line(missing)}. They stay in the bank; no older saved copy was woken. h recall <name> "<words>" only finds what was saved before; h arm <name> would wake only that older copy, so check the app's record first. A light start begins again from the character and recall.` : ''].filter(Boolean).join('\n');
}
// Whom the human's stop ended. The app marks those whom tier 1 started itself, and whoever works below them ended with them.
// Whoever DeepSeek answers is not within the app's reach, so its stop is no word about them: they are held in lead/seats.mjs.
const inside = (session) => new Map([...working(session)].filter(([id, a]) => !isSeat(id) && !(a.transcript && seatOfRecord(a.transcript))));
function stopped(who) {
  const on = inside(who.session), note = (a) => agentMeta(a.transcript || who.transcript, a.id);
  const hit = (id, n = on.size) => { const a = n >= 0 && on.get(id), m = a && note(a); return !!m?.stoppedByUser || (!!a && hit(a.parent || m?.parentAgentId || '', n - 1)); };
  return [...on].filter(([id]) => hit(id));
}
// Whether somebody was at work, and the stop ended all of them. One mind that was ended by itself is no stop for the others.
export const halted = (who) => { const n = inside(who.session).size; return n > 0 && stopped(who).length === n; };
// The human's stop ends everybody who works in this conversation. Who that was is noted, and tier 1 learns it with the next
// message: only what the human says there decides whether they go on. The app never wakes them again with a message, so
// whoever goes on starts anew, with the same character and everything the earlier one left behind.
export function stoppedByHand(who) {
  if (!who.transcript) return '';
  const out = [];
  for (const [id, a] of stopped(who)) {
    const m = byId(id), from = a.transcript || who.transcript;
    appendLine(ALIVE, { t: Date.now(), what: 'cut', id, session: who.session });
    if (m) { keep(m.name, from, id); note(m.name, 'bank', { why: 'stopped by the human' }); note(m.name, 'light'); }
    out.push(m ? `${m.name}: start a ${m.tier} with the description "${m.name}: <task>", who finds everything they knew with h recall ${m.name} "<words>"` : `${a.role} ${id}${a.task ? ` ("${a.task}")` : ''}: start a ${a.role} for what is left; everything done so far is in ${agentFile(from, id)}`);
  }
  return out.length ? `The human's stop also ended these in the middle of their work, and the app wakes none of them with a message. Nothing they knew is lost. If this message wants the work to go on, this is how; if it doesn't say, ask in one line. Never go on against a stop.\n${out.join('\n')}` : '';
}
// A name in place of an id, wherever somebody is addressed, and never a way around the bank: every number that somebody was
// ever reached by leads to who they are now. rests: a nameless one who has reported, and whom a message would wake.
// Whoever holds a number now: awake before banked, then whoever got it last. Two names can carry one old number in the record.
export const holder = (all, id) => [...all.values()].filter((x) => x.id === id).sort((x, y) => (y.state === 'awake') - (x.state === 'awake') || (y.held || 0) - (x.held || 0))[0];
export function address(to) {
  const key = String(to ?? '').trim().toLowerCase(), all = named(), people = everyone();
  const id = people.has(key) ? key : [...people].findLast(([, a]) => a.called && a.called.toLowerCase() === key)?.[0] || key;
  const m = all.get(slug(key)) || holder(all, id) || [...all.values()].findLast((x) => x.ids.includes(id)), gone = !m && id && [...all.values()].find((x) => x.before.includes(id)), one = people.get(id);
  if (gone) return { to, deny: `Whoever was reached as ${to} is off the list.` };
  if (!m) return one ? { to: id, ...(one.on ? {} : { rests: one }) } : { to };
  if (m.state === 'merged') return { to, deny: `${m.name} went into ${now_(m, all).name}. Write to ${now_(m, all).name}.` };
  if (m.state === 'deleted') return { to, deny: `${m.name} is off the list. h minds shows who there is.` };
  if (m.state !== 'awake') return { to, deny: m.state === 'banked' ? `${m.name} is in the bank. Wake them first: h arm ${m.name}` : `${m.name} was not started yet: start a ${m.tier} with the description "${m.name}: <task>".` };
  return { to: m.id, mind: m };
}
// Somebody who knows this field already, awake or in the bank.
export function match(task, role) {
  const w = new Set(words(task)), least = value('match.lesson');
  if (least === null) return [];
  return [...named().values()].filter((m) => (!role || m.tier === role) && ['awake', 'banked'].includes(m.state)).map((m) => { const f = words(`${m.field} ${m.reports.map((r) => r.text).join(' ')}`), own = new Set(words(m.field)); return { m, s: [...own].filter((x) => w.has(x)).length / (own.size || 1), f }; }).filter((x) => x.s >= least).sort((a, b) => b.s - a.s).map((x) => x.m);
}
// Read-only, provider-neutral roster for live surfaces. Personality lines are
// the agent's own saved character, not a generated label. No transcript or raw
// report is exposed here.
const PERSONA_LINES = new Set(['who', 'drive', 'sees', 'decides', 'refuses', 'craft', 'speaks', 'stuck']);
export function roster() {
  const busy = working();
  return [...named().values()].filter((m) => !['deleted', 'merged'].includes(m.state)).map((m) => {
    const personality = {};
    for (const line of soul(m.name).split('\n')) {
      const at = line.indexOf(':');
      if (at < 1) continue;
      const key = line.slice(0, at).trim().toLowerCase();
      if (PERSONA_LINES.has(key)) personality[key] = line.slice(at + 1).trim().slice(0, 500);
    }
    return {
      name: m.name, tier: m.tier, tierNumber: m.tier === 'manager' ? 2 : 3, field: m.field || '',
      state: stateOf(m, busy), uses: m.uses || 0, reports: m.reports.length, personality,
    };
  }).sort((a, b) => a.tierNumber - b.tierNumber || a.name.localeCompare(b.name));
}
// Self-describing scope for consumers: these minds belong to THIS installed
// workspace. Cross-workspace Tier 1.5 bonds need their own explicit records.
export function rosterDocument() {
  const project = readJson(path.join(HOME, 'project.json'), {}) || {};
  return {
    version: 1,
    workspace: {
      name: typeof project.name === 'string' ? project.name.slice(0, 160) : path.basename(path.dirname(HOME)),
      harness: typeof project.harness === 'string' ? project.harness.slice(0, 160) : 'Agnostic Harness installed workspace',
      folder: path.basename(path.dirname(HOME)),
    },
    agents: roster(),
  };
}
export function list() {
  const busy = working(), all = [...named().values()].filter((m) => !['deleted', 'merged'].includes(m.state)), s = slots();
  const every = value('bank.review'), reports = all.reduce((n, m) => n + m.reports.length, 0);
  return [`Tier 2: ${s.manager.used} of ${s.manager.most} slots (${told(s.manager)}). Tier 3: ${s.worker.used} of ${s.worker.most} (${told(s.worker)}). ${value('slots.own')} workers belong to each tier 2 mind, the rest is shared.`,
    ...all.map((m) => `${m.name}, ${m.tier}, ${stateOf(m, busy)}: ${m.field}. ${plural(m.uses, 'use')}, ${plural(m.reports.length, 'report')}${m.size ? `, ${usageNote(m)}` : ''}`),
    every && reports && reports % every === 0 ? 'The bank is due for a review: who should be woken, merged or let go?' : ''].filter(Boolean).join('\n');
}
