import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  initDuties, dutiesPaths, isFrameText, allEntries,
  addRawHumanDemand, extractLead, addReport, parseDispositions, sentencesOf,
  openEntries, looseFor, takeOver, orderForDesk, signatureOf, deskText, looseText,
  deskSig, setDeskSig,
} from '../core/duties.mjs';

const BASE = path.join(fs.realpathSync.native(os.tmpdir()), 'frame-unit');
fs.mkdirSync(BASE, { recursive: true });
const tmp = fs.mkdtempSync(path.join(BASE, 'duties-'));
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });

let seq = 0;
function fresh() {
  const dir = path.join(tmp, 'd' + (++seq));
  initDuties(dir);
  return dir;
}
const fold = () => new Map(allEntries().map((e) => [e.id, e]));

test('addRawHumanDemand: whole message verbatim, owner session, open, dedupe by messageID; frame text rejected', () => {
  fresh();
  const text = 'Please build the widget.\nKeep it small.';
  const e = addRawHumanDemand(text, { sessionID: 'ses_root', messageID: 'msg_1' });
  assert.equal(e.kind, 'demand');
  assert.equal(e.state, 'open');
  assert.equal(e.owner, 'ses_root');
  assert.equal(e.source.sessionID, 'ses_root');
  assert.equal(e.source.messageID, 'msg_1');
  assert.equal(e.source.quote, text);
  assert.ok(e.nextLook && e.what);
  assert.match(e.id, /^D-\d{4}$/);
  const again = addRawHumanDemand(text, { sessionID: 'ses_root', messageID: 'msg_1' });
  assert.equal(again.id, e.id);
  assert.equal(allEntries().length, 1);
  assert.equal(addRawHumanDemand('[frame] loose entries', { sessionID: 'ses_root', messageID: 'm2' }), null);
  assert.equal(addRawHumanDemand('FRAME DESK (replaces the earlier desk):\n- x', { sessionID: 'ses_root', messageID: 'm3' }), null);
  assert.equal(isFrameText('[frame] anything'), true);
  assert.equal(isFrameText('normal human words'), false);
});

test('extractLead: promise and gap candidates with verbatim sentence quotes; never closes anything', () => {
  fresh();
  const demand = addRawHumanDemand('do the task', { sessionID: 'ses_1', messageID: 'm1' });
  const reply = 'I will run the checks next.\nThe proof is not verified yet.\nDone here.';
  const added = extractLead(reply, { sessionID: 'ses_1' });
  assert.deepEqual(added.map((e) => e.kind).sort(), ['gap', 'promise']);
  const promise = added.find((e) => e.kind === 'promise');
  const gap = added.find((e) => e.kind === 'gap');
  assert.equal(promise.source.quote, 'I will run the checks next.');
  assert.equal(gap.source.quote, 'The proof is not verified yet.');
  assert.ok(reply.includes(promise.source.quote), 'promise quote is verbatim in reply');
  assert.ok(reply.includes(gap.source.quote), 'gap quote is verbatim in reply');
  assert.equal(promise.owner, 'ses_1');
  assert.equal(promise.state, 'open');
  assert.equal(gap.state, 'open');
  assert.ok(promise.nextLook && gap.nextLook);
  // same words again: no duplicate
  assert.equal(extractLead(reply, { sessionID: 'ses_1' }).length, 0);
  // lead words that look like a disposition close nothing
  const closers = extractLead(`<${demand.id}> used everywhere.`, { sessionID: 'ses_1' });
  assert.equal(closers.length, 0);
  const m = fold();
  assert.equal(m.get(demand.id).state, 'open');
  assert.equal(m.size, 3);
  // frame notes / synthetic text are never a source
  assert.equal(extractLead('[frame] I will do it next', { sessionID: 'ses_1' }).length, 0);
  assert.equal(extractLead('FRAME DESK (replaces the earlier desk):\nnot verified', { sessionID: 'ses_1' }).length, 0);
  // plain text: no entry
  assert.equal(extractLead('All good here.', { sessionID: 'ses_1' }).length, 0);
});

test('sentencesOf returns trimmed verbatim substrings for each sentence', () => {
  const t = 'First one. Second one! Third?';
  const s = sentencesOf(t);
  assert.deepEqual(s, ['First one.', 'Second one!', 'Third?']);
  for (const x of s) assert.ok(t.includes(x));
});

