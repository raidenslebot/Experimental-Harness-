// The bank: who has a name keeps everything they know, through every end, every move, and a computer that stops in the middle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { asked, project, refusal, step } from './helper.mjs';

const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';
const call = (p, name, tier = 'manager', field = 'plans') => { const r = p.ask(`summon ${name} --tier ${tier} --field ${field}`, WHO.replace('weighs', `weighs as ${name}`)); assert.equal(r.code, 0, `${r}`); };
// Somebody with a name who has worked once and said something that only they know.
const lived = (p, name, id, tier = 'manager', knows = `${name} knows that the key lies under ${id}`) => {
  call(p, name, tier); const b = p.birth(id, tier, `${name}: work`); assert.equal(b.refused, '');
  p.lines(p.agentFile(id), [{ ...step(`k-${id}`, { output_tokens: 5 }, [{ type: 'text', text: knows }]), agentId: id }]); p.report(id, tier, `DONE ${knows}`); return b;
};
const ok = (p, q, text) => { const r = p.ask(q, text); assert.equal(r.code, 0, `${q}: ${r}`); return `${r}`; };
const send = (p, to) => p.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: `m${Math.random()}`, tool_input: { to, message: 'Go on.' } });
const log = '.harness/ledger/minds/minds.jsonl', vault = (...f) => path.join('.harness/state/bank', ...f);
// The same project after the computer stopped in the middle of the last change: the note that makes it count is missing.
const forget = (p, what) => { const all = p.read(log).trim().split('\n'); assert.equal(JSON.parse(all.at(-1)).what, what); p.put(log, `${all.slice(0, -1).join('\n')}\n`); };

