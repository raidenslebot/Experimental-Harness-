// A condensing is recorded when it happens, stats shows how many each mind had per hour, and doctor speaks up when a mind
// condenses more than twice in an hour. Once or twice is no warning.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from './helper.mjs';

// A project like any other: the harness's own code is not part of its index.
const ELSEWHERE = { own: { agnostic: '/nowhere' } };

test('every condensing is recorded for the mind that had it, and stats shows it per mind and per hour', (t) => {
  const p = project(t, { 'a.js': 'export const a = 1;\n' }, ELSEWHERE);
  p.h(['index']); p.hook('SessionStart', { source: 'startup' });
  p.hook('PreCompact', { trigger: 'auto' });
  p.hook('PreCompact', { agent_id: 'w1', agent_type: 'worker', trigger: 'auto' });
  p.hook('PreCompact', { agent_id: 'w1', agent_type: 'worker', trigger: 'auto' });
  const stats = `${p.ask('stats')}`;
  assert.match(stats, /^Condensings: tier 1 1, w1 2$/m, 'stats names each mind with its count');
  assert.match(stats, /^Condensings per hour: .*w1 2 at \d{4}-\d{2}-\d{2}T\d{2}:00Z/m, 'and the hours it condensed in');
});
test('doctor speaks up when a mind condenses more than twice in an hour, and not before', (t) => {
  const p = project(t, { 'a.js': 'export const a = 1;\n' }, ELSEWHERE);
  p.h(['index']); p.hook('SessionStart', { source: 'startup' });
  p.hook('PreCompact', { agent_id: 'w2', agent_type: 'worker', trigger: 'auto' });
  p.hook('PreCompact', { agent_id: 'w2', agent_type: 'worker', trigger: 'auto' });
  assert.doesNotMatch(`${p.ask('doctor')}`, /condensed more than twice/, 'two in an hour is not yet a warning');
  p.hook('PreCompact', { agent_id: 'w2', agent_type: 'worker', trigger: 'auto' });
  assert.match(`${p.ask('doctor')}`, /w2 was condensed more than twice in the last hour/, 'three in an hour is');
});