test('addReport: owner is parent, quote verbatim; openEntries filter and looseFor', () => {
  fresh();
  const raw = addRawHumanDemand('root ask', { sessionID: 'ses_root', messageID: 'm1' });
  const rep = addReport('ses_child', 'ses_root', 'Child report: widget built.');
  assert.equal(rep.kind, 'report');
  assert.equal(rep.state, 'open');
  assert.equal(rep.owner, 'ses_root');
  assert.equal(rep.source.sessionID, 'ses_child');
  assert.equal(rep.source.quote, 'Child report: widget built.');
  assert.match(rep.nextLook, new RegExp(rep.id));
  // duplicate open report from the same child/text is joined
  assert.equal(addReport('ses_child', 'ses_root', 'Child report: widget built.').id, rep.id);
  assert.equal(openEntries({ kind: 'report' }).length, 1);
  assert.equal(openEntries({ kind: 'demand' }).length, 1);
  assert.equal(openEntries({ owner: 'ses_root' }).length, 2);
  assert.equal(openEntries({ sessionID: 'ses_child' }).length, 1);
  assert.deepEqual(looseFor('ses_root').map((e) => e.id).sort(), [raw.id, rep.id].sort());
  assert.deepEqual(looseFor('ses_child'), []);
});

test('parseDispositions: closes report only, with a target; lead words alone close nothing', () => {
  fresh();
  const demand = addRawHumanDemand('root ask', { sessionID: 'ses_root', messageID: 'm1' });
  const promise = extractLead('I will do it next.', { sessionID: 'ses_root' })[0];
  const gap = extractLead('That is not verified.', { sessionID: 'ses_root' })[0];
  const rep = addReport('ses_child', 'ses_root', 'Child report: widget built.');
  const other = addReport('ses_child', 'ses_root', 'Child report: second thing.');
  // words that merely name the id do not close
  assert.equal(parseDispositions(`I looked at <${rep.id}> and it seems fine.`).length, 0);
  assert.equal(fold().get(rep.id).state, 'open');
  // empty target does not close
  assert.equal(parseDispositions(`<${rep.id}> used`).length, 0);
  // disposition on non-report entries closes nothing
  assert.equal(parseDispositions(`<${demand.id}> used somewhere\n<${promise.id}> passed on\n<${gap.id}> dropped why`).length, 0);
  const m0 = fold();
  assert.equal(m0.get(demand.id).state, 'open');
  assert.equal(m0.get(promise.id).state, 'open');
  assert.equal(m0.get(gap.id).state, 'open');
  // real disposition closes the report with target
  const closed = parseDispositions(`Answer done.\n<${rep.id}> used in the final answer.`);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].id, rep.id);
  assert.equal(closed[0].state, 'closed');
  assert.equal(closed[0].disposition.as, 'used');
  assert.equal(closed[0].disposition.target, 'in the final answer.');
  assert.ok(closed[0].disposition.reason);
  const m = fold();
  assert.equal(m.get(rep.id).state, 'closed');
  assert.equal(m.get(other.id).state, 'open');
  assert.equal(parseDispositions(`<${rep.id}> dropped again`).length, 0, 'already closed stays closed');
  // passed/dropped variants close other open reports
  const c2 = parseDispositions(`<${other.id}> passed to the lead`);
  assert.equal(c2[0].disposition.as, 'passed');
});

test('looseFor + takeOver + second end: first end sees loose set, second end same set is handed to frame and ends', () => {
  fresh();
  const d = addRawHumanDemand('human ask', { sessionID: 'ses_a', messageID: 'm1' });
  const p = extractLead('I will run it next.', { sessionID: 'ses_a' })[0];
  const g = extractLead('Check is not verified yet.', { sessionID: 'ses_a' })[0];
  const other = addRawHumanDemand('other session ask', { sessionID: 'ses_b', messageID: 'm2' });
  const loose = looseFor('ses_a');
  assert.deepEqual(loose.map((e) => e.id).sort(), [d.id, p.id, g.id].sort());
  const sig = signatureOf(loose);
  assert.equal(sig, signatureOf(looseFor('ses_a')), 'signature stable for same set');
  const endSig = new Map();
  const end = (sid) => {
    const l = looseFor(sid);
    if (!l.length) return 'end';
    const s = signatureOf(l);
    if (endSig.get(sid) !== s) { endSig.set(sid, s); return 'inject'; }
    takeOver(sid);
    endSig.delete(sid);
    return 'takeover';
  };
  assert.equal(end('ses_a'), 'inject');
  assert.equal(end('ses_a'), 'takeover');
  assert.equal(end('ses_a'), 'end');
  assert.deepEqual(looseFor('ses_a'), []);
  const m = fold();
  for (const id of [d.id, p.id, g.id]) {
    assert.equal(m.get(id).owner, 'frame');
    assert.equal(m.get(id).handed, true);
    assert.equal(m.get(id).state, 'open');
  }
  assert.equal(m.get(other.id).owner, 'ses_b');
  assert.equal(m.get(other.id).handed, undefined);
  assert.equal(looseFor('ses_b').length, 1);
});