test('whoever is in the bank is reached by nobody, by none of their numbers and names', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1');
  assert.equal(send(p, 'athena').hookSpecificOutput.updatedInput.to, 'n1'); assert.equal(refusal(send(p, 'n1')), '');
  ok(p, 'bank Athena');
  for (const to of ['Athena', 'athena', 'n1', 'N1', ' n1 ']) assert.match(refusal(send(p, to)), /Athena is in the bank\. Wake them first: h arm Athena/, to);
  assert.match(p.birth('n2', 'manager', 'Athena: more').refused, /in the bank/);
  const q = p.chat('s2'); assert.match(ok({ ask: q.ask }, 'arm Athena'), /awake with everything they knew/);
  assert.equal(refusal(q.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: 'm', tool_input: { to: 'Athena', message: 'Go on.' } })), '');
  assert.match(fs.readFileSync(q.agentFile('n1'), 'utf8'), /the key lies under n1/, 'the whole record came along');
});
test('whoever went into somebody else, or is off the list, is not reached by the old number, and a new one with the name is somebody new', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); lived(p, 'Hermes', 'n2'); lived(p, 'Janus', 'n3');
  ok(p, 'merge Athena Hermes'); ok(p, 'merge Hermes Janus');
  for (const to of ['Athena', 'n1', 'Hermes', 'n2']) assert.match(refusal(send(p, to)), /went into Janus\. Write to Janus/, to);
  assert.match(ok(p, 'recall Janus key'), /key lies under n1/); assert.match(ok(p, 'recall Janus key'), /key lies under n2/);
  ok(p, 'bank Janus'); ok(p, 'delete Janus "knows nothing new"'); call(p, 'Janus');
  assert.match(refusal(send(p, 'n3')), /off the list/); p.birth('n4', 'manager', 'Janus: again');
  assert.doesNotMatch(ok(p, 'recall Janus key'), /n3/, 'the new one does not remember what another one lived through');
  assert.ok(fs.readdirSync(p.at(vault('before'))).length, 'and nothing of the other one is gone');
});
test('a light start is somebody new with the same character, and the earlier life stays beside the new one', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); assert.match(p.birth('n8', 'manager', 'Athena: more').refused, /awake already \(primed\)/);
  ok(p, 'bank Athena'); assert.match(p.birth('n8', 'manager', 'Athena: more').refused, /in the bank/); assert.match(ok(p, 'arm Athena --light'), /Start a new manager/);
  const start = (use) => refusal(p.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: use, tool_input: { subagent_type: 'manager', description: 'Athena: small question', prompt: 'Look.\nChanges: nothing' } }));
  assert.equal(start('a'), ''); assert.match(start('b'), /about to begin already/); p.hook('PostToolUseFailure', { tool_name: 'Agent', tool_use_id: 'a', tool_input: {} });
  assert.match(p.birth('n9', 'manager', 'Athena: small question', { prompt: 'Something else.\nChanges: nothing' }).told, /weighs as Athena/);
  p.lines(p.agentFile('n9'), [step('z', { output_tokens: 5 }, [{ type: 'text', text: 'the key is green' }])]); p.report('n9', 'manager', 'DONE');
  assert.match(ok(p, 'recall Athena key'), /key lies under n1/); assert.match(ok(p, 'recall Athena key'), /key is green/); assert.equal(send(p, 'n1').hookSpecificOutput.updatedInput.to, 'n9');
});
test('cut off between the record and the note, everybody is still whole and the same command goes on', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); lived(p, 'Hermes', 'n2');
  ok(p, 'bank Athena'); forget(p, 'bank'); assert.equal(refusal(send(p, 'Athena')), '', 'still awake'); ok(p, 'bank Athena'); assert.match(refusal(send(p, 'n1')), /in the bank/);
  ok(p, 'arm Athena'); forget(p, 'arm'); assert.match(refusal(send(p, 'Athena')), /in the bank/); ok(p, 'arm Athena'); assert.equal(refusal(send(p, 'Athena')), '');
  assert.match(ok(p, 'recall Athena key'), /key lies under n1/);
  ok(p, 'merge Athena Hermes'); forget(p, 'merged'); assert.equal(refusal(send(p, 'Athena')), '', 'still two');
  ok(p, 'merge Athena Hermes'); assert.match(ok(p, 'recall Hermes key'), /key lies under n1/);
  assert.equal(p.read('.harness/ledger/minds/hermes.md').split('also carries Athena').length, 2, 'said once, not twice');
});
test('a merge that stopped before the record moved is finished by whoever looks next', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); lived(p, 'Hermes', 'n2'); ok(p, 'bank Athena');
  p.put(log, `${p.read(log)}${JSON.stringify({ at: '2026-01-01T00:00:00Z', t: Date.now(), name: 'Athena', what: 'merged', into: 'Hermes' })}\n`);
  assert.match(ok(p, 'recall Hermes key'), /key lies under n1/); assert.ok(!p.exists(vault('athena')));
});
test('whoever worked without a name keeps everything once they get one, also when that was cut off', (t) => {
  const p = project(t); p.birth('n1', 'worker', 'read'); p.lines(p.agentFile('n1'), [step('k', { output_tokens: 5 }, [{ type: 'text', text: 'the hinge squeaks' }])]);
  assert.match(`${p.ask('adopt n1 Hermes --tier manager --field doors', WHO)}`, /works as a worker/);
  ok(p, 'adopt n1 Hermes --tier worker --field doors', WHO); forget(p, 'born'); ok(p, 'adopt n1 Hermes --tier worker --field doors', WHO);
  p.report('n1', 'worker', 'DONE'); ok(p, 'bank Hermes'); assert.match(ok(p, 'recall Hermes hinge'), /the hinge squeaks/); assert.match(refusal(send(p, 'n1')), /in the bank/);
});
test('a full bank names those worth least, and there is room again after a merge', (t) => {
  const p = project(t); p.ask('values set', 'bank.manager = 2 | test'); for (const [n, id] of [['Athena', 'n1'], ['Hermes', 'n2'], ['Janus', 'n3']]) lived(p, n, id);
  ok(p, 'bank Athena'); ok(p, 'bank Hermes'); const no = p.ask('bank Janus'); assert.equal(no.code, 1); assert.match(`${no}`, /The bank is full \(2\)[\s\S]*Athena \(manager, plans\): 1 use/);
  ok(p, 'merge Athena Hermes'); ok(p, 'bank Janus'); assert.match(ok(p, 'recall Hermes key'), /key lies under n1/);
});
test('whoever is primed holds a place until they are put away, and waking somebody needs one', (t) => {
  const p = project(t); p.ask('values set', 'slots.manager = 1 | test'); lived(p, 'Athena', 'n1');
  assert.match(p.birth('n2', 'manager', 'more').refused, /1 primed \(Athena, plans\)/); ok(p, 'bank Athena');
  assert.equal(p.birth('n3', 'manager', 'more').refused, ''); assert.match(`${p.ask('arm Athena')}`, /All 1 tier 2 slots are taken/);
  p.report('n3', 'manager', 'DONE'); ok(p, 'arm Athena'); assert.match(p.birth('n4', 'manager', 'more').refused, /All 1/);
});
test('after a new start those with a name come along whole, and one who was cut off is told apart', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); call(p, 'Hermes'); p.birth('n2', 'manager', 'Hermes: work');
  p.lines(p.agentFile('n2'), [step('h', { output_tokens: 5 }, [{ type: 'text', text: 'half way' }])]);
  const q = p.chat('s2'), said = JSON.stringify(q.hook('SessionStart', { source: 'startup' }));
  assert.match(said, /Primed and waiting: Athena/); assert.match(said, /Cut off in the middle of their work[^"]*Hermes/);
  assert.match(fs.readFileSync(q.agentFile('n2'), 'utf8'), /half way/); assert.equal(refusal(q.hook('PreToolUse', { tool_name: 'SendMessage', tool_use_id: 'm', tool_input: { to: 'Hermes', message: 'Go on.' } })), '');
});
test('the list of who does what names those who lead first, then the people of each', (t) => {
  const p = project(t), by = (id) => ({ by: { agent_id: id, agent_type: 'manager' } });
  p.birth('m1', 'manager', 'One'); p.birth('w1', 'worker', 'for two', {}); p.birth('m2', 'manager', 'Two'); p.birth('w2', 'worker', 'b', by('m2')); p.birth('w3', 'worker', 'a', by('m1')); p.birth('w4', 'worker', 'c', by('m1'));
  assert.deepEqual([...`${p.ask('minds')}`.matchAll(/^(?:manager|worker) (\w+)/gm)].map((m) => m[1]), ['m1', 'm2', 'w3', 'w4', 'w2', 'w1']);
});
test('two names with one old number: the number and the name both reach the one who holds it now', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); ok(p, 'bank Athena'); call(p, 'Hermes');
  // Hermes was born with the number Athena had before: the record books the number under both names, Hermes last.
  p.put(log, `${p.read(log).trimEnd()}\n${JSON.stringify({ at: '2026-01-01T00:00:00Z', t: Date.now(), name: 'Hermes', what: 'born', id: 'n1', session: 's1', transcript: 'x' })}\n`);
  assert.equal(refusal(send(p, 'n1')), '', 'the number reaches the present holder, not the banked one before');
  assert.equal(refusal(send(p, 'Hermes')), '', 'the name reaches the present holder');
});
test('a human-stopped mind stays banked and light after a fresh start, also from another conversation', (t) => {
  for (const elsewhere of [false, true]) {
    const p = project(t); call(p, 'Athena'); p.birth('n1', 'manager', 'Athena: work');
    p.meta('n1', { agentType: 'manager', toolUseId: 'toolu_n1', description: 'Athena: work', stoppedByUser: true });
    const q = elsewhere ? p.chat('s2') : p, told = JSON.stringify(q.hook('SessionStart', { source: 'startup' }));
    assert.doesNotMatch(told, /Primed and waiting: Athena|awake again with all they knew: Athena/, `${elsewhere}`);
    assert.match(refusal(send(q, 'Athena')), /Athena is in the bank\. Wake them first/, `${elsewhere}`);
    assert.match(ok({ ask: q.ask }, 'arm Athena'), /human stopped Athena by their own hand/, `${elsewhere}`);
  }
});
test('a changed record with the same size and first line replaces the stored copy', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); ok(p, 'bank Athena');
  const q = p.chat('s2'); ok({ ask: q.ask }, 'arm Athena');
  const file = q.agentFile('n1'), before = fs.readFileSync(file, 'utf8'), changed = before.replaceAll('under n1', 'under nX');
  assert.notEqual(changed, before); assert.equal(Buffer.byteLength(changed), Buffer.byteLength(before));
  fs.writeFileSync(file, changed); ok({ ask: q.ask }, 'bank Athena');
  const saved = p.read(vault('athena', 'record.jsonl'));
  assert.match(saved, /under nX/); assert.doesNotMatch(saved, /under n1/);
});
test('a restart keeps a mind banked and plants nothing when its live record is gone', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); ok(p, 'bank Athena');
  const q = p.chat('s2'); ok({ ask: q.ask }, 'arm Athena');
  p.lines(q.agentFile('n1'), [{ ...step('late', { output_tokens: 5 }, [{ type: 'text', text: 'Athena learned the glass door answer' }]), agentId: 'n1' }]);
  fs.rmSync(q.agentFile('n1'));
  const r = p.chat('s3'), told = JSON.stringify(r.hook('SessionStart', { source: 'startup' }));
  assert.doesNotMatch(told, /Primed and waiting: Athena/);
  assert.match(told, /Not rearmed[^"]*Athena/); assert.match(told, /wake only that older copy/);
  assert.equal(fs.existsSync(r.agentFile('n1')), false, 'no older saved copy was planted');
  assert.match(refusal(send(r, 'Athena')), /Athena is in the bank/);
  assert.match(refusal(r.hook('PreToolUse', { tool_name: 'Agent', tool_use_id: 'again', tool_input: { subagent_type: 'manager', description: 'Athena: start over', prompt: 'Go.\nChanges: nothing' } })), /in the bank/);
  assert.doesNotMatch(fs.readFileSync(p.at(vault('athena', 'record.jsonl')), 'utf8'), /glass door answer/);
});
test('only tier 1, the mind itself, or a mind leading it may rest it', (t) => {
  const p = project(t), by = (id) => ({ by: { agent_id: id, agent_type: 'manager' } });
  p.birth('m1', 'manager', 'Lead one'); p.birth('m2', 'manager', 'Lead two');
  p.birth('w1', 'worker', 'mine', by('m1')); p.birth('w2', 'worker', 'theirs', by('m2'));
  const denied = p.ask('rest w2 "not mine"', '', 'w1', 'worker');
  assert.equal(denied.code, 1, `${denied}`); assert.match(`${denied}`, /Only tier 1/);
  const anonymous = p.ask('rest w2 "anonymous role only"', '', '', 'worker');
  assert.equal(anonymous.code, 1, `${anonymous}`); assert.match(`${anonymous}`, /Only tier 1/);
  assert.equal(p.exists('.harness/state/resting.json'), false, 'a refused hold writes nothing');
  assert.equal(p.ask('rest w1 "my own step"', '', 'w1', 'worker').code, 0);
  assert.equal(p.ask('rest w2 "my worker"', '', 'm2', 'manager').code, 0);
  assert.equal(p.ask('rest w1 "tier one holds"').code, 0);
  assert.equal(p.ask('rest all "a worker cannot hold everybody"', '', 'w1', 'worker').code, 1);
});
test('arm and minds call the saved size a report estimate, not a measured cold replay', (t) => {
  const p = project(t); lived(p, 'Athena', 'n1'); ok(p, 'bank Athena');
  const armed = ok(p, 'arm Athena');
  assert.match(armed, /last reported usage\/estimate \d+ tokens; actual cold replay cost is unmeasured/);
  assert.doesNotMatch(armed, /tokens to take in once|because it went cold/);
  assert.match(ok(p, 'minds'), /Athena, manager, primed: plans\..*last reported usage\/estimate \d+ tokens; actual cold replay cost is unmeasured/);
});
test('the live roster exposes actual named characters and states without transcript content', (t) => {
  const p = project(t);
  lived(p, 'Athena', 'n1', 'manager', 'private transcript detail');
  call(p, 'Hephaestus', 'worker', 'building');
  const document = JSON.parse(ok(p, 'roster'));
  assert.equal(document.version, 1);
  assert.deepEqual(Object.keys(document.workspace).sort(), ['folder', 'harness', 'name']);
  assert.equal(typeof document.workspace.name, 'string');
  assert.equal(typeof document.workspace.harness, 'string');
  assert.equal(document.workspace.folder.length > 0, true);
  const rows = document.agents;
  assert.equal(rows.length, 2);
  const athena = rows.find((x) => x.name === 'Athena');
  assert.equal(athena.tier, 'manager');
  assert.equal(athena.tierNumber, 2);
  assert.equal(athena.state, 'primed');
  assert.equal(athena.field, 'plans');
  assert.equal(athena.personality.who, 'the one who weighs as Athena');
  assert.equal(athena.personality.drive, 'truth');
  const hephaestus = rows.find((x) => x.name === 'Hephaestus');
  assert.equal(hephaestus.tierNumber, 3);
  assert.equal(hephaestus.state, 'summoned');
  assert.equal(JSON.stringify(rows).includes('private transcript detail'), false);
});
