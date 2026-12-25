// A mind whose memory was condensed, and one that was cut off in the middle, lose nothing of what they were asked and did.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { sheet } from '../lead/handover.mjs';
import { asked, context, project, step } from './helper.mjs';
import { dice } from './talk.mjs';

const TASK = 'Repair the pump house.\nOnly the north wall may change; the roof stays as it is.\nMeasure with `node pump.js`, 4.2 bar or more. Never open valve nine.';
// The record of somebody at work as the app writes it, with what really happened beside each line.
export function work(p, id, { seed = 1, steps = 40 } = {}) {
  const d = dice(seed), rows = [], add = (line, fact = null) => rows.push({ line: JSON.stringify(line), fact }), done = (use, content, error) => ({ type: 'user', timestamp: '2026-01-01T10:00:00Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: use, content, is_error: !!error }] } });
  add(asked(TASK, '2026-01-01T09:00:00Z'), { task: TASK });
  for (let i = 0; i < steps; i += 1) {
    const kind = d.of(['edit', 'edit', 'run', 'run', 'read', 'say', 'told', 'late']), use = `${id}c${i}`, call = (name, input) => step(`${id}s${i}`, { cache_read_input_tokens: 1000 * i, output_tokens: 9 }, [{ type: 'tool_use', id: use, name, input }], '2026-01-01T10:00:00Z');
    if (kind === 'edit') { const f = `wall${d.upTo(12)}.js`; add(call('Edit', { file_path: p.at(f), old_string: 'a', new_string: 'b' }), { open: `Edit ${f}` }); const bad = d.next() < 0.2; add(done(use, bad ? 'String to replace not found' : 'The file has been updated.', bad), { closed: true, ...(bad ? {} : { changed: f }) }); }
    if (kind === 'run') { const c = `node pump.js --valve ${d.upTo(6)}`, bad = d.next() < 0.5; add(call('Bash', { command: c }), { open: `Bash ${c}` }); add(done(use, bad ? `Exit code 1\nError: only ${i}.5 bar` : `${i}.5 bar, fine`, bad), { closed: true, ran: c, bad: bad && `only ${i}.5 bar` }); }
    if (kind === 'read') { const f = `plan${d.upTo(9)}.md`; add(call('Read', { file_path: p.at(f) }), { open: `Read ${f}` }); add(done(use, 'text'), { closed: true }); }
    if (kind === 'say') add(step(`${id}s${i}`, { output_tokens: 9 }, [{ type: 'text', text: `I am sure about joint ${i} now.` }]), { said: `joint ${i}` });
    if (kind === 'told') add(asked(`Also leave brick ${i} where it is.`), { told: `Also leave brick ${i} where it is.` });
    if (kind === 'late') add({ type: 'attachment', timestamp: '2026-01-01T10:00:00Z', attachment: { type: 'queued_command', prompt: `And brick ${i} is wet, so wait with it.` } }, { told: `And brick ${i} is wet, so wait with it.` });
  }
  return rows;
}
// What must stand in the sheet when the record ends after these lines.
function facts(rows) {
  const f = { told: [], changed: new Set(), bad: new Map(), open: '', said: '' };
  for (const { fact: x } of rows) { if (!x) continue; if (x.told) f.told.push(x.told); if (x.open) f.open = x.open; if (x.closed) f.open = ''; if (x.changed) f.changed.add(x.changed); if (x.ran) { f.bad.delete(x.ran); if (x.bad) f.bad.set(x.ran, x.bad); } if (x.said) f.said = x.said; }
  return f;
}
test('wherever a crash cuts the record, what was asked, said, changed and failed is all there', (t) => {
  const p = project(t); let checked = 0;
  for (let seed = 1; seed <= 6; seed += 1) {
    const rows = work(p, `m${seed}`, { seed }), text = Buffer.from(`${rows.map((r) => r.line).join('\n')}\n`), d = dice(seed), ends = []; let sum = 0; for (const r of rows) { sum += Buffer.byteLength(r.line) + 1; ends.push(sum); }
    for (let k = 0; k < 40; k += 1) {
      const at = ends[0] + d.upTo(text.length - ends[0] + 1), file = p.agentFile(`m${seed}x${k}`); fs.mkdirSync(p.transcript.replace(/\.jsonl$/, '/subagents'), { recursive: true }); fs.writeFileSync(file, text.subarray(0, at));
      const f = facts(rows.filter((_, i) => ends[i] <= at)), s = sheet(file, { budget: 1e6 }), where = `seed ${seed}, cut at ${at}`;
      assert.ok(s.includes(TASK), where); for (const x of f.told) assert.ok(s.includes(x), `${where}: ${x}`);
      const line = (title) => s.split('\n').find((l) => l.startsWith(title)) || ''; for (const x of f.changed) assert.ok(line('Changed').includes(x), `${where}: ${x}`);
      const failed = s.split('Failed the last time it ran:')[1]?.split('Ran and passed')[0] || ''; for (const [c, why] of f.bad) assert.ok(failed.includes(`${c}: Error: ${why}`), `${where}: ${c}`);
      assert.equal(/Under way when the record ends/.test(s), !!f.open, where); if (f.open) { const [kind, ...of] = f.open.split(' '); assert.ok(s.split('\n').some((l) => l.startsWith(`- ${kind} `) && l.endsWith(of.join(' '))), `${where}: ${f.open}`); } if (f.said) assert.ok(s.includes(f.said), where);
      checked += 1;
    }
  }
  assert.equal(checked, 240);
});
test('after its memory was condensed a mind gets its task and its work back, once, and the lessons again', (t) => {
  const p = project(t), rows = work(p, 'w1', { seed: 3 }), say = () => context(p.hook('PreToolUse', { tool_name: 'Glob', tool_input: { pattern: '*' }, agent_id: 'w1', agent_type: 'worker' }));
  p.h(['learn', 'Close the pump before the wall is opened', '--id', 'close-pump', '--when', 'repair pump house wall', '--proof', 'it was wet']);
  p.birth('w1', 'worker', 'pump', { prompt: TASK }); assert.match(say(), /Close the pump/); assert.equal(say(), '');
  fs.appendFileSync(p.agentFile('w1'), `${rows.slice(1).map((r) => r.line).join('\n')}\n`);
  const how = p.hook('PreCompact', { trigger: 'auto', agent_id: 'w1', agent_type: 'worker' }); assert.match(`${how}`, /come back word for word from the record/);
  for (let i = 0; i < 2; i += 1) {
    p.lines(p.agentFile('w1'), [{ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 87000 } }, { ...asked('This session is being continued. Some work was done.'), isCompactSummary: true }]);
    const told = say(), f = facts(rows); assert.ok(told.includes(TASK)); for (const x of f.told) assert.ok(told.includes(x)); assert.match(told, /Close the pump/); assert.doesNotMatch(told, /Some work was done/); assert.equal(say(), '');
  }
  const other = `${p.ask('handover w1')}`; assert.ok(other.includes(TASK)); assert.match(other, /^w1: \d+ steps/); assert.equal(p.ask('handover nobody').code, 1);
});
test('when the app ends in the middle, tier 1 learns who was cut off and where, and their places are free again', (t) => {
  const p = project(t); p.birth('w1', 'worker', 'mend the pump', { prompt: TASK }); p.birth('w2', 'worker', 'count bricks', { prompt: 'Count.' });
  p.lines(p.agentFile('w1'), [step('a', { output_tokens: 5 }, [{ type: 'tool_use', id: 'c1', name: 'Edit', input: { file_path: p.at('wall.js') } }])]); p.report('w2', 'worker', 'DONE 12');
  assert.doesNotMatch(context(p.hook('SessionStart', { source: 'compact' })), /Cut off/, 'condensing ends nobody');
  const told = context(p.hook('SessionStart', { source: 'resume' }));
  assert.match(told, /Cut off in the middle/); assert.match(told, /w1 \(worker, "mend the pump"\): 1 step, .*in the middle of Edit wall\.js/); assert.doesNotMatch(told, /w2/);
  assert.match(`${p.ask('minds')}`, /Tier 3: 0 of/); assert.doesNotMatch(context(p.hook('SessionStart', { source: 'resume' })), /Cut off/, 'said once');
});