test('deskText header, maxChars, owner/what/next look; looseText starts with [frame]; desk changes only on change and persists', () => {
  fresh();
  assert.equal(isFrameText(looseText([])), true);
  const d = addRawHumanDemand('human ask about the widget', { sessionID: 'ses_d', messageID: 'm1' });
  const p = extractLead('I will check it next.', { sessionID: 'ses_d' })[0];
  const top = orderForDesk(openEntries(), 8);
  const text = deskText(top);
  assert.ok(text.startsWith('FRAME DESK (replaces the earlier desk)'));
  assert.ok(text.includes(d.id));
  assert.ok(text.includes('owner=ses_d'));
  assert.ok(text.includes('next:'));
  assert.ok(deskText(top, 120).length <= 120);
  const lt = looseText(looseFor('ses_d'));
  assert.ok(lt.startsWith('[frame]'));
  assert.ok(lt.includes(p.id));
  assert.equal(isFrameText(lt), true);

  // desk signature: unchanged -> same; new/closed entry -> different
  const sig1 = signatureOf(top);
  const st = { sig: setDeskSig('ses_d', sig1) };
  assert.equal(deskSig('ses_d'), sig1);
  assert.equal(signatureOf(orderForDesk(openEntries(), 8)), sig1);
  addReport('ses_c', 'ses_d', 'child report');
  const sig2 = signatureOf(orderForDesk(openEntries(), 8));
  assert.notEqual(sig2, sig1);
  setDeskSig('ses_d', sig2);
  // persisted across a fresh init of the same dir
  initDuties(path.dirname(dutiesPaths().log));
  assert.equal(deskSig('ses_d'), sig2);
  // cap 8 in orderForDesk
  for (let i = 0; i < 10; i++) addRawHumanDemand('more ' + i, { sessionID: 'ses_x', messageID: 'mx' + i });
  assert.equal(orderForDesk(openEntries(), 8).length, 8);
});

test('duties.jsonl is append-only: changes append records, first record stays, last record per id wins', () => {
  const dir = fresh();
  const rep = addReport('c1', 'p1', 'first text');
  parseDispositions(`<${rep.id}> used in answer`);
  const file = dutiesPaths().log;
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0]);
  const second = JSON.parse(lines[1]);
  assert.equal(first.id, rep.id);
  assert.equal(first.state, 'open');
  assert.equal(second.id, rep.id);
  assert.equal(second.state, 'closed');
  assert.equal(fold().get(rep.id).state, 'closed');
  assert.ok(fs.existsSync(path.join(dir, 'duties-state.json')));
});

test('notes are status only: a human demand is never repeated in desk or loose text, and carries time, owner, state and hash', () => {
  fresh();
  const words = 'READ_BIG_FILE please and then ship it';
  const e = addRawHumanDemand(words, { sessionID: 'ses_note', messageID: 'msg_note' });
  const desk = deskText([e]);
  const loose = looseText([e]);
  for (const t of [desk, loose]) {
    assert.equal(t.includes(words), false, 'demand wording must not appear in a note');
    assert.equal(t.includes('READ_BIG_FILE'), false);
    assert.ok(t.includes(e.id) && t.includes('owner=ses_note') && t.includes(' open '), 'entry number, owner, state');
    assert.ok(t.includes('created=' + e.created), 'creation time shown');
    assert.ok(t.includes('status:') && t.includes('sha '), 'status line with hash');
    assert.ok(t.includes('not orders') || t.includes('Status only'), 'says it is status only');
  }
  assert.ok(desk.includes(e.id) && loose.includes(e.id));
});
